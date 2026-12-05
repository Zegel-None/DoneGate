// L0 跨平台 Chromium/Edge 可执行文件与 Playwright 依赖池解析原语（零第三方依赖，支持 Windows/macOS/Linux）
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { delimiter, join, resolve } from 'node:path';

const CHROMIUM_BIN_NAMES = Object.freeze([
  'chromium',
  'chromium-browser',
  'google-chrome',
  'google-chrome-stable',
  'chrome',
  'msedge'
]);

const PW_REL_CANDIDATES = Object.freeze([
  'workflows/.deps/04-ui-interaction-and-a11y/npm/node_modules/playwright/index.mjs',
  'workflows/.deps/04-ui-interaction-and-a11y/npm/node_modules/playwright/index.js',
  'workflows/.deps/04-ui-interaction-and-a11y/npm/node_modules/@playwright/test/index.mjs',
  'workflows/.deps/04-ui-interaction-and-a11y/npm/node_modules/@playwright/test/index.js',
  'workflows/.deps/pack-web/npm/node_modules/playwright/index.mjs',
  'workflows/.deps/pack-web/npm/node_modules/playwright/index.js',
  'workflows/.deps/pack-web/npm/node_modules/@playwright/test/index.mjs',
  'workflows/.deps/pack-web/npm/node_modules/@playwright/test/index.js',
  'workflows/.deps/_shared/npm/node_modules/playwright/index.mjs',
  'workflows/.deps/_shared/npm/node_modules/playwright/index.js',
  'workflows/.deps/04/node_modules/@playwright/test/index.mjs',
  'workflows/.deps/04/node_modules/playwright/index.mjs',
  'workflows/.deps/pack-web/node_modules/@playwright/test/index.mjs',
  'workflows/.deps/pack-web/node_modules/playwright/index.mjs',
  'workflows/.deps/_shared/node_modules/playwright/index.mjs',
  'workflows/.deps/04/node_modules/@playwright/test/index.js',
  'workflows/.deps/04/node_modules/playwright/index.js',
  'workflows/.deps/pack-web/node_modules/@playwright/test/index.js',
  'node_modules/@playwright/test/index.mjs',
  'node_modules/playwright/index.mjs',
  'node_modules/@playwright/test/index.js',
  'node_modules/playwright/index.js'
]);

const PW_GLOBAL_CANDIDATES = Object.freeze([
  '/usr/local/donegate-env/cli/node_modules/playwright/index.mjs',
  '/usr/local/donegate-env/cli/node_modules/playwright/index.js'
]);

function collectPlatformBrowserPaths(platform, env) {
  if (platform === 'win32') {
    const roots = [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(Boolean);
    const out = [];
    for (const root of roots) {
      out.push(
        join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'),
        join(root, 'Chromium', 'Application', 'chrome.exe'),
        join(root, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe')
      );
    }
    return out;
  }
  if (platform === 'darwin') {
    return [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'
    ];
  }
  return [
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/microsoft-edge',
    '/snap/bin/chromium'
  ];
}

function findChromiumInPathDirs(pathEnv, suffix) {
  for (const dir of String(pathEnv || '').split(delimiter)) {
    if (!dir) continue;
    for (const name of CHROMIUM_BIN_NAMES) {
      const candidate = join(dir, `${name}${suffix}`);
      if (existsSync(candidate)) return candidate;
    }
  }
  return null;
}

/**
 * 跨平台探测本机 Chromium / Chrome / Edge 可执行文件路径。
 * @param {string} [explicitPath]
 * @param {{ platform?: string, env?: Record<string, string | undefined> }} [opts]
 * @returns {string | null}
 */
export function findLocalChromiumBinary(explicitPath = '', opts = {}) {
  const env = opts.env || process.env;
  const platform = opts.platform || process.platform;
  const configured = String(explicitPath || env.CHROME_PATH || '').trim();
  if (configured) return existsSync(configured) ? configured : null;

  const suffix = platform === 'win32' ? '.exe' : '';
  const pathHit = findChromiumInPathDirs(env.PATH, suffix);
  if (pathHit) return pathHit;

  for (const candidate of collectPlatformBrowserPaths(platform, env)) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

/**
 * 从当前环境或 DoneGate 共享/工作流依赖池解析 Playwright 模块入口路径。
 * @param {string} [repoRoot]
 * @returns {{ available: boolean, entryPath: string | null, relPath: string | null }}
 */
export function resolvePlaywrightModule(repoRoot = process.cwd()) {
  const req = createRequire(import.meta.url);
  try {
    const resolved = req.resolve('playwright');
    if (resolved && existsSync(resolved)) return { available: true, entryPath: resolved, relPath: 'playwright' };
  } catch (err) {
    void err;
  }

  const root = resolve(repoRoot || process.cwd());
  for (const rel of PW_REL_CANDIDATES) {
    const abs = join(root, rel);
    if (existsSync(abs)) return { available: true, entryPath: abs, relPath: rel };
  }
  for (const abs of PW_GLOBAL_CANDIDATES) {
    if (existsSync(abs)) return { available: true, entryPath: abs, relPath: abs };
  }
  return { available: false, entryPath: null, relPath: null };
}

/**
 * 同步尝试加载可用的 Playwright 模块（找不到时返回 null）。
 * @param {string} [repoRoot]
 * @returns {any | null}
 */
export function loadPlaywrightOptional(repoRoot = process.cwd()) {
  const probe = resolvePlaywrightModule(repoRoot);
  if (!probe.available || !probe.entryPath) return null;
  const req = createRequire(import.meta.url);
  try {
    return req(probe.entryPath);
  } catch (err) {
    void err;
    const cjsFallback = probe.entryPath.replace(/\.mjs$/, '.js');
    if (cjsFallback !== probe.entryPath && existsSync(cjsFallback)) {
      try {
        return req(cjsFallback);
      } catch (err2) {
        void err2;
      }
    }
    return null;
  }
}
