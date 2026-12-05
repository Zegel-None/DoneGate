// Stage 49 单测：dsh-adapter / ast-stub modifies-guard / teeth-ach vacuity-and-focus / dom-wiring-graph 单元测试
import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dshHarnessAdapter } from '../runner/harnesses/dsh-adapter.mjs';
import {
  computeSignatureChangeObligations,
  extractExportedSymbolFingerprints,
  mgNormalizeCodePreservingLiterals,
  verifyAllowedModifiedSymbols
} from '../runner/core/ast-stub/modifies-guard.mjs';
import {
  EPHEMERAL_CATCH_REL_DIR,
  buildCatchFocusHint,
  findStagedEphemeralCatchFile,
  probeTargetFunctionVacuity,
  resolveWorkflowAchTarget,
  stageEphemeralCatchTest
} from '../runner/core/teeth-ach/vacuity-and-focus.mjs';
import {
  buildDomWiringGraph,
  computeFileLineMetrics,
  expandScopeWithWebAssets,
  extractFileDomWiring,
  formatDomWiringStubComment,
  resolveSubpackFocusPatterns
} from '../runner/core/dom-wiring-graph.mjs';
import {
  extractConventionApiRoute,
  normalizeFullstackRoutePath
} from '../runner/core/dom-wiring-graph/fullstack-edges.mjs';

const tempDirs = [];

function makeTempDir(prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop(), { recursive: true, force: true });
  }
});

describe('Stage 49 · runner/harnesses/dsh-adapter.mjs', () => {
  it('exposes protocol metadata and detects not-detected / available / installed states', () => {
    expect(dshHarnessAdapter.id).toBe('dsh');
    expect(dshHarnessAdapter.implemented).toBe(true);
    expect(dshHarnessAdapter.capabilities).toEqual(['web-plugin', 'skills', 'presets', 'workbench-ui']);

    const sandbox = makeTempDir('dg-s49-dsh-');
    const missingHome = join(sandbox, 'missing-dsh');
    expect(dshHarnessAdapter.detect({ dshHome: missingHome })).toMatchObject({
      available: false,
      installed: false,
      state: 'not-detected'
    });

    const dshHome = join(sandbox, 'dsh-home');
    mkdirSync(dshHome, { recursive: true });
    expect(dshHarnessAdapter.detect({ dshHome })).toMatchObject({
      available: true,
      installed: false,
      state: 'available'
    });

    const bundleDir = join(dshHome, 'profiles', 'web', 'node_modules', '@local', 'dsh-donegate');
    mkdirSync(bundleDir, { recursive: true });
    const installed = dshHarnessAdapter.detect({ dshHome });
    expect(installed.available).toBe(true);
    expect(installed.installed).toBe(true);
    expect(installed.state).toBe('installed');
    expect(installed.detail).toContain('@local/dsh-donegate');
  });

  it('reports local skill vs web bundle status, executes install script, and blocks unsafe uninstall', () => {
    const sandbox = makeTempDir('dg-s49-dsh-inst-');
    const dshHome = join(sandbox, 'dsh');
    const projectRoot = join(sandbox, 'proj');
    const donegateRoot = join(sandbox, 'dg');
    mkdirSync(dshHome, { recursive: true });
    mkdirSync(projectRoot, { recursive: true });
    mkdirSync(join(donegateRoot, 'skill'), { recursive: true });

    const beforeStatus = dshHarnessAdapter.status({ dshHome, projectRoot });
    expect(beforeStatus.ok).toBe(true);
    expect(beforeStatus.installed).toBe(false);
    expect(beforeStatus.bundleExists).toBe(false);
    expect(beforeStatus.localSkillsInstalled).toBe(false);

    const missingInstall = dshHarnessAdapter.install({ donegateRoot, projectRoot });
    expect(missingInstall.ok).toBe(false);
    expect(missingInstall.exitCode).toBe(3);

    const installScript = join(donegateRoot, 'skill', 'install-skills.mjs');
    writeFileSync(installScript, [
      "import { mkdirSync, writeFileSync } from 'node:fs';",
      "import { join } from 'node:path';",
      "const target = join(process.cwd(), '.dsh', 'skills', 'donegate');",
      'mkdirSync(target, { recursive: true });',
      "writeFileSync(join(target, 'SKILL.md'), '# ok\\n', 'utf8');",
      "console.log('installed stub');"
    ].join('\n'), 'utf8');

    const okInstall = dshHarnessAdapter.install({ donegateRoot, projectRoot });
    expect(okInstall.ok).toBe(true);
    expect(okInstall.exitCode).toBe(0);
    expect(okInstall.detail).toContain('installed stub');

    const afterStatus = dshHarnessAdapter.status({ dshHome, projectRoot });
    expect(afterStatus.installed).toBe(true);
    expect(afterStatus.localSkillsInstalled).toBe(true);
    expect(afterStatus.summary).toContain('.dsh/skills');

    writeFileSync(installScript, "console.error('boom'); process.exit(2);\n", 'utf8');
    const failInstall = dshHarnessAdapter.install({ donegateRoot, projectRoot });
    expect(failInstall.ok).toBe(false);
    expect(failInstall.exitCode).toBe(2);
    expect(failInstall.reason).toContain('boom');

    const uninst = dshHarnessAdapter.uninstall();
    expect(uninst.ok).toBe(false);
    expect(uninst.exitCode).toBe(3);
    expect(uninst.reason).toContain('@local/dsh-donegate');
  });
});

describe('Stage 49 · runner/core/ast-stub/modifies-guard.mjs', () => {
  it('normalizes code preserving string literals while stripping comments', () => {
    const raw = [
      'export function greet(name) { // inline comment',
      '  /* block comment */',
      "  return 'hello   world \\'!';",
      '}'
    ].join('\n');
    const norm = mgNormalizeCodePreservingLiterals(raw);
    expect(norm).toContain("'hello world \\'!'");
    expect(norm).not.toContain('inline comment');
    expect(norm).not.toContain('block comment');
    const diffLit = mgNormalizeCodePreservingLiterals(raw.replace('hello   world', 'goodbye world'));
    expect(diffLit).not.toBe(norm);
  });

  it('extracts function, class, arrow, and typed variable export fingerprints', () => {
    const src = [
      'export async function runTask(id, opts) { return id; }',
      'export default class EngineBase extends BaseRunner { step() {} }',
      'export const arrowMulti = (a, b = 1) => a + b;',
      'export const arrowSingle = item => item;',
      'export const MAX_RETRIES: number = 3;'
    ].join('\n');
    const fps = extractExportedSymbolFingerprints(src, '.ts');
    expect(fps.get('runTask')?.signature).toBe('export async function runTask(id, opts);');
    expect(fps.get('EngineBase')?.signature).toBe('export default class EngineBase extends BaseRunner');
    expect(fps.get('arrowMulti')?.signature).toBe('export function arrowMulti(a, b = 1);');
    expect(fps.get('arrowSingle')?.signature).toBe('export function arrowSingle(item);');
    expect(fps.get('MAX_RETRIES')?.signature).toBe('export const MAX_RETRIES: number;');
  });

  it('enforces modifies frame for tampered implementation, signature, removal, addition, and wildcards', () => {
    const before = [
      'export function alpha(x) { return x + 1; }',
      'export function beta(y) { return y * 2; }'
    ].join('\n');

    expect(verifyAllowedModifiedSymbols(before, before, [], { relPath: 'src/mod.mjs' }).ok).toBe(true);

    const bodyTampered = [
      'export function alpha(x) { return x + 99; }',
      'export function beta(y) { return y * 2; }'
    ].join('\n');
    const badImpl = verifyAllowedModifiedSymbols(before, bodyTampered, ['beta'], { relPath: 'src/mod.mjs' });
    expect(badImpl.ok).toBe(false);
    expect(badImpl.code).toBe('MODIFIES_FRAME_VIOLATION');
    expect(badImpl.violations[0]).toMatchObject({ symbol: 'alpha', kind: 'implementation_tampered' });

    expect(verifyAllowedModifiedSymbols(before, bodyTampered, ['src/mod.mjs::alpha'], { relPath: 'src/mod.mjs' }).ok).toBe(true);
    expect(verifyAllowedModifiedSymbols(before, bodyTampered, ['*'], { relPath: 'src/mod.mjs' }).ok).toBe(true);

    const sigChangedAndRemoved = [
      'export function alpha(x, z = 0) { return x + z; }',
      'export function gamma() { return 0; }'
    ].join('\n');
    const multiViol = verifyAllowedModifiedSymbols(before, sigChangedAndRemoved, [], { relPath: 'src/mod.mjs' });
    expect(multiViol.ok).toBe(false);
    expect(multiViol.violations.map((v) => v.kind).sort()).toEqual([
      'added_unauthorized_export',
      'deleted_unauthorized_export',
      'signature_tampered'
    ]);
    expect(multiViol.signatureChanges.map((c) => c.changeKind).sort()).toEqual(['removed', 'signature_changed']);

    const allowAdd = verifyAllowedModifiedSymbols(
      before,
      `${before}\nexport function gamma() { return 0; }`,
      [],
      { relPath: 'src/mod.mjs', allowNewExports: true }
    );
    expect(allowAdd.ok).toBe(true);
  });

  it('computes downstream signature change obligations from edge arrays and map graphs', () => {
    const resFromEdges = computeSignatureChangeObligations(
      [
        { file: 'src/a.mjs', symbol: 'calc', beforeSignature: '(x)', afterSignature: '(x, y)' },
        { file: 'src/a.mjs', symbol: 'unchanged', beforeSignature: '(x)', afterSignature: '(x)' }
      ],
      [
        { callerFile: 'src/a.mjs', targetFile: 'src/a.mjs', calleeSymbol: 'calc' },
        { callerFile: 'src/b.mjs', targetFile: 'src/a.mjs', calleeSymbol: 'calc' },
        { callerFile: 'src/c.mjs', targetFile: 'src/a.mjs', calleeSymbol: 'calc' }
      ]
    );
    expect(resFromEdges.affectedFiles).toEqual(['src/b.mjs', 'src/c.mjs']);
    expect(resFromEdges.totalObligations).toBe(2);

    const graphMap = new Map([['fmt', new Set(['src/a.mjs', 'src/d.mjs'])]]);
    const resFromMap = computeSignatureChangeObligations(['src/a.mjs::fmt'], graphMap, { includeDefiningFile: true });
    expect(resFromMap.affectedFiles).toEqual(['src/a.mjs', 'src/d.mjs']);
  });
});

describe('Stage 49 · runner/core/teeth-ach/vacuity-and-focus.mjs', () => {
  it('stages and discovers ephemeral catch tests and extracts git diff focus hints', () => {
    const repo = makeTempDir('dg-s49-vac-');
    expect(findStagedEphemeralCatchFile(repo)).toBeNull();
    expect(buildCatchFocusHint(repo, [])).toContain('当前无未归档改动文件');

    const stagedPy = stageEphemeralCatchTest(repo, { id: 'check:1', ext: '.py', code: 'assert True\n' });
    expect(stagedPy.relPath).toBe(`${EPHEMERAL_CATCH_REL_DIR}/check_1.catch.py`);
    const stagedJs = stageEphemeralCatchTest(repo, { name: 'alpha.catch.mjs', code: 'export const ok = 1;\n' });
    expect(existsSync(stagedJs.absPath)).toBe(true);
    expect(findStagedEphemeralCatchFile(repo)?.relPath).toBe(`${EPHEMERAL_CATCH_REL_DIR}/alpha.catch.mjs`);

    spawnSync('git', ['init'], { cwd: repo, encoding: 'utf8', windowsHide: true });
    spawnSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repo, encoding: 'utf8', windowsHide: true });
    spawnSync('git', ['config', 'user.name', 'Test'], { cwd: repo, encoding: 'utf8', windowsHide: true });
    writeFileSync(join(repo, 'app.mjs'), 'export function compute(v) {\n  return v + 1;\n}\n', 'utf8');
    spawnSync('git', ['add', 'app.mjs'], { cwd: repo, encoding: 'utf8', windowsHide: true });
    spawnSync('git', ['commit', '-m', 'init'], { cwd: repo, encoding: 'utf8', windowsHide: true });
    writeFileSync(join(repo, 'app.mjs'), 'export function compute(v) {\n  return v + 2;\n}\n', 'utf8');

    const hint = buildCatchFocusHint(repo, ['./app.mjs']);
    expect(hint).toContain('[app.mjs]');
    expect(hint).toContain('变更邻域符号');
  });

  it('probes vacuous vs reached target functions and restores original file bytes', () => {
    const repo = makeTempDir('dg-s49-probe-');
    const modPath = join(repo, 'calc.mjs');
    const origCode = [
      'export function addOne(n) {',
      '  return n + 1;',
      '}',
      'export const dbl = (n) => n * 2;'
    ].join('\n');
    writeFileSync(modPath, origCode, 'utf8');

    expect(probeTargetFunctionVacuity(repo, {}).code).toBe('VACUITY_INVALID_ARGS');
    expect(probeTargetFunctionVacuity(repo, { file: '../escape.mjs', functionName: 'x', command: 'node -v' }).code).toBe('VACUITY_TARGET_MISSING');
    expect(probeTargetFunctionVacuity(repo, { file: 'calc.mjs', functionName: 'nonExistent', command: 'node -v' }).code).toBe('TARGET_SYMBOL_NOT_FOUND');

    const vacRes = probeTargetFunctionVacuity(repo, {
      file: 'calc.mjs',
      functionName: 'addOne',
      command: `${JSON.stringify(process.execPath)} -e "process.exit(0)"`
    });
    expect(vacRes.ok).toBe(false);
    expect(vacRes.vacuous).toBe(true);
    expect(vacRes.code).toBe('VACUOUS_TEST_UNREACHED_TARGET');
    expect(readFileSync(modPath, 'utf8')).toBe(origCode);

    const reachedBlock = probeTargetFunctionVacuity(repo, {
      file: 'calc.mjs',
      functionName: 'addOne',
      command: `${JSON.stringify(process.execPath)} -e "import('./calc.mjs').then(m => m.addOne(1))"`
    });
    expect(reachedBlock.ok).toBe(true);
    expect(reachedBlock.vacuous).toBe(false);
    expect(reachedBlock.reachedTarget).toBe(true);
    expect(reachedBlock.code).toBe('TARGET_REACHED_KILLED');
    expect(readFileSync(modPath, 'utf8')).toBe(origCode);

    const reachedArrow = probeTargetFunctionVacuity(repo, {
      file: 'calc.mjs',
      functionName: 'dbl',
      command: `${JSON.stringify(process.execPath)} -e "import('./calc.mjs').then(m => m.dbl(2))"`
    });
    expect(reachedArrow.ok).toBe(true);
    expect(readFileSync(modPath, 'utf8')).toBe(origCode);
  });

  it('resolves ACH workflow target from staged ach-target.json and contract.json', () => {
    const repo = makeTempDir('dg-s49-ach-');
    expect(resolveWorkflowAchTarget(repo)).toBeNull();

    mkdirSync(join(repo, EPHEMERAL_CATCH_REL_DIR), { recursive: true });
    mkdirSync(join(repo, 'contracts', 'demo'), { recursive: true });
    writeFileSync(join(repo, EPHEMERAL_CATCH_REL_DIR, 'ach-target.json'), JSON.stringify({
      contractId: 'demo',
      criterionId: 'ob-1',
      mutants: [{ id: 'm1' }]
    }), 'utf8');
    writeFileSync(join(repo, 'contracts', 'demo', 'contract.json'), JSON.stringify({
      id: 'demo',
      obligations: [{ id: 'ob-1', command: 'npm test' }]
    }), 'utf8');

    const resolved = resolveWorkflowAchTarget(repo);
    expect(resolved?.contract.id).toBe('demo');
    expect(resolved?.ob.id).toBe('ob-1');
    expect(resolved?.mutants).toEqual([{ id: 'm1' }]);
  });
});

describe('Stage 49 · runner/core/dom-wiring-graph.mjs & fullstack-edges.mjs', () => {
  it('resolves subpack focus aliases from target subpacks and facade contract.mjs', () => {
    const repo = makeTempDir('dg-s49-subpack-');
    mkdirSync(join(repo, 'runner', 'atlas'), { recursive: true });
    writeFileSync(join(repo, 'runner', 'atlas', 'contract.mjs'), [
      'export const ATLAS_SUBPACKS = Object.freeze({',
      "  'core-ui': ['wb-dom.mjs', 'runner/atlas/wb-events.mjs']",
      '});'
    ].join('\n'), 'utf8');

    const expanded = resolveSubpackFocusPatterns(repo, {
      scope: ['runner/atlas'],
      subpacks: { '@custom': ['runner/atlas/custom.mjs'] }
    }, ['@core-ui', '@custom', 'runner/atlas/extra.mjs', '@core-ui']);
    expect(expanded).toEqual([
      'runner/atlas/wb-dom.mjs',
      'runner/atlas/wb-events.mjs',
      'runner/atlas/custom.mjs',
      'runner/atlas/extra.mjs'
    ]);
  });

  it('builds DOM, action, fullstack API, and CSS wiring edges across files', () => {
    expect(normalizeFullstackRoutePath('https://localhost:3000/api/items/${itemId}?full=1')).toBe('/api/items/:param');
    expect(normalizeFullstackRoutePath('/assets/logo.png')).toBeNull();
    expect(extractConventionApiRoute('app/(admin)/users/[id]/route.ts')).toBe('/users/:param');
    expect(extractConventionApiRoute('pages/api/v1/[...slug].js')).toBe('/api/v1/:param');
    expect(extractConventionApiRoute('routes/api/items/+server.ts')).toBe('/api/items');

    const files = new Map([
      ['server/api.mjs', "app.get('/api/orders/:id', (req, res) => {});\n"],
      ['styles/theme.css', '.order-panel { color: red; } .flex { display: flex; }\n'],
      ['runner/atlas/wb-view.mjs', [
        'wb.renderOrder = () => {};',
        'Object.assign(wb, { refreshPanel() {} });',
        'wb.state.count = 1;',
        "const html = '<div id=\"orderBox\" class=\"order-panel p-4\" data-action=\"save-order\"></div><span color=\"#ff00aa\" id=\"ff00aa\"></span>';",
        'fetch(`/api/orders/${orderId}`);'
      ].join('\n')],
      ['runner/atlas/wb-events.mjs', [
        'wb.renderOrder();',
        "const box = document.getElementById('orderBox');",
        "document.querySelector('#orderBox');",
        "function onAct(action) { if (action === 'save-order') wb.refreshPanel(); }"
      ].join('\n')]
    ]);

    const { byFile, edges } = buildDomWiringGraph(files);
    const viewW = byFile.get('runner/atlas/wb-view.mjs');
    expect(viewW.wbDefs).toEqual(['refreshPanel', 'renderOrder']);
    expect(viewW.domDefs).toEqual(['orderBox']);
    expect(viewW.actionTriggers).toEqual(['save-order']);
    expect(viewW.apiRefs).toEqual(['/api/orders/:param']);
    expect(viewW.cssRefs).toEqual(['order-panel']);

    expect(edges.get('runner/atlas/wb-view.mjs').has('runner/atlas/wb-events.mjs')).toBe(true);
    expect(edges.get('runner/atlas/wb-view.mjs').has('server/api.mjs')).toBe(true);
    expect(edges.get('runner/atlas/wb-view.mjs').has('styles/theme.css')).toBe(true);

    const stub = formatDomWiringStubComment('runner/atlas/wb-view.mjs', viewW);
    expect(stub).toContain('wbDefs=[refreshPanel, renderOrder]');
    expect(stub).toContain('apiRoutes=[/api/orders/:param]');
    expect(stub).toContain('cssClasses=[order-panel]');
    expect(formatDomWiringStubComment('plain.mjs', extractFileDomWiring('', 'plain.mjs'))).toBe('');
  });

  it('deducts static template/join lines in computeFileLineMetrics and expands web assets', () => {
    const pyMetrics = computeFileLineMetrics('def f():\n    return 1\n', 'mod.py');
    expect(pyMetrics).toEqual({ effectiveLines: 2, physicalLines: 2, maxProceduralFnLines: 2 });

    const staticLines = Array.from({ length: 14 }, (_, i) => `<div>row ${i}</div>`).join('\n');
    const jsSrc = [
      'export function renderPanel() {',
      '  const html = `',
      staticLines,
      '  `;',
      '  return html;',
      '}'
    ].join('\n');
    const jsMetrics = computeFileLineMetrics(jsSrc, 'panel.mjs');
    expect(jsMetrics.physicalLines).toBe(19);
    expect(jsMetrics.maxProceduralFnLines).toBeLessThan(8);

    const sandbox = makeTempDir('dg-s49-assets-');
    mkdirSync(join(sandbox, 'src', 'tests'), { recursive: true });
    mkdirSync(join(sandbox, 'src', 'node_modules', 'pkg'), { recursive: true });
    writeFileSync(join(sandbox, 'src', 'panel.css'), '.panel-card { display: block; }\n', 'utf8');
    writeFileSync(join(sandbox, 'src', 'tests', 'skip.html'), '<div></div>\n', 'utf8');
    writeFileSync(join(sandbox, 'src', 'node_modules', 'pkg', 'skip.css'), '.x{}\n', 'utf8');
    const expanded = expandScopeWithWebAssets(sandbox, ['src'], ['src/index.mjs']);
    expect(expanded).toEqual(['src/index.mjs', 'src/panel.css']);
  });
});
