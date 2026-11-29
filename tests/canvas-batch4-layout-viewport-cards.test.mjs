import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { buildProjectAtlas, renderAtlasWorkbenchHtml } from '../runner/atlas/index.mjs';
import { ANCHOR_HEAL_STATUS, collectAdrSupersedeIndex, resolveSelfHealingAnchor } from '../runner/shared/xray-anchor-resolver.mjs';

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

describe('Canvas-Batch 5: L4 5-in-1 Anti-Amnesia X-Ray Drawer & 4-Stage Self-Healing Anchors', () => {
  it('heals drifted line numbers via symbol/context fallback and detects Supersede ADR chains without false alarms', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'dg-xray-heal-'));
    try {
      mkdirSync(join(tmp, 'src'), { recursive: true });
      mkdirSync(join(tmp, 'decisions'), { recursive: true });
      writeFileSync(
        join(tmp, 'src/payment.mjs'),
        ['// header line 1', '// header line 2', '// inserted comment 3', 'export function settleInvoice(order) {', '  return { ok: true, id: order.id };', '}'].join('\n')
      );
      writeFileSync(
        join(tmp, 'decisions/2026-11-01-01-旧计费方案.md'),
        '# 2026-11-01-01 · 旧计费方案\n\n- **取代关系**：不取代任何历史记录。\n\n涉及 settleInvoice。\n'
      );
      writeFileSync(
        join(tmp, 'decisions/2026-11-28-02-新计费方案.md'),
        '# 2026-11-28-02 · 新计费方案\n\n- **取代关系**：正式取代 2026-11-01-01 旧计费方案。\n\n升级 settleInvoice。\n'
      );

      const exactHit = resolveSelfHealingAnchor(tmp, 'src/payment.mjs:settleInvoice#L4');
      expect(exactHit.status).toBe(ANCHOR_HEAL_STATUS.EXACT);
      expect(exactHit.line).toBe(4);

      const driftedHit = resolveSelfHealingAnchor(tmp, 'src/payment.mjs:settleInvoice#L1');
      expect(driftedHit.status).toBe(ANCHOR_HEAL_STATUS.HEALED_SYMBOL);
      expect(driftedHit.line).toBe(4);
      expect(driftedHit.snippet.some((s) => s.isTarget && s.text.includes('settleInvoice'))).toBe(true);

      const brokenHit = resolveSelfHealingAnchor(tmp, 'src/payment.mjs:nonExistentSymbol#L2');
      expect(brokenHit.status).toBe(ANCHOR_HEAL_STATUS.BROKEN_ANCHOR);

      const adrs = collectAdrSupersedeIndex(tmp);
      const oldAdr = adrs.find((a) => a.id === '2026-11-01-01');
      const newAdr = adrs.find((a) => a.id === '2026-11-28-02');
      expect(oldAdr?.supersededBy).toBe('2026-11-28-02');
      expect(newAdr?.supersededBy).toBeNull();
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('opens L4 5-in-1 X-Ray Drawer on L3 product card click, displays code slice & ioExample, and emits DG-TARGET quote', async () => {
    const pw = loadPlaywrightOptional();
    const chromiumBin = ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome'].find((p) => existsSync(p));
    if (!pw || !chromiumBin || !existsSync(join(REPO_ROOT, 'functions/f01-product-blueprint.json'))) return;

    const atlas = buildProjectAtlas(REPO_ROOT);
    const html = renderAtlasWorkbenchHtml(atlas);
    const browser = await pw.chromium.launch({ executablePath: chromiumBin, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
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

      // Drill L1 -> L2 -> L3 inside f01-product-blueprint and open L4 X-Ray Drawer on L3 guard node
      await page.evaluate(() => {
        enterSubgraphNode('f01-product-blueprint');
        enterSubgraphNode('f01-s1-intent-blueprint');
        window.openDgXrayDrawer('f01-s1-k1');
      });

      const xrayAudit = await page.evaluate(() => {
        const dr = document.getElementById('dg-xray-drawer');
        return {
          open: Boolean(dr && !dr.classList.contains('hidden')),
          text: dr ? dr.textContent : '',
          hasLineHit: Boolean(dr && dr.querySelector('.dg-xr-line-hit'))
        };
      });
      expect(xrayAudit.open).toBe(true);
      expect(xrayAudit.text).toContain('WHY 业务意图与决策链');
      expect(xrayAudit.text).toContain('CONTRACT 契约边界与真实载荷');
      expect(xrayAudit.text).toContain('PROGRESS 五阶机械进度与开源工作流装备');
      expect(xrayAudit.text).toContain('discoverExistingRepoStarterContracts');
      expect(xrayAudit.text).toContain('预约时段的门店小程序');
      expect(xrayAudit.hasLineHit).toBe(true);

      await page.click('#btn-xray-quote-lead');
      const quoteTxt = await page.evaluate(() => dshRuntime.quotes[dshRuntime.quotes.length - 1]?.text || '');
      expect(quoteTxt).toContain('[DG-TARGET');
      expect(quoteTxt).toContain('f01-s1-k1');
      expect(pageErrors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 30000);
});
