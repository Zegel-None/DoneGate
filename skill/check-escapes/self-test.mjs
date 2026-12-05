// 漏网之鱼门禁 — 负样本自检与自我核查套件执行伴生模块
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

function buildMicroGateHabitsRoot(repoRoot) {
  const viewDir = mkdtempSync(join(tmpdir(), 'dg-micro-hab-'));
  const skipEntries = new Set(['HANDOFF.md', 'functions', '.git', 'node_modules', '.donegate']);
  for (const e of readdirSync(repoRoot, { withFileTypes: true })) {
    if (skipEntries.has(e.name)) continue;
    const src = join(repoRoot, e.name), dst = join(viewDir, e.name);
    try {
      const isDir = e.isDirectory() || (e.isSymbolicLink() && statSync(src).isDirectory());
      symlinkSync(src, dst, isDir ? (process.platform === 'win32' ? 'junction' : 'dir') : 'file');
    } catch {
      cpSync(src, dst, { recursive: true });
    }
  }
  return viewDir;
}

export function runEscapesRedSelfTest(deps) {
  const { auditEscapesFile, scanHardcodedPaths, appendProgressNote, verifyProjectNotes, isMicroGateEnabled } = deps;
  const tmp = mkdtempSync(join(tmpdir(), 'dg-esc-red-'));
  try {
    const badPath = join(tmp, 'bad-escapes.jsonl');
    writeFileSync(badPath, JSON.stringify({ id: 'E-BAD', date: '2026-11-20', symptom: '全绿后还是挂了', whyMissed: '未测', rootCause: '', scopeFix: 'todo', gateCommand: '' }) + '\n');
    const r1 = auditEscapesFile(badPath, tmp);
    if (r1.fails.length === 0) { console.error('FAIL: 缺 rootCause/gateCommand 的坏记录竟然放过了'); process.exit(1); }

    const failGatePath = join(tmp, 'fail-gate.jsonl');
    writeFileSync(failGatePath, JSON.stringify({ id: 'E-FAILGATE', date: '2026-11-20', symptom: '计算错误', whyMissed: '无单测', rootCause: '边界减一错', scopeFix: '全仓核查 3 处索引减法', gateCommand: 'node -e "process.exit(1)"' }) + '\n');
    const r2 = auditEscapesFile(failGatePath, tmp);
    if (r2.fails.length === 0) { console.error('FAIL: 门禁命令退 1 的假记录竟然放过了'); process.exit(1); }

    const badCode = join(tmp, 'src_bad.mjs');
    writeFileSync(badCode, `export const p = "${['C:', 'Users', 'Someone', 'secret'].join('\\\\')}";\n`);
    const r3 = scanHardcodedPaths([badCode], tmp);
    if (r3.length === 0) { console.error('FAIL: 代码里硬编码个人盘符路径竟然放过了'); process.exit(1); }

    const sysFallback = join(tmp, 'src_sys.mjs');
    writeFileSync(sysFallback, `export const w = process.env.SystemRoot || "${['C:', 'Windows'].join('\\\\')}";\n`);
    const r4 = scanHardcodedPaths([sysFallback], tmp);
    if (r4.length !== 0) { console.error('FAIL: 合法 SystemRoot 系统兜底被误报：' + r4.join('; ')); process.exit(1); }

    const nDir = join(tmp, 'note-proj');
    mkdirSync(join(nDir, '.donegate'), { recursive: true });
    if (appendProgressNote(nDir, { kind: 'good', stage: 2, title: '已完成真机实测' }).ok) { console.error('FAIL: 空口报喜竟然放过了'); process.exit(1); }
    const rSpoof = appendProgressNote(nDir, { kind: 'worry', stage: 2, title: '总进度 100% 全部通关' });
    if (rSpoof.ok || rSpoof.exitCode !== 2) { console.error('FAIL: 冒充 100%/通关词竟然没退 2'); process.exit(1); }
    writeFileSync(join(nDir, '.donegate/notes.jsonl'), JSON.stringify({ kind: 'good', stage: 2, title: '伪造完成', verifyCmd: 'echo ok', exitCode: 0 }) + '\n');
    const rTamperNote = verifyProjectNotes(nDir);
    if (rTamperNote.ok || rTamperNote.invalid.length === 0) { console.error('FAIL: 绕过脚本手写 notes.jsonl 竟然放过了'); process.exit(1); }

    if (!isMicroGateEnabled({ DONEGATE_MICRO_GATE: '1' }, []) || !isMicroGateEnabled({}, ['--micro-gate']) || isMicroGateEnabled({}, [])) {
      console.error('FAIL: DONEGATE_MICRO_GATE / --micro-gate 识别异常');
      process.exit(1);
    }

    console.log('  ✓ 负样本 1：缺根因/占位词/缺门禁命令的记录被拒（' + r1.fails.length + ' 项报错）');
    console.log('  ✓ 负样本 2：自建门禁命令退 1 被拒');
    console.log('  ✓ 负样本 3：代码里个人绝对路径硬编码被抓（' + r3[0] + '），合法 SystemRoot 兜底放行');
    console.log('  ✓ 负样本 4：空口报喜拒收 + 冒充100%/通关词退 2 + 手改 notes.jsonl 封印校验必红');
    console.log('  ✓ 隔离模式：DONEGATE_MICRO_GATE=1 与 --micro-gate 双向开关解析正常');
    console.log('RESULT: PASS check-escapes 负样本自检有牙');
    process.exit(0);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

const LEAN_OPTIONAL_SUITES = new Set([
  'tools/check-package.mjs', 'tools/verify-spec.mjs', 'tools/check-rot.mjs',
  'skill/check-cards.mjs', 'skill/check-brick-capabilities.mjs', 'skill/check-decisions.mjs',
  'skill/check-ai-habits.mjs', 'skill/gen-feature-overview.mjs',
  'skill/symbols-fixtures.mjs', 'skill/build-public.mjs'
]);

function escRunSingleSuite(ROOT, script, sArgs, MICRO_GATE, isFullMotherRepo, microHabRoot, childEnv) {
  const abs = join(ROOT, script);
  if (!existsSync(abs)) {
    if (!isFullMotherRepo && LEAN_OPTIONAL_SUITES.has(script)) return 0;
    console.log(`  ✗ 缺核心门禁脚本：${script}`);
    return 1;
  }
  let runArgs = sArgs;
  if (MICRO_GATE && script === 'skill/check-ai-habits.mjs' && microHabRoot) {
    runArgs = ['--root', microHabRoot, ...sArgs];
  } else if (MICRO_GATE && script === 'skill/check-terminology.mjs' && sArgs.length === 0) {
    runArgs = ['--scope', 'skill,tools'];
  }
  const r = spawnSync(process.execPath, [abs, ...runArgs], { cwd: ROOT, env: childEnv, encoding: 'utf8', timeout: 120000 });
  if (r.error || r.status !== 0) {
    console.log(`  ✗ ${script} ${sArgs.join(' ')} → exit ${r.status}`);
    const detail = (r.stderr || r.stdout || '').trim().split(/\r?\n/).slice(-15).join('\n    ');
    if (detail) console.log('    ' + detail);
    return 1;
  }
  console.log(`  ✓ ${script} ${sArgs.join(' ')} → exit 0`);
  return 0;
}

function escVerifyTargetProject(ROOT, projOpt, MICRO_GATE, childEnv, dispatchCommand) {
  const projRoot = resolve(projOpt);
  let bad = 0;
  const rProj = spawnSync(process.execPath, [join(ROOT, 'skill/check-escapes.mjs'), '--project', projRoot], { cwd: ROOT, env: childEnv, encoding: 'utf8', timeout: 120000 });
  if (rProj.error || rProj.status !== 0) {
    bad++;
    console.log(`  ✗ 用户项目漏网与硬编码核查失败 (${projRoot}) → exit ${rProj.status}`);
    console.log((rProj.stderr || rProj.stdout || '').trim());
  } else {
    console.log(`  ✓ 用户项目漏网与硬编码核查通过 (${projRoot})`);
  }
  if (!MICRO_GATE && existsSync(join(projRoot, 'contracts'))) {
    const rSt = dispatchCommand(['status'], projRoot);
    if (rSt.exitCode !== 0 && rSt.exitCode !== 1) {
      bad++;
      console.log(`  ✗ 用户项目 donegate status 事故态退 ${rSt.exitCode}：${rSt.stderr || rSt.stdout}`);
    } else {
      console.log(`  ✓ 用户项目 donegate status 可正常计算（exit ${rSt.exitCode}）`);
    }
  }
  return bad;
}

export function runSelfCheckSuites(ctx) {
  const { ROOT, MICRO_GATE, MICRO_GATE_SKIP_SUITES, suites, projOpt, dispatchCommand } = ctx;
  let bad = 0;
  console.log(MICRO_GATE
    ? '=== DoneGate 单卡微门禁自我核查（DONEGATE_MICRO_GATE=1：聚焦 gate-tooling 门禁，跳过跨卡汇总项） ==='
    : '=== DoneGate 自我核查（先扫自己，全绿才准提交生效） ===');
  const isFullMotherRepo = existsSync(join(ROOT, '设计')) && existsSync(join(ROOT, 'decisions'));
  const childEnv = MICRO_GATE ? { ...process.env, DONEGATE_MICRO_GATE: '1' } : process.env;
  const microHabRoot = MICRO_GATE && existsSync(join(ROOT, 'skill/check-ai-habits.mjs')) ? buildMicroGateHabitsRoot(ROOT) : null;
  try {
    for (const [script, sArgs] of suites) {
      if (MICRO_GATE && MICRO_GATE_SKIP_SUITES.has(script)) {
        console.log(`  ↷ [micro-gate] 跳过跨卡全局项：${script} ${sArgs.join(' ')}`.trimEnd());
        continue;
      }
      bad += escRunSingleSuite(ROOT, script, sArgs, MICRO_GATE, isFullMotherRepo, microHabRoot, childEnv);
    }
  } finally {
    if (microHabRoot) rmSync(microHabRoot, { recursive: true, force: true });
  }
  if (projOpt) bad += escVerifyTargetProject(ROOT, projOpt, MICRO_GATE, childEnv, dispatchCommand);
  return bad;
}
