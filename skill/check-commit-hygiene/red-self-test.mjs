// 四维结构化提交门禁 — 红绿样本夹具构造伴生模块
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

function hyStageRepo(d) {
  spawnSync('git', ['-C', d, 'add', '.']);
}

function hyCommitRepo(d, m) {
  hyStageRepo(d);
  spawnSync('git', ['-C', d, '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', m]);
}

function hyMakeTestRepo(tmp, name, withContract = false) {
  const d = join(tmp, name);
  mkdirSync(join(d, 'src'), { recursive: true });
  mkdirSync(join(d, 'tests'), { recursive: true });
  mkdirSync(join(d, 'decisions'), { recursive: true });
  if (withContract) {
    mkdirSync(join(d, 'contracts/c1'), { recursive: true });
    writeFileSync(join(d, 'contracts/c1/contract.json'), JSON.stringify({ id: 'c1', scope: ['src/'], obligations: [] }));
  }
  writeFileSync(join(d, '.gitignore'), '.donegate/\n');
  writeFileSync(join(d, 'src/app.mjs'), 'export const run = (x) => x + 1;\n');
  writeFileSync(join(d, 'tests/app.test.mjs'), 'import { expect, it } from "vitest";\nit("ok", () => {\n  expect(1 + 1).toBe(2);\n  expect(2 + 2).toBe(4);\n});\n');
  writeFileSync(join(d, 'decisions/2026-11-21-01-init.md'), '# init\n');
  spawnSync('git', ['-C', d, 'init', '-q']);
  spawnSync('git', ['-C', d, 'config', 'user.email', 't@local']);
  spawnSync('git', ['-C', d, 'config', 'user.name', 'T']);
  hyCommitRepo(d, 'base');
  return d;
}

function runCoreHygieneRedCases(makeRepo, auditCommitDiff, out) {
  const dGood = makeRepo('good', true);
  const richComments = Array.from({ length: 520 }, (_, i) => `// 详尽设计注释第 ${i} 行（不计入有效代码行上限）`).join('\n');
  writeFileSync(join(dGood, 'src/documented.mjs'), richComments + '\nexport const documentedApi = (x) => x * 2;\n');
  hyCommitRepo(dGood, 'seed-doc');
  writeFileSync(join(dGood, 'src/documented.mjs'), richComments + '\nexport const documentedApi = (x) => x * 2;\nexport const nextApi = (x) => x + 3;\n');
  hyStageRepo(dGood);
  const rGood = auditCommitDiff(dGood, { recordBypasses: false, budgetBypassReason: '' });
  out.good = { ok: rGood.exitCode === 0, detail: rGood.fails.join('；') };

  const dBig = makeRepo('big');
  writeFileSync(join(dBig, 'src/huge.mjs'), Array.from({ length: 465 }, (_, i) => `export const v${i} = ${i};`).join('\n') + '\n');
  hyStageRepo(dBig);
  const rBig = auditCommitDiff(dBig, { budgetBypassReason: '' });
  out.big = { ok: rBig.exitCode === 1 && rBig.fails.some((f) => f.includes('生产代码加行数超预算')) };

  const dMany = makeRepo('many');
  for (let i = 0; i < 7; i++) writeFileSync(join(dMany, `src/f${i}.mjs`), `export const a = ${i};\n`);
  hyStageRepo(dMany);
  const rMany = auditCommitDiff(dMany, { budgetBypassReason: '' });
  out.many = { ok: rMany.exitCode === 1 && rMany.fails.some((f) => f.includes('生产源码文件数超预算')) };

  const dSkip = makeRepo('skip');
  writeFileSync(join(dSkip, 'tests/app.test.mjs'), 'it.' + 'skip("broken", () => {\n  expect(true).' + 'toBe(true);\n});\n');
  hyStageRepo(dSkip);
  const rSkip = auditCommitDiff(dSkip, { budgetBypassReason: '' });
  out.skip = { ok: rSkip.exitCode === 1 && rSkip.fails.some((f) => f.includes('跳过用例')) && rSkip.fails.some((f) => f.includes('疑似删断言')) };

  const dSlop = makeRepo('slop');
  writeFileSync(join(dSlop, 'src/app.mjs'), 'export function f() {\n  // TO' + 'DO: finish later\n  try { work(); } catch (e) {' + '}\n}\n');
  hyStageRepo(dSlop);
  const rSlop = auditCommitDiff(dSlop, { budgetBypassReason: '' });
  out.slop = { ok: rSlop.exitCode === 1 && rSlop.fails.some((f) => f.includes('未完成占位符')) && rSlop.fails.some((f) => f.includes('空 catch')) };

  const dElide = makeRepo('elide');
  writeFileSync(join(dElide, 'src/app.mjs'), 'export function f() {\n  // ... existing ' + 'code ...\n}\n<' + '<<<<<< HEAD\n');
  hyStageRepo(dElide);
  const rElide = auditCommitDiff(dElide, { budgetBypassReason: '' });
  out.elide = { ok: rElide.exitCode === 1 && rElide.fails.some((f) => f.includes('懒惰省略')) && rElide.fails.some((f) => f.includes('合并冲突标记')) };

  const dMess = makeRepo('mess');
  writeFileSync(join(dMess, 'decisions/2026-11-21-无序号补记.md'), '# bad order\n');
  writeFileSync(join(dMess, 'src/plan_v2.md'), '# draft\n');
  writeFileSync(join(dMess, 'src/logic-a.mjs'), 'export const sliceA = 1;\n');
  hyStageRepo(dMess);
  const rMess = auditCommitDiff(dMess, { budgetBypassReason: '' });
  out.mess = { ok: rMess.exitCode === 1 && rMess.fails.some((f) => f.includes('必须加序号前缀')) && rMess.fails.some((f) => f.includes('版本号后缀')) && rMess.fails.some((f) => f.includes('禁止机械按字母')) };
}

function runScopeAndHandrollCase(makeRepo, auditCommitDiff, out) {
  const dHandroll = makeRepo('handroll', true);
  const c1Hr = JSON.parse(readFileSync(join(dHandroll, 'contracts/c1/contract.json'), 'utf8'));
  c1Hr.scope.push('skill/adapters/');
  writeFileSync(join(dHandroll, 'contracts/c1/contract.json'), JSON.stringify(c1Hr));
  writeFileSync(join(dHandroll, 'thresholds.json'), JSON.stringify({ bannedPatterns: [{ id: 'use-shared-http', pattern: String.raw`\bfetch\s*\(`, pathRegex: '^src/', excludePathRegex: '^src/shared/', message: '请调用 src/shared/http.mjs 的 request()，禁止业务层裸调 fetch' }] }));
  mkdirSync(join(dHandroll, 'src/shared'), { recursive: true });
  mkdirSync(join(dHandroll, 'skill/adapters'), { recursive: true });
  writeFileSync(join(dHandroll, 'src/shared/http.mjs'), 'export const request = (u) => fetch(u);\n');
  writeFileSync(join(dHandroll, 'src/page.mjs'), 'export const load = () => fetch("/api/items");\n');
  writeFileSync(join(dHandroll, 'skill/adapters/custom.mjs'), 'import { spawnSync } from "node:child_process";\nexport const a = spawnSync;\n');
  hyStageRepo(dHandroll);
  const rHandroll = auditCommitDiff(dHandroll, { budgetBypassReason: '' });
  out.handroll = {
    ok: rHandroll.exitCode === 1 && rHandroll.fails.some((f) => f.includes('具体适配器禁止直引')) && rHandroll.fails.some((f) => f.includes('use-shared-http') && f.includes('src/page.mjs')) && !rHandroll.fails.some((f) => f.includes('(src/shared/http.mjs)')),
    detail: rHandroll.fails.join('；')
  };
}

function runScopeBypassAndHandrollCases(makeRepo, deps, out) {
  const { auditCommitDiff, cleanScratchDir, quarantineUnclaimedFiles } = deps;
  const dUnclaimed = makeRepo('unclaimed', true);
  mkdirSync(join(dUnclaimed, '_gh-docs'), { recursive: true });
  writeFileSync(join(dUnclaimed, '_gh-docs/draft.md'), '# rogue\n');
  mkdirSync(join(dUnclaimed, 'extra'), { recursive: true });
  writeFileSync(join(dUnclaimed, 'extra/rogue.mjs'), 'export const z = 1;\n');
  spawnSync('git', ['-C', dUnclaimed, 'add', 'extra/rogue.mjs']);
  const rUnclaimed = auditCommitDiff(dUnclaimed, { budgetBypassReason: '' });
  out.unclaimed = { ok: rUnclaimed.exitCode === 1 && rUnclaimed.fails.some((f) => f.includes('野目录')) && rUnclaimed.fails.some((f) => f.includes('未被任何活跃契约')) };

  const qRes = quarantineUnclaimedFiles(dUnclaimed);
  mkdirSync(join(dUnclaimed, '.donegate/scratch'), { recursive: true });
  writeFileSync(join(dUnclaimed, '.donegate/scratch/probe.mjs'), 'console.log(1);\n');
  const scRes = cleanScratchDir(dUnclaimed);
  out.quarantine = { ok: qRes.moved.includes('_gh-docs/draft.md') && existsSync(join(dUnclaimed, '.donegate/quarantine/manifest.jsonl')) && scRes.cleaned === 1 };

  const dAbuse = makeRepo('abuse');
  writeFileSync(join(dAbuse, 'src/app.mjs'), 'export function f() {\n  try { work(); } catch (e) {' + '} // dg-allow: ok\n}\n');
  hyStageRepo(dAbuse);
  out.abuse = { ok: auditCommitDiff(dAbuse, { budgetBypassReason: '' }).exitCode === 2 };

  const dAllow = makeRepo('allow');
  writeFileSync(join(dAllow, 'src/app.mjs'), 'export function f() {\n  try { cleanupTmp(); } catch (e) {' + '} // dg-allow: 临时目录清理失败不影响主退出码\n}\n');
  hyStageRepo(dAllow);
  out.allow = { ok: auditCommitDiff(dAllow, { budgetBypassReason: '' }).exitCode === 0 && existsSync(join(dAllow, '.donegate/hygiene-bypasses.jsonl')) };

  runScopeAndHandrollCase(makeRepo, auditCommitDiff, out);
}

function runDeclarativeAndComplexityCases(makeRepo, auditCommitDiff, countEffectiveCodeLines, out) {
  const dDecl = makeRepo('decl-fn');
  const htmlTpl = Array.from({ length: 190 }, (_, i) => `  <div class="row-${i}"><span>\${title}</span></div>`).join('\n');
  const joinArr = Array.from({ length: 175 }, (_, i) => `    '.item-${i} { display: flex; }',`).join('\n');
  const switchCases = Array.from({ length: 18 }, (_, i) => `    case ${i}: return 'label-${i}';`).join('\n');
  const declSrc = [
    'export function renderWorkbenchView(title, code) {',
    '  const safe = String(title || "");',
    '  switch (code) {',
    switchCases,
    '    default: break;',
    '  }',
    '  const tpl = String.raw`',
    htmlTpl,
    '  `;',
    '  const styles = [',
    joinArr,
    "  ].join('\\n');",
    '  return safe + tpl + styles;',
    '}'
  ].join('\n') + '\n';
  const mDecl = countEffectiveCodeLines(declSrc);
  writeFileSync(join(dDecl, 'src/view.mjs'), declSrc);
  hyStageRepo(dDecl);
  const rDecl = auditCommitDiff(dDecl, { budgetBypassReason: '', budgets: { maxCommitCodeLines: 600 } });
  out.decl = {
    ok: mDecl.maxFnLines <= 42 && rDecl.exitCode === 0 && !rDecl.warnings.some((w) => w.includes('认知复杂度')),
    detail: rDecl.fails.join('；')
  };

  const dCog = makeRepo('cog-pyramid');
  const pyramidSrc = [
    'export function tangledPyramid(items, flags) {',
    '  let total = 0;',
    '  for (const item of items) {',
    '    if (item.active) {',
    '      for (const sub of item.children) {',
    '        if (sub.valid && !sub.skip || flags.force) {',
    '          while (sub.retries > 0) {',
    '            if (sub.mode === 1) {',
    '              total += sub.weight > 5 ? (flags.boost ? 10 : 5) : 1;',
    '            }',
    '            sub.retries--;',
    '          }',
    '        }',
    '      }',
    '    }',
    '  }',
    '  return total;',
    '}'
  ].join('\n') + '\n';
  writeFileSync(join(dCog, 'src/pyramid.mjs'), pyramidSrc);
  hyStageRepo(dCog);
  const rCog = auditCommitDiff(dCog, { budgetBypassReason: '' });
  out.cog = {
    ok: rCog.exitCode === 1 && rCog.fails.some((f) => f.includes('函数认知复杂度超限') && f.includes('tangledPyramid')),
    detail: rCog.fails.join('；')
  };

  const dGolf = makeRepo('code-golf');
  const golfLine = 'export function g(a, b, c) { let x = a + 1; let y = b + 2; let z = c + 3; return x + y + z; }\n';
  const ternLine = 'export const pick = (x) => x === 1 ? "a" : x === 2 ? "b" : x === 3 ? "c" : x === 4 ? "d" : "e";\n';
  writeFileSync(join(dGolf, 'src/golf.mjs'), golfLine + ternLine);
  hyStageRepo(dGolf);
  const rGolf = auditCommitDiff(dGolf, { budgetBypassReason: '' });
  out.golf = {
    ok: rGolf.exitCode === 1 && rGolf.fails.filter((f) => f.includes('C4g 反压行钻空子拦截')).length === 2,
    detail: rGolf.fails.join('；')
  };
}

function runExtendedFourDimCases(makeRepo, auditCommitDiff, countEffectiveCodeLines, out) {
  const dSplit = makeRepo('relocated-split', true);
  const origLines = Array.from({ length: 330 }, (_, i) => `  const stepValue${i} = input + ${i * 3 + 100};`).join('\n');
  writeFileSync(join(dSplit, 'src/monolith.mjs'), `export function runPipeline(input) {\n${origLines}\n  return stepValue329;\n}\n`);
  hyCommitRepo(dSplit, 'seed-monolith');
  const partA = Array.from({ length: 170 }, (_, i) => `  const stepValue${i} = input + ${i * 3 + 100};`).join('\n');
  const partB = Array.from({ length: 160 }, (_, i) => `  const stepValue${i + 170} = input + ${(i + 170) * 3 + 100};`).join('\n');
  writeFileSync(join(dSplit, 'src/monolith.mjs'), `import { runFirst } from './stage-first.mjs';\nimport { runSecond } from './stage-second.mjs';\nexport const runPipeline = (input) => runSecond(runFirst(input));\n`);
  writeFileSync(join(dSplit, 'src/stage-first.mjs'), `export function runFirst(input) {\n${partA}\n  return stepValue169;\n}\n`);
  writeFileSync(join(dSplit, 'src/stage-second.mjs'), `export function runSecond(input) {\n${partB}\n  return stepValue329;\n}\n`);
  hyStageRepo(dSplit);
  const rSplit = auditCommitDiff(dSplit, { budgetBypassReason: '' });
  out.split = {
    ok: rSplit.exitCode === 0 && rSplit.stats.prodAdded > 300 && rSplit.stats.relocatedCodeLines >= 320 && rSplit.stats.netNewCodeLines <= 20,
    detail: rSplit.fails.join('；')
  };

  const dTwoTier = makeRepo('two-tier-with-tests');
  writeFileSync(join(dTwoTier, 'src/feature.mjs'), Array.from({ length: 320 }, (_, i) => `export const cfgItem${i} = ${i * 2 + 1};`).join('\n') + '\n');
  writeFileSync(join(dTwoTier, 'tests/feature.test.mjs'), Array.from({ length: 520 }, (_, i) => `expect(cfgItem${i % 320}).toBe(${(i % 320) * 2 + 1});`).join('\n') + '\n');
  hyStageRepo(dTwoTier);
  const rTwoTier = auditCommitDiff(dTwoTier, { budgetBypassReason: '' });
  out.twoTier = {
    ok: rTwoTier.exitCode === 0 && rTwoTier.stats.testAdded >= 520 && rTwoTier.stats.netNewCodeLines === 320 && rTwoTier.warnings.some((w) => w.includes('弹性放行区间')),
    detail: rTwoTier.fails.join('；')
  };

  const dCap = makeRepo('raw-cap');
  const capBody = Array.from({ length: 920 }, (_, i) => `  const movedStmt${i} = base + ${i + 10000};`).join('\n');
  writeFileSync(join(dCap, 'src/giant.mjs'), `export function giant(base) {\n${capBody}\n}\n`);
  hyCommitRepo(dCap, 'seed-giant');
  writeFileSync(join(dCap, 'src/giant.mjs'), 'export const giant = () => 0;\n');
  writeFileSync(join(dCap, 'src/relocated.mjs'), `export function relocated(base) {\n${capBody}\n}\n`);
  hyStageRepo(dCap);
  const rCap = auditCommitDiff(dCap, { budgetBypassReason: '' });
  out.cap = {
    ok: rCap.exitCode === 1 && rCap.fails.some((f) => f.includes('触发原始硬顶')),
    detail: rCap.fails.join('；')
  };

  runDeclarativeAndComplexityCases(makeRepo, auditCommitDiff, countEffectiveCodeLines, out);
}

export function buildHygieneRedResults(deps) {
  const tmp = mkdtempSync(join(tmpdir(), 'dg-hygiene-red-'));
  const makeRepo = (name, withContract = false) => hyMakeTestRepo(tmp, name, withContract);
  const out = {};
  try {
    runCoreHygieneRedCases(makeRepo, deps.auditCommitDiff, out);
    runScopeBypassAndHandrollCases(makeRepo, deps, out);
    runExtendedFourDimCases(makeRepo, deps.auditCommitDiff, deps.countEffectiveCodeLines, out);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  return out;
}
