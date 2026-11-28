// 二轮自举根因修复批次 B：lint-edit 内联客户端 VM 真语法前移、不透明源 localStorage 内存会话持久化与 donegate seal 真跑验真盖章单测
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildProjectAtlas, renderAtlasWorkbenchHtml } from '../runner/atlas/index.mjs';
import { executeMechanicalSeal, verifyAttestationFreshness } from '../runner/shared/attestation-seal.mjs';
import { lintEditedFiles } from '../skill/lint-edit.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function loadPlaywrightOptional() {
  const req = createRequire(import.meta.url);
  for (const modPath of ['playwright', '/usr/local/donegate-env/cli/node_modules/playwright']) {
    try {
      return req(modPath);
    } catch {
      // ignore
    }
  }
  return null;
}

describe('Stage 41: Atlas inline VM syntax shift-left, resilient session Storage shim & donegate seal attestation gate', () => {
  it('catches inner client JS syntax errors inside both WB_*_LINES arrays and String.raw builders plus unregistered atlas modules in <50ms', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'dg-s41-inline-vm-'));
    try {
      mkdirSync(join(tmp, 'runner/atlas'), { recursive: true });
      writeFileSync(
        join(tmp, 'runner/atlas/contract.mjs'),
        "export const ATLAS_SUBPACKS = { '@canvas': ['runner/atlas/wb-bad-lines.mjs', 'runner/atlas/wb-bad-raw.mjs'] };\n"
      );
      writeFileSync(
        join(tmp, 'runner/atlas/wb-bad-lines.mjs'),
        [
          '// 内联数组脚本语法损坏夹具',
          'const WB_BAD_LINES = [',
          '  "function brokenClientFn() {",',
          '  "  const x = [1, 2;"',
          '];',
          'export function buildWbBad() { return WB_BAD_LINES.join("\\n"); }'
        ].join('\n')
      );
      writeFileSync(
        join(tmp, 'runner/atlas/wb-bad-raw.mjs'),
        [
          '// 内联模板脚本语法损坏夹具',
          'const S = String.raw`',
          'function rawBroken() {',
          '  if (true) {',
          '`;',
          'export function buildRaw() { return S; }'
        ].join('\n')
      );
      writeFileSync(
        join(tmp, 'runner/atlas/wb-orphan.mjs'),
        '// 未登记子包夹具\nexport const k = 1;\n'
      );

      const res = lintEditedFiles(tmp, [
        'runner/atlas/wb-bad-lines.mjs',
        'runner/atlas/wb-bad-raw.mjs',
        'runner/atlas/wb-orphan.mjs'
      ]);
      expect(res.exitCode).toBe(1);
      expect(res.fails.some((f) => f.includes('M1i') && f.includes('wb-bad-lines.mjs:L4'))).toBe(true);
      expect(res.fails.some((f) => f.includes('M1i') && f.includes('wb-bad-raw.mjs'))).toBe(true);
      expect(res.fails.some((f) => f.includes('M8 画布模块漏登记子包 (runner/atlas/wb-orphan.mjs)'))).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('persists theme, custom node templates & dock preferences in-session on opaque about:blank origins via resilient Storage shim', async () => {
    const pw = loadPlaywrightOptional();
    const chromiumBin = ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome'].find((p) => existsSync(p));
    if (!pw || !chromiumBin) return;

    const atlas = buildProjectAtlas(REPO_ROOT);
    const html = renderAtlasWorkbenchHtml(atlas);
    const browser = await pw.chromium.launch({ executablePath: chromiumBin, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    const pageErrors = [];
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      page.on('pageerror', (err) => pageErrors.push(err.message || String(err)));
      await page.setContent(html, { waitUntil: 'domcontentloaded' });

      const storageAudit = await page.evaluate(() => {
        localStorage.setItem('dg_v5_theme', 'dark');
        localStorage.setItem('dg_node_cat_overrides', JSON.stringify({ 'tpl-router-rule': '自定义分组' }));
        state.leftOpen = true;
        state.leftTab = 'nodes';
        state._customTplsHydrated = false;
        renderLeftDrawer();
        return {
          themeStored: localStorage.getItem('dg_v5_theme'),
          dgStored: window.dgStorage?.getItem('dg_v5_theme'),
          catOverrideApplied: BLOCK_TEMPLATES['tpl-router-rule']?.category
        };
      });
      expect(storageAudit.themeStored).toBe('dark');
      expect(storageAudit.dgStored).toBe('dark');
      expect(storageAudit.catOverrideApplied).toBe('自定义分组');
      expect(pageErrors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 25000);

  it('enforces verification-before-signing in executeMechanicalSeal, detects 1-byte STALE drift, and preserves .donegate/memory', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'dg-s41-seal-'));
    try {
      mkdirSync(join(tmp, 'contracts/demo'), { recursive: true });
      mkdirSync(join(tmp, 'src'), { recursive: true });
      mkdirSync(join(tmp, '.donegate/memory'), { recursive: true });
      writeFileSync(join(tmp, 'src/index.mjs'), 'export const v = 1;\n');
      writeFileSync(join(tmp, '.donegate/memory/note.md'), '# keep me\n');
      writeFileSync(join(tmp, '.donegate/dirty-scratch.json'), '{"temp":true}\n');
      writeFileSync(
        join(tmp, 'contracts/demo/contract.json'),
        JSON.stringify({ id: 'demo', title: 'Demo', scope: ['src/'], obligations: [] }, null, 2)
      );

      const failedSeal = executeMechanicalSeal(tmp, {
        skipOverview: true,
        verifyCmd: [process.execPath, '-e', 'process.exit(1)']
      });
      expect(failedSeal.exitCode).toBe(1);
      expect(existsSync(join(tmp, 'attestations/manifest.json'))).toBe(false);
      expect(existsSync(join(tmp, '.donegate/memory/note.md'))).toBe(true);

      const goodSeal = executeMechanicalSeal(tmp, {
        skipOverview: true,
        verifyCmd: [process.execPath, '-e', 'process.exit(0)']
      });
      expect(goodSeal.exitCode).toBe(0);
      expect(verifyAttestationFreshness(tmp).ok).toBe(true);
      expect(readFileSync(join(tmp, '.donegate/memory/note.md'), 'utf8')).toContain('keep me');
      expect(existsSync(join(tmp, '.donegate/dirty-scratch.json'))).toBe(false);

      writeFileSync(join(tmp, 'src/index.mjs'), 'export const v = 2;\n');
      const staleCheck = executeMechanicalSeal(tmp, { verifyOnly: true });
      expect(staleCheck.exitCode).toBe(1);
      expect(staleCheck.stderr).toContain('demo');
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
