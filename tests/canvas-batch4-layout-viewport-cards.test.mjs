import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildProjectAtlas, renderAtlasWorkbenchHtml } from '../runner/atlas/index.mjs';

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

describe('Canvas-Batch 4: trunk-aligned layout, mechanical stats parity, viewport memory, ghost anchors & Infra Tray', () => {
  it('renders Infra Tray, ghost upstream/downstream anchors, per-plane viewport memory, and blocks fake inline rename in headless Chromium', async () => {
    const pw = loadPlaywrightOptional();
    const chromiumBin = ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome'].find((p) => existsSync(p));
    if (!pw || !chromiumBin || !existsSync(join(REPO_ROOT, 'functions/f01-product-blueprint.json'))) return;

    const atlas = buildProjectAtlas(REPO_ROOT);
    const html = renderAtlasWorkbenchHtml(atlas);

    const browser = await pw.chromium.launch({
      executablePath: chromiumBin,
      args: ['--no-sandbox', '--disable-dev-shm-usage']
    });
    const pageErrors = [];
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      page.on('pageerror', (err) => pageErrors.push(err.message || String(err)));
      await page.route('https://donegate.local/**', async (route) => {
        const reqUrl = new URL(route.request().url());
        if (reqUrl.pathname === '/donegate/api/canvas') {
          await route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
          return;
        }
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
      });
      await page.goto('https://donegate.local/donegate/api/canvas', { waitUntil: 'domcontentloaded' });

      await page.click('[data-rail-tab="assets"]');
      await page.click('#btn-auto-tidy');

      // 1) Verify Brandes-Kopf trunk alignment: all 6 L1 product stage cards share an aligned horizontal trunk Y!
      const l1Audit = await page.evaluate(() => {
        const nodes = getActiveNodesList();
        const ys = nodes.map((n) => n.y);
        const stats = nodes.map((n) => computeSandboxNodeStats(n).pct);
        const trayEl = document.getElementById('dg-infra-tray');
        return {
          count: nodes.length,
          uniqueYs: [...new Set(ys)],
          stats,
          trayVisible: Boolean(trayEl && !trayEl.classList.contains('hidden')),
          trayText: trayEl ? trayEl.textContent : ''
        };
      });
      expect(l1Audit.count).toBe(6);
      expect(l1Audit.uniqueYs.length).toBe(1);
      expect(l1Audit.stats.every((p) => p === 100)).toBe(true);
      expect(l1Audit.trayVisible).toBe(true);
      expect(l1Audit.trayText).toContain('shared-primitives');
      expect(l1Audit.trayText).toContain('shared-deps-pool');

      // 2) Pan/zoom L1 to a custom coordinate, drill into Stage 2 (f02), verify Ghost Upstream (f01) & Downstream (f03) anchors, then pop back and verify exact L1 viewport restoration!
      await page.evaluate(() => {
        state.panX = 215;
        state.panY = 175;
        state.zoom = 0.82;
        applyViewportTransform();
        enterSubgraphNode('f02-brick-forge-and-adapters');
      });

      const l2GhostAudit = await page.evaluate(() => {
        const gEl = document.getElementById('dg-ghost-anchors');
        const cardsTxt = Array.from(document.querySelectorAll('#cards-layer .node-card')).map((c) => c.textContent || '').join('\n');
        return {
          visible: Boolean(gEl && !gEl.classList.contains('hidden')),
          text: gEl ? gEl.textContent : '',
          hasWorkflowEquipPill: cardsTxt.includes('dg-')
        };
      });
      expect(l2GhostAudit.visible).toBe(true);
      expect(l2GhostAudit.text).toContain('立项与产品蓝图定界');
      expect(l2GhostAudit.text).toContain('变焦驾驶舱与受控派工编排');
      expect(l2GhostAudit.hasWorkflowEquipPill).toBe(true);

      // Jump directly to downstream Stage 3 via ghost anchor, then pop to depth 0 and check saved L1 viewport!
      await page.evaluate(() => {
        jumpGhostPeerSubgraph('f03-autopilot-and-cockpit');
      });
      const jumpedId = await page.evaluate(() => state.sbSubgraphStack[state.sbSubgraphStack.length - 1]?.sgNode?.id);
      expect(jumpedId).toBe('f03-autopilot-and-cockpit');

      const restoredVp = await page.evaluate(() => {
        popSubgraphToDepth(0);
        return { panX: state.panX, panY: state.panY, zoom: state.zoom };
      });
      expect(restoredVp).toEqual({ panX: 215, panY: 175, zoom: 0.82 });

      // 3) Verify fake frontend-only double-click rename is blocked on governed product cards
      const renameBlocked = await page.evaluate(() => {
        for (let i = 0; i < 2; i++) {
          const titleEl = document.querySelector('[data-card-title="f01-product-blueprint"]');
          const rect = titleEl.getBoundingClientRect();
          titleEl.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: rect.left + 5, clientY: rect.top + 5 }));
          titleEl.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, clientX: rect.left + 5, clientY: rect.top + 5 }));
        }
        return {
          editingId: state.editingCardTitleId || null,
          toast: document.getElementById('toast-pill')?.textContent || ''
        };
      });
      expect(renameBlocked.editingId).toBeNull();
      expect(renameBlocked.toast).toContain('functions/*.json');
      expect(pageErrors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 30000);
});
