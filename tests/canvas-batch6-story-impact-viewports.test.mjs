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

describe('Canvas-Batch 6: CodeTour Story Player, Impact Delta Overlay & Dual-Viewport E2E Gate', () => {
  it('boots cleanly on opaque about:blank setContent with zero localStorage SecurityError', async () => {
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
      await page.click('[data-rail-tab="assets"]');
      const nodeCount = await page.evaluate(() => getActiveNodesList().length);
      expect(nodeCount).toBe(6);
      expect(pageErrors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 25000);

  it('drives 30s Story Tour walkthrough, propagates downstream Impact Delta waves, and passes 1280x800 + 390x844 overflow checks', async () => {
    const pw = loadPlaywrightOptional();
    const chromiumBin = ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome'].find((p) => existsSync(p));
    if (!pw || !chromiumBin || !existsSync(join(REPO_ROOT, 'functions/f01-product-blueprint.json'))) return;

    const atlas = buildProjectAtlas(REPO_ROOT);
    const html = renderAtlasWorkbenchHtml(atlas);
    const browser = await pw.chromium.launch({ executablePath: chromiumBin, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    const pageErrors = [];
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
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

      // 1) Start Story Tour Player -> Step 1 spotlights f01 & opens L4 X-Ray Drawer -> Next -> Step 2 spotlights f02 -> Drill into L2 subflow!
      await page.click('#btn-story-tour');
      const step1 = await page.evaluate(() => ({
        playerVisible: !document.getElementById('dg-story-player').classList.contains('hidden'),
        playerText: document.getElementById('dg-story-player').textContent,
        spotlightId: document.querySelector('.node-card.dg-story-spotlight')?.getAttribute('data-card-id'),
        xrayOpen: !document.getElementById('dg-xray-drawer').classList.contains('hidden')
      }));
      expect(step1.playerVisible).toBe(true);
      expect(step1.playerText).toContain('走读 1 / 6');
      expect(step1.spotlightId).toBe('f01-product-blueprint');
      expect(step1.xrayOpen).toBe(true);

      await page.click('#btn-story-next');
      const step2Id = await page.evaluate(() => document.querySelector('.node-card.dg-story-spotlight')?.getAttribute('data-card-id'));
      expect(step2Id).toBe('f02-brick-forge-and-adapters');

      await page.click('#btn-story-drill');
      const drilledTour = await page.evaluate(() => ({
        depth: state.sbSubgraphStack.length,
        playerText: document.getElementById('dg-story-player').textContent
      }));
      expect(drilledTour.depth).toBe(1);
      expect(drilledTour.playerText).toContain('走读 1 /');

      await page.click('#btn-story-close');
      await page.evaluate(() => popSubgraphToDepth(0));

      // 2) Select f03-autopilot-and-cockpit and toggle Impact Delta Overlay -> f01 & f02 dimmed, f03 seed, f04..f06 downstream waves!
      await page.evaluate(() => {
        state.selectedNodeIds = new Set(['f03-autopilot-and-cockpit']);
        renderAll();
      });
      await page.click('#btn-impact-overlay');
      const impactAudit = await page.evaluate(() => ({
        bannerVisible: !document.getElementById('dg-impact-banner').classList.contains('hidden'),
        bannerText: document.getElementById('dg-impact-banner').textContent,
        f01Dimmed: document.getElementById('card-f01-product-blueprint')?.classList.contains('dg-impact-dim'),
        f03Seed: document.getElementById('card-f03-autopilot-and-cockpit')?.classList.contains('dg-impact-seed'),
        f06Wave: document.getElementById('card-f06-sealed-release-delivery')?.classList.contains('dg-impact-wave')
      }));
      expect(impactAudit.bannerVisible).toBe(true);
      expect(impactAudit.bannerText).toContain('下游受波及节点 3 处');
      expect(impactAudit.f01Dimmed).toBe(true);
      expect(impactAudit.f03Seed).toBe(true);
      expect(impactAudit.f06Wave).toBe(true);

      // 3) Dual-viewport horizontal overflow check (1280x800 desktop & 390x844 mobile) with L4 X-Ray Drawer open!
      for (const vp of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
        await page.setViewportSize(vp);
        await page.evaluate(() => window.openDgXrayDrawer('f03-autopilot-and-cockpit'));
        const metrics = await page.evaluate(() => ({
          docScrollW: document.documentElement.scrollWidth,
          innerW: window.innerWidth,
          drawerRight: document.getElementById('dg-xray-drawer')?.getBoundingClientRect().right || 0
        }));
        expect(metrics.docScrollW).toBeLessThanOrEqual(metrics.innerW);
        expect(metrics.drawerRight).toBeLessThanOrEqual(metrics.innerW);
      }

      expect(pageErrors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 35000);
});
