// Stage 45：C4 人类交互层真闭环冻结判据套件（伪 Visio 物理退役、双视图解耦、缩放 LOD、L3 菱形决策框、Murphy 四态反射边、/api/donegate/xray 与点选批注工作台）
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { WB_CONCAT_MANIFEST, buildProjectAtlas, renderAtlasWorkbenchHtml } from '../runner/atlas/index.mjs';
import { startAtlasHttpServer } from '../runner/dsh/host/serve-atlas.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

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

describe('Stage 45: C4 Human Interaction Layer Truth & Frozen Contract Gate', () => {
  it('1. physically retires wb-snap-rulers.mjs & wb-inline-rename.mjs from disk and WB_CONCAT_MANIFEST', () => {
    expect(existsSync(join(REPO_ROOT, 'runner/atlas/wb-snap-rulers.mjs'))).toBe(false);
    expect(existsSync(join(REPO_ROOT, 'runner/atlas/wb-inline-rename.mjs'))).toBe(false);
    const manifestPaths = WB_CONCAT_MANIFEST.map((m) => m.path);
    expect(manifestPaths).not.toContain('runner/atlas/wb-snap-rulers.mjs');
    expect(manifestPaths).not.toContain('runner/atlas/wb-inline-rename.mjs');
    expect(manifestPaths).toContain('runner/atlas/wb-review-annotator.mjs');
  });

  it('2. serves on-demand L4 X-Ray slices via GET /api/donegate/xray?nodeId=... with self-healing code frames', async () => {
    const srv = await startAtlasHttpServer(REPO_ROOT, { port: 0, idleExitSec: 0, requireAuth: false });
    try {
      const r1 = await fetch(`${srv.url}api/donegate/xray?nodeId=f01-product-blueprint`);
      expect(r1.status).toBe(200);
      const j1 = await r1.json();
      expect(j1.ok).toBe(true);
      expect(j1.nodeId).toBe('f01-product-blueprint');
      expect(j1.xray?.why || j1.xray?.sourceQuote).toBeTruthy();

      const r3 = await fetch(`${srv.url}api/donegate/xray?nodeId=f01-s1-k1`);
      expect(r3.status).toBe(200);
      const j3 = await r3.json();
      expect(j3.ok).toBe(true);
      expect(Array.isArray(j3.xray?.codeFrames || j3.xray?.anchors)).toBe(true);

      const r404 = await fetch(`${srv.url}api/donegate/xray?nodeId=non-existent-node`);
      expect(r404.status).toBe(404);
    } finally {
      srv.server.close();
    }
  });

  it('3. enforces C4 3-level product map rules, Semantic LOD, L3 Decision Diamonds, Murphy 4-state Reflexion edges, and Interactive Point-and-Annotate Review Mode in Chromium', async () => {
    const pw = loadPlaywrightOptional();
    const chromiumBin = ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome'].find((p) => existsSync(p));
    expect(Boolean(pw && chromiumBin)).toBe(true);

    const atlas = buildProjectAtlas(REPO_ROOT);
    const html = renderAtlasWorkbenchHtml(atlas);
    const browser = await pw.chromium.launch({ executablePath: chromiumBin, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    const pageErrors = [];
    const consoleErrors = [];
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      page.on('pageerror', (e) => pageErrors.push(e.message || String(e)));
      page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
      await page.setContent(html, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(500);

      // Switch to C4 Product Map ("项目")
      await page.click('[data-rail-tab="assets"]');
      await page.waitForTimeout(400);

      // (A) Verify zero fisheye-expand-subgraph, zero 树状图/代码透视图 buttons, and C4 level badge visible
      const c4CleanAudit = await page.evaluate(() => ({
        fisheyeBtns: document.querySelectorAll('[data-action="fisheye-expand-subgraph"]').length,
        treeBtns: document.querySelectorAll('[data-sb-layout="tree"]').length,
        codeXrayBtn: Boolean(document.getElementById('btn-sb-code-xray')),
        c4LevelBadge: document.getElementById('dg-c4-level-pill')?.textContent?.trim() || ''
      }));
      expect(c4CleanAudit.fisheyeBtns).toBe(0);
      expect(c4CleanAudit.treeBtns).toBe(0);
      expect(c4CleanAudit.codeXrayBtn).toBe(false);
      expect(c4CleanAudit.c4LevelBadge).toContain('L1');

      // (B) Verify governed product cards CANNOT be manually dragged out of deterministic Sugiyama coordinates
      const dragBlocked = await page.evaluate(() => {
        const first = getActiveNodesList()[0];
        const origX = first.x;
        const origY = first.y;
        const el = document.getElementById(`card-${first.id}`);
        const rect = el.getBoundingClientRect();
        el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: rect.left + 20, clientY: rect.top + 14 }));
        document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: rect.left + 220, clientY: rect.top + 160 }));
        document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: rect.left + 220, clientY: rect.top + 160 }));
        return { moved: first.x !== origX || first.y !== origY };
      });
      expect(dragBlocked.moved).toBe(false);

      // (C) Verify Semantic LOD switches data-lod="far|mid|near" and hides micro-list clutter at far zoom
      const lodAudit = await page.evaluate(() => {
        state.zoom = 0.52;
        applyViewportTransform();
        const farLod = document.getElementById('canvas-world')?.getAttribute('data-lod');
        const subPreviewEl = document.querySelector('.card-subflow-preview');
        const farPreviewDisplay = subPreviewEl ? getComputedStyle(subPreviewEl).display : 'missing';

        state.zoom = 1.0;
        applyViewportTransform();
        const nearLod = document.getElementById('canvas-world')?.getAttribute('data-lod');
        const nearPreviewDisplay = subPreviewEl ? getComputedStyle(subPreviewEl).display : 'missing';
        return { farLod, farPreviewDisplay, nearLod, nearPreviewDisplay };
      });
      expect(lodAudit.farLod).toBe('far');
      expect(lodAudit.farPreviewDisplay).toBe('none');
      expect(lodAudit.nearLod).toBe('near');
      expect(lodAudit.nearPreviewDisplay).not.toBe('none');

      // (D) Verify Murphy 4-state Reflexion edges & midpoint badges on L1 product wires
      const rfxWireAudit = await page.evaluate(() => {
        fitCanvas();
        renderWires(null);
        const rfxPaths = Array.from(document.querySelectorAll('#wires-svg path[data-rfx-state]')).map((p) => p.getAttribute('data-rfx-state'));
        const rfxBadges = Array.from(document.querySelectorAll('.dg-rfx-wire-badge')).map((b) => b.textContent.trim());
        return { pathCount: rfxPaths.length, states: [...new Set(rfxPaths)], badgeCount: rfxBadges.length, sampleBadge: rfxBadges[0] || '' };
      });
      expect(rfxWireAudit.pathCount).toBe(5);
      expect(rfxWireAudit.states).toContain('convergent');
      expect(rfxWireAudit.badgeCount).toBe(5);
      expect(rfxWireAudit.sampleBadge).toContain('已跑通');

      // (E) Drill down L1 -> L2 -> L3 and verify genuine L3 Decision Diamond (.is-guard-diamond + SVG polygon) & Store Capsule (.is-store-capsule)
      await page.evaluate(() => {
        enterSubgraphNode('f01-product-blueprint');
      });
      expect(await page.evaluate(() => document.getElementById('dg-c4-level-pill')?.textContent?.trim())).toContain('L2');
      await page.evaluate(() => {
        enterSubgraphNode('f01-s1-intent-blueprint');
      });
      await page.waitForTimeout(300);
      const l3ShapeAudit = await page.evaluate(() => ({
        levelText: document.getElementById('dg-c4-level-pill')?.textContent?.trim() || '',
        guardDiamonds: document.querySelectorAll('.node-card.is-guard-diamond .dg-guard-diamond-svg').length,
        storeCapsules: document.querySelectorAll('.node-card.is-store-capsule').length,
        stepCards: document.querySelectorAll('.node-card.is-step-card').length
      }));
      expect(l3ShapeAudit.levelText).toContain('L3');
      expect(l3ShapeAudit.guardDiamonds).toBeGreaterThanOrEqual(1);
      expect(l3ShapeAudit.storeCapsules).toBeGreaterThanOrEqual(1);
      expect(l3ShapeAudit.stepCards).toBeGreaterThanOrEqual(1);

      // (F) Verify Interactive Point-and-Annotate Review Mode ("🎯 点选批注") end-to-end
      await page.click('#btn-review-annotate');
      expect(await page.evaluate(() => document.body.classList.contains('is-dg-review-mode'))).toBe(true);
      await page.click('#btn-run-check');
      await page.waitForSelector('#dg-review-popover:not(.hidden)');
      await page.fill('#dg-review-note-input', '希望将此主操作按钮改为更醒目的绿色填充');
      await page.click('#btn-dg-review-save');
      const exportedMd = await page.evaluate(() => window.buildDgReviewMarkdownReport());
      expect(exportedMd).toContain('[DG-UI-FEEDBACK]');
      expect(exportedMd).toContain('btn-run-check');
      expect(exportedMd).toContain('希望将此主操作按钮改为更醒目的绿色填充');

      expect(pageErrors).toEqual([]);
      expect(consoleErrors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 45000);
});
