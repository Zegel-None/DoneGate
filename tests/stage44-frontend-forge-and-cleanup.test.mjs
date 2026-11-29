// Stage 44：前端死按钮清零、防重叠布局优化与「开源适配工坊 (Forge)」前后端闭环回归测试
import { createRequire } from 'node:module';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildProjectAtlas, renderAtlasWorkbenchHtml } from '../runner/atlas/index.mjs';
import { listForgePlugins, scaffoldForgePlugin, verifyForgePlugin } from '../runner/dsh/host/forge-routes.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RM_OPTS = { recursive: true, force: true, maxRetries: 5, retryDelay: 100 };

function loadPlaywrightOptional() {
  const req = createRequire(import.meta.url);
  for (const modPath of ['playwright', '/usr/local/donegate-env/cli/node_modules/playwright']) {
    try {
      return req(modPath);
    } catch (err) {
      void err;
    }
  }
  return null;
}

describe('Stage 44: Frontend dead-button cleanup, zero-overlap layout & OSS Plugin Forge studio', () => {
  it('removes dead legacy right-sidebar & fake voice buttons while mounting Forge rail tab and stage', () => {
    const atlas = buildProjectAtlas(REPO_ROOT);
    const html = renderAtlasWorkbenchHtml(atlas);
    expect(html).not.toContain('id="btn-toggle-right"');
    expect(html).not.toContain('id="right-sidebar"');
    expect(html).not.toContain('id="btn-voice-input"');
    expect(html).not.toContain('id="right-splitter"');
    expect(html).toContain('data-rail-tab="forge"');
    expect(html).toContain('id="forge-stage"');
    expect(html).toContain('开源适配工坊 · OSS Plugin Forge');
  });

  it('scaffolds, lists, and live-verifies a real project-local OSS plugin through forge-routes', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'dg-s44-forge-'));
    try {
      writeFileSync(join(tmp, 'README.md'), '# Demo Rules\n', 'utf8');
      const scaf = scaffoldForgePlugin(tmp, {
        toolId: 'demo-lint-tool',
        archetype: 'knowledge-skill',
        title: '演示开源静态扫描',
        repoSlug: 'example/demo-lint-tool'
      });
      expect(scaf.status).toBe(200);
      expect(scaf.body.ok).toBe(true);
      expect(existsSync(join(tmp, 'workflows/bricks/demo-lint-tool/capabilities.json'))).toBe(true);
      expect(existsSync(join(tmp, 'workflows/bricks/demo-lint-tool/verify-plugin.mjs'))).toBe(true);

      const inv = listForgePlugins(tmp);
      const localCard = inv.plugins.find((p) => p.id === 'demo-lint-tool');
      expect(localCard?.scope).toBe('local');
      expect(localCard?.title).toBe('演示开源静态扫描');
      expect(localCard?.hasVerifyScript).toBe(true);

      const rawVer = verifyForgePlugin(tmp, { toolId: 'demo-lint-tool' });
      expect(rawVer.status).toBe(200);
      expect(typeof rawVer.body.durationMs).toBe('number');

      writeFileSync(join(tmp, 'workflows/bricks/demo-lint-tool/verify-plugin.mjs'), 'console.log("PASS demo-lint-tool");\n', 'utf8');
      const ver = verifyForgePlugin(tmp, { toolId: 'demo-lint-tool' });
      expect(ver.status).toBe(200);
      expect(ver.body.ok).toBe(true);
      expect(ver.body.exitCode).toBe(0);
      expect(ver.body.stdout).toContain('PASS demo-lint-tool');
    } finally {
      rmSync(tmp, RM_OPTS);
    }
  });

  it('passes headless Chromium zero-overlap, zero-wrap topbar, and Forge tab click-through with zero pageerrors', async () => {
    const pw = loadPlaywrightOptional();
    const chromiumBin = ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome'].find((p) => existsSync(p));
    if (!pw || !chromiumBin) return;

    const atlas = buildProjectAtlas(REPO_ROOT);
    const html = renderAtlasWorkbenchHtml(atlas);
    const browser = await pw.chromium.launch({ executablePath: chromiumBin, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    const pageErrors = [];
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      page.on('pageerror', (err) => pageErrors.push(err.message || String(err)));
      await page.setContent(html, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(500);

      // Switch to Assets view & check zero-overlap + zero 2-line button wrapping
      await page.click('[data-rail-tab="assets"]');
      await page.waitForTimeout(400);
      const layoutAudit = await page.evaluate(() => {
        const rectsOverlap = (a, b) => Boolean(a && b && a.width > 0 && b.width > 0 && !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom));
        const govRect = document.getElementById('dg-gov-fab-btn')?.getBoundingClientRect();
        const zoomRect = document.getElementById('btn-fit')?.parentElement?.getBoundingClientRect();
        const infraRect = document.getElementById('dg-infra-tray')?.getBoundingClientRect();
        const dockEl = document.getElementById('dsh-floating-dock') || document.getElementById('dsh-sim-input')?.closest('div');
        const dockRect = dockEl ? dockEl.getBoundingClientRect() : null;
        const tidyH = document.getElementById('btn-auto-tidy')?.getBoundingClientRect().height || 0;
        const modeH = document.getElementById('btn-tidy-mode-cycle')?.getBoundingClientRect().height || 0;
        return {
          govZoomOverlap: rectsOverlap(govRect, zoomRect),
          infraDockOverlap: rectsOverlap(infraRect, dockRect),
          tidyH,
          modeH
        };
      });
      expect(layoutAudit.govZoomOverlap).toBe(false);
      expect(layoutAudit.infraDockOverlap).toBe(false);
      expect(layoutAudit.tidyH).toBeLessThanOrEqual(34);
      expect(layoutAudit.modeH).toBeLessThanOrEqual(34);

      // Open Forge Studio tab & verify 6 archetypes + cards render
      await page.click('[data-rail-tab="forge"]');
      await page.waitForTimeout(400);
      const forgeAudit = await page.evaluate(() => ({
        visible: !document.getElementById('forge-stage')?.classList.contains('hidden'),
        archetypeBtns: document.querySelectorAll('[data-forge-arch]').length,
        pluginCards: document.querySelectorAll('[data-forge-card]').length
      }));
      expect(forgeAudit.visible).toBe(true);
      expect(forgeAudit.archetypeBtns).toBe(6);
      expect(forgeAudit.pluginCards).toBeGreaterThan(0);
      expect(pageErrors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 30000);
});
