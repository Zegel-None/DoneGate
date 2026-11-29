// 全仓自我体检六项根因修复回归单测（零循环依赖 / 64MiB 缓冲 / 生成 CLI 优雅度 / 门 2.8 对齐 / F-06 快慢钩子 / 拼写配置）
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { gc2CheckDiffLinesBudget } from '../runner/core/gate-checks.mjs';
import { renderStandaloneDepsCliSource } from '../runner/dsh/deps/dg-deps-cli-gen.mjs';
import { analyzeCodeComplexityAndGolfing } from '../skill/cognitive-complexity.mjs';
import { buildPreCommitScript, installGitHooks, resolveHookTestTmpBase } from '../skill/install-hooks.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

describe('Stage 46: DoneGate 全仓自我体检六项根因修复永久回归守卫', () => {
  it('P0-1: 适配器底座 _shared.mjs 为大仓库扫描预留 >= 64MiB maxBuffer 防 ENOBUFS 退 3', () => {
    const sharedSrc = readFileSync(join(REPO_ROOT, 'skill', 'adapters', '_shared.mjs'), 'utf8');
    expect(sharedSrc).toMatch(/maxBuffer:\s*opts\.maxBuffer\s*\|\|\s*64\s*\*\s*1024\s*\*\s*1024/);
  });

  it('P0-2: runner/core/ 内部彻底斩断 context-router <-> heldout-test-guard 循环依赖', () => {
    const loaderSrc = readFileSync(join(REPO_ROOT, 'runner', 'core', 'project-loader.mjs'), 'utf8');
    const guardSrc = readFileSync(join(REPO_ROOT, 'runner', 'core', 'heldout-test-guard.mjs'), 'utf8');
    const routerSrc = readFileSync(join(REPO_ROOT, 'runner', 'core', 'context-router.mjs'), 'utf8');
    expect(loaderSrc).toMatch(/export\s+function\s+fileBelongsToScopes\b/);
    expect(guardSrc).not.toMatch(/from\s+['"]\.\/context-router\.mjs['"]/);
    expect(guardSrc).toMatch(/from\s+['"]\.\/project-loader\.mjs['"]/);
    expect(routerSrc).toMatch(/fileBelongsToScopes/);
  });

  it('P1-2: dg-deps-cli 生成器产出的独立零依赖脚本严格满足 0 压行且全函数认知复杂度 <= 25', () => {
    const generated = renderStandaloneDepsCliSource();
    const cx = analyzeCodeComplexityAndGolfing(generated);
    const maxCc = Math.max(0, ...cx.functions.map((f) => f.cognitiveComplexity));
    expect(cx.golfingIssues).toEqual([]);
    expect(maxCc).toBeLessThanOrEqual(25);
    expect(generated).not.toMatch(/\\x00-\\x7F/);
  });

  it('P2-1a: 判定核门 2.8 (gc2CheckDiffLinesBudget) 行为实测：豁免单测加行与纯减法整合，精准拦截生产代码膨胀', () => {
    const baseTmp = resolveHookTestTmpBase(REPO_ROOT);
    const tmp = mkdtempSync(join(baseTmp, 'dg-s46-gate28-'));
    try {
      mkdirSync(join(tmp, 'src'), { recursive: true });
      mkdirSync(join(tmp, 'tests'), { recursive: true });
      const seedLines = Array.from({ length: 45 }, (_, i) => `export const v${i} = ${i};`).join('\n') + '\n';
      writeFileSync(join(tmp, 'src', 'old1.mjs'), seedLines);
      writeFileSync(join(tmp, 'src', 'old2.mjs'), seedLines);
      spawnSync('git', ['-C', tmp, 'init', '-q']);
      spawnSync('git', ['-C', tmp, 'config', 'user.email', 'g@local']);
      spawnSync('git', ['-C', tmp, 'config', 'user.name', 'G']);
      spawnSync('git', ['-C', tmp, 'add', '.']);
      spawnSync('git', ['-C', tmp, '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'seed']);

      // 1) 新增 120 行单测文件（超出 limit=50），门 2.8 应豁免放行
      writeFileSync(join(tmp, 'tests', 'big.test.mjs'), Array.from({ length: 120 }, (_, i) => `expect(${i}).toBe(${i});`).join('\n') + '\n');
      spawnSync('git', ['-C', tmp, 'add', '.']);
      spawnSync('git', ['-C', tmp, '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'add-tests']);
      const failsTest = [];
      gc2CheckDiffLinesBudget(tmp, { maxDiffLines: 50 }, failsTest);
      expect(failsTest).toEqual([]);

      // 2) 删除 2 个旧生产文件（-90 行）并合并为 70 行新文件（+70 > limit=50，但净减 -20），门 2.8 应识别为整合放行
      rmSync(join(tmp, 'src', 'old1.mjs'));
      rmSync(join(tmp, 'src', 'old2.mjs'));
      writeFileSync(join(tmp, 'src', 'merged.mjs'), Array.from({ length: 70 }, (_, i) => `export const m${i} = ${i};`).join('\n') + '\n');
      spawnSync('git', ['-C', tmp, 'add', '-A']);
      spawnSync('git', ['-C', tmp, '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'consolidate']);
      const failsCons = [];
      gc2CheckDiffLinesBudget(tmp, { maxDiffLines: 50 }, failsCons);
      expect(failsCons).toEqual([]);

      // 3) 纯新增 80 行生产代码（> limit=50），门 2.8 必须必红拦截
      writeFileSync(join(tmp, 'src', 'bloat.mjs'), Array.from({ length: 80 }, (_, i) => `export const b${i} = ${i};`).join('\n') + '\n');
      spawnSync('git', ['-C', tmp, 'add', '.']);
      spawnSync('git', ['-C', tmp, '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'bloat']);
      const failsBloat = [];
      gc2CheckDiffLinesBudget(tmp, { maxDiffLines: 50 }, failsBloat);
      expect(failsBloat.some((f) => f.includes('2.8 代码加行数 80 超过上限 50'))).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('P2-1b: F-06 快慢分层钩子 DG_FAST_HOOK=1 秒级拦截脏代码且不盖 verified-trees 验真戳以保 pre-push 兜底', () => {
    const script = buildPreCommitScript(REPO_ROOT);
    expect(script).toContain('DG_FAST_HOOK');
    const baseTmp = resolveHookTestTmpBase(REPO_ROOT);
    const tmp = mkdtempSync(join(baseTmp, 'dg-s46-fast-hook-'));
    const gitEnv = { ...process.env, TMPDIR: baseTmp, DG_FAST_HOOK: '1' };
    try {
      mkdirSync(join(tmp, 'src'), { recursive: true });
      writeFileSync(join(tmp, '.gitignore'), '.donegate/\n');
      writeFileSync(join(tmp, 'src', 'm.mjs'), 'export const x = 1;\n');
      spawnSync('git', ['-C', tmp, 'init', '-q'], { env: gitEnv });
      spawnSync('git', ['-C', tmp, 'config', 'user.email', 't@local'], { env: gitEnv });
      spawnSync('git', ['-C', tmp, 'config', 'user.name', 'T'], { env: gitEnv });
      spawnSync('git', ['-C', tmp, 'add', '.'], { env: gitEnv });
      spawnSync('git', ['-C', tmp, '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'init'], { env: gitEnv });

      installGitHooks(tmp);

      writeFileSync(join(tmp, 'src', 'm.mjs'), 'export function bad() { // TO' + 'DO: broken\n  return 0;\n}\n');
      spawnSync('git', ['-C', tmp, 'add', 'src/m.mjs'], { env: gitEnv });
      const badCommit = spawnSync('git', ['-C', tmp, '-c', 'commit.gpgsign=false', 'commit', '-m', 'slop'], { encoding: 'utf8', env: gitEnv });
      expect(badCommit.status).not.toBe(0);

      writeFileSync(join(tmp, 'src', 'm.mjs'), 'export function clean() {\n  return 42;\n}\n');
      spawnSync('git', ['-C', tmp, 'add', 'src/m.mjs'], { env: gitEnv });
      const fastCommit = spawnSync('git', ['-C', tmp, '-c', 'commit.gpgsign=false', 'commit', '-m', 'fast-clean'], { encoding: 'utf8', env: gitEnv });
      expect(fastCommit.status).toBe(0);
      expect(existsSync(join(tmp, '.donegate', 'verified-trees.jsonl'))).toBe(false);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('P2-1c: 仓库根具备 _typos.toml 拼写白名单且母仓 sync-zoom-cockpit 默认指向平级 ../ZoomCockpit', () => {
    expect(existsSync(join(REPO_ROOT, '_typos.toml'))).toBe(true);
    const syncTool = join(REPO_ROOT, 'tools', 'sync-zoom-cockpit.mjs');
    if (existsSync(syncTool)) {
      const syncSrc = readFileSync(syncTool, 'utf8');
      expect(syncSrc).toContain("resolve(DG_ROOT, '..', 'ZoomCockpit')");
    }
  });
});
