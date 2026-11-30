// Stage 48 回归测试：DSH 0.2.3-alpha.3 (Cordis 4.2.0-alpha.2) 与 0.2.2-rc.5 (Cordis 4.1.0) 双兼容验真
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { toSafeFileUrl } from '../runner/dsh/deps/win-paths.mjs';
import { DSH_BUNDLE_NAME, DSH_BUNDLE_VERSION } from '../runner/dsh/host/bundle-templates.mjs';
import { buildDshBundleDirectory, installDshWebBundle } from '../runner/dsh/host/install-dsh-web.mjs';

const REPO_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const LOCAL_DSH_CLI_PKG = '/usr/local/donegate-env/cli/package.json';

/** 精确镜像 @deepseek-ai/cordis 4.1.0 / 4.2.0-alpha.2 src/fiber.ts resolveConfig 语义 */
function simulateCordisResolveConfig(runtime, config) {
  if (!runtime.Config) return config;
  const result = runtime.Config['~standard'].validate(config);
  if ('then' in result) throw new TypeError('Async config validation is not supported');
  if (result.issues) throw new TypeError('invalid config');
  return result.value;
}

/** 精确镜像 @deepseek-ai/cordis src/fiber.ts Fiber.prototype.name 继承语义 */
function simulateCordisFiberName(pluginExports, parentFiberName = 'include') {
  const own = pluginExports.name === 'apply' ? undefined : pluginExports.name;
  return own || parentFiberName;
}

describe('Stage 48: DSH 0.2.3-alpha.3 / Cordis 4.x fiberPhase=active 兼容性回归测试', () => {
  it('复现历史缺陷根因并验证 1.0.1 Host 入口严格满足 Cordis 4.x StandardSchemaV1 与显式 Fiber 命名契约', async () => {
    const legacyBrokenRuntime = {
      name: undefined,
      Config: {
        type: 'object',
        properties: { projectRoot: { type: 'string' }, requireAuth: { type: 'boolean', default: true } }
      }
    };
    expect(simulateCordisFiberName(legacyBrokenRuntime, 'include')).toBe('include');
    expect(() => simulateCordisResolveConfig(legacyBrokenRuntime, { projectRoot: REPO_ROOT, requireAuth: true }))
      .toThrow("Cannot read properties of undefined (reading 'validate')");

    const tmp = mkdtempSync(join(tmpdir(), 'dg-s48-bundle-'));
    try {
      const { bundleDir, version } = buildDshBundleDirectory(REPO_ROOT, join(tmp, 'dsh-donegate'));
      expect(version).toBe(DSH_BUNDLE_VERSION);
      expect(DSH_BUNDLE_VERSION).toBe('1.0.1');

      const pkg = JSON.parse(readFileSync(join(bundleDir, 'package.json'), 'utf8'));
      expect(pkg.name).toBe(DSH_BUNDLE_NAME);
      expect(pkg.version).toBe('1.0.1');
      expect(pkg.dsh.client.inject).toContain('@deepseek-ai/dsh-client-ui-session');
      expect(pkg.dsh.client.inject).not.toContain('@deepseek-ai/dsh-client-ui-sessions');

      const hostMod = await import(toSafeFileUrl(join(bundleDir, 'lib', 'index.js')));
      expect(hostMod.name).toBe('dsh-donegate');
      expect(hostMod.inject).toEqual(['webServer']);
      expect(hostMod.Config).toBeUndefined();
      expect(simulateCordisFiberName(hostMod, 'include')).toBe('dsh-donegate');

      const rawCfg = { projectRoot: REPO_ROOT, requireAuth: true };
      expect(simulateCordisResolveConfig(hostMod, rawCfg)).toEqual(rawCfg);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('installDshWebBundle 写入 Profile manifest 时同步记录最新 DSH_BUNDLE_VERSION 而非历史残留 0.4.0', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'dg-s48-prof-'));
    try {
      const fakeDshHome = join(tmp, 'dsh-home');
      const fakeProfile = join(fakeDshHome, 'profiles', 'web');
      const fakeProj = join(tmp, 'proj');
      mkdirSync(fakeProfile, { recursive: true });
      mkdirSync(fakeProj, { recursive: true });
      writeFileSync(join(fakeProfile, 'package.json'), JSON.stringify({
        name: 'dsh-profile-web',
        private: true,
        dsh: { profile: { bundles: ['@deepseek-ai/dsh-web-app'] } }
      }, null, 2));

      const res = installDshWebBundle({ projectRoot: fakeProj, dshHome: fakeDshHome, profileDir: fakeProfile });
      expect(res.version).toBe(DSH_BUNDLE_VERSION);
      const updated = JSON.parse(readFileSync(join(fakeProfile, 'package.json'), 'utf8'));
      expect(updated.dependencies[DSH_BUNDLE_NAME]).toBe(DSH_BUNDLE_VERSION);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('在真实 @deepseek-ai/cordis + cordis:include + readPluginInventory 宿主树下 include:dsh-donegate 达到 fiberPhase=active', async () => {
    if (!existsSync(LOCAL_DSH_CLI_PKG)) return;
    const req = createRequire(LOCAL_DSH_CLI_PKG);
    const cordis = await import(pathToFileURL(req.resolve('@deepseek-ai/cordis')).href);
    const loaderMod = await import(pathToFileURL(req.resolve('@deepseek-ai/cordis-plugin-loader')).href);
    const includeMod = await import(pathToFileURL(req.resolve('@deepseek-ai/cordis-plugin-include')).href);
    const groupMod = await import(pathToFileURL(req.resolve('@deepseek-ai/cordis-plugin-group')).href);
    const invMod = await import(pathToFileURL(req.resolve('@deepseek-ai/dsh-host-plugin-inventory')).href);
    const yaml = await import(pathToFileURL(req.resolve('js-yaml')).href);

    const tmp = mkdtempSync(join(tmpdir(), 'dg-s48-cordis-'));
    const ctx = new cordis.Context();
    try {
      const { bundleDir } = buildDshBundleDirectory(REPO_ROOT, join(tmp, 'bundle'));
      ctx.plugin(loaderMod.default, { baseUrl: `${pathToFileURL(tmp).href}/` });
      await new Promise((r) => { setTimeout(r, 20); });
      ctx.loader.builtins.include = includeMod.default;
      ctx.loader.builtins.group = groupMod.default;

      class MockWebServer extends cordis.Service {
        constructor(c) { super(c, 'webServer', true); }
        register() { return () => {}; }
      }
      ctx.plugin(MockWebServer);
      await new Promise((r) => { setTimeout(r, 20); });

      const baseYml = join(tmp, 'cordis.yml');
      writeFileSync(baseYml, '[]\n', 'utf8');
      const idxPath = join(bundleDir, 'lib', 'index.js');
      const rawPatch = readFileSync(join(bundleDir, 'cordis.patch.yml'), 'utf8')
        .replace(`'${DSH_BUNDLE_NAME}'`, JSON.stringify(idxPath));
      const patches = yaml.load(rawPatch, { schema: includeMod.entryListSchema });

      await ctx.loader.create({
        id: 'include',
        name: 'cordis:include',
        config: { path: pathToFileURL(baseYml).href, patches }
      });
      await ctx.loader.await();
      await new Promise((r) => { setTimeout(r, 60); });

      const snap = await invMod.readPluginInventory(ctx);
      const dgEntry = snap.entries.find((e) => e.entryId === 'include:dsh-donegate');
      expect(dgEntry).toBeDefined();
      expect(dgEntry.enabled).toBe(true);
      expect(dgEntry.fiberPhase).toBe('active');
      expect(dgEntry.diagnostic).toBeUndefined();
    } finally {
      await ctx.fiber.dispose();
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
