// 开源适配工坊 (Forge) 同源 HTTP 子路由：扫描本地/内置插件、调用脚手架生成自包含插件与实跑 verify-plugin.mjs 验真
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverLocalBrickPlugins } from '../../shared/brick-plugin-spec.mjs';
const PLUGIN_ARCHETYPES = ['scanner', 'generator', 'ui-extract', 'runtime-service', 'knowledge-skill', 'aggregator'];
import { sendJson } from './http-utils.mjs';

const DONEGATE_INSTALL_ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const SAFE_TOOL_ID_RE = /^[a-z0-9][a-z0-9-]{1,48}$/;

function frReadJsonSafe(filePath) {
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch (err) {
    void err;
    return null;
  }
}

function frNormalizePluginCard(cap, meta) {
  const inputs = Array.isArray(cap.inputs) ? cap.inputs : [];
  const outputs = Array.isArray(cap.outputs) ? cap.outputs : [];
  const observables = Array.isArray(cap.observables) ? cap.observables : [];
  return {
    id: String(cap.id || meta.id || '').trim(),
    scope: meta.scope,
    title: String(cap.title || cap.name || cap.id || meta.id).trim(),
    summary: String(cap.summary || cap.description || '').trim(),
    archetype: String(cap.archetype || 'scanner').trim(),
    repoSlug: String(cap.repoSlug || cap.upstreamRepo || '').trim(),
    stage: String(cap.stage || 'verify').trim(),
    inputs: inputs.map((p) => ({ name: String(p.name || p.id || ''), label: String(p.label || p.name || '') })),
    outputs: outputs.map((p) => ({ name: String(p.name || p.id || ''), label: String(p.label || p.name || '') })),
    observables: observables.map((o) => ({
      name: String(o.name || ''),
      label: String(o.label || o.name || ''),
      assert: o.assert || null
    })),
    pluginDir: meta.pluginDir || '',
    hasVerifyScript: Boolean(meta.hasVerifyScript)
  };
}

export function listForgePlugins(projectRoot) {
  const root = resolve(projectRoot);
  const localPlugins = discoverLocalBrickPlugins(root);
  const seen = new Set();
  const items = [];

  for (const p of localPlugins) {
    const pid = String(p.tool || p.id || '').trim();
    if (!pid) continue;
    const pDir = p.pluginDir || p.dir || join(root, 'workflows', 'bricks', pid);
    const cap = p.capDoc || p.capabilities || frReadJsonSafe(p.capPath || join(pDir, 'capabilities.json')) || {};
    const verifyPath = join(pDir, 'verify-plugin.mjs');
    const card = frNormalizePluginCard(cap, {
      id: pid,
      scope: 'local',
      pluginDir: p.relDir || `workflows/bricks/${pid}`,
      hasVerifyScript: existsSync(verifyPath)
    });
    seen.add(card.id);
    items.push(card);
  }

  const bricksDir = existsSync(join(root, 'bricks')) ? join(root, 'bricks') : join(DONEGATE_INSTALL_ROOT, 'bricks');
  if (existsSync(bricksDir)) {
    for (const ent of readdirSync(bricksDir, { withFileTypes: true })) {
      if (!ent.isDirectory() || ent.name.startsWith('.') || seen.has(ent.name)) continue;
      const cap = frReadJsonSafe(join(bricksDir, ent.name, 'capabilities.json'));
      if (!cap) continue;
      items.push(frNormalizePluginCard(cap, {
        id: ent.name,
        scope: 'builtin',
        pluginDir: `bricks/${ent.name}`,
        hasVerifyScript: false
      }));
    }
  }

  return {
    ok: true,
    archetypes: [...PLUGIN_ARCHETYPES],
    localCount: items.filter((x) => x.scope === 'local').length,
    builtinCount: items.filter((x) => x.scope === 'builtin').length,
    plugins: items
  };
}

export function scaffoldForgePlugin(projectRoot, body = {}) {
  const root = resolve(projectRoot);
  const toolId = String(body.toolId || '').trim().toLowerCase();
  if (!SAFE_TOOL_ID_RE.test(toolId)) {
    return { status: 400, body: { ok: false, error: '工具 ID 需为 2-49 位小写字母、数字或短横线（如 semgrep-lite）' } };
  }
  const archetype = PLUGIN_ARCHETYPES.includes(body.archetype) ? body.archetype : 'scanner';
  const genPath = join(DONEGATE_INSTALL_ROOT, 'skill', 'new-adapter.mjs');
  if (!existsSync(genPath)) {
    return { status: 500, body: { ok: false, error: '未找到 skill/new-adapter.mjs 脚手架生成器' } };
  }
  const r = spawnSync(
    process.execPath,
    [genPath, toolId, '--archetype', archetype, '--local-plugin', '--root', root],
    { cwd: root, encoding: 'utf8', timeout: 20000, windowsHide: true }
  );
  if (r.status !== 0) {
    return { status: 400, body: { ok: false, error: (r.stderr || r.stdout || '脚手架生成失败').trim() } };
  }

  const capPath = join(root, 'workflows', 'bricks', toolId, 'capabilities.json');
  const cap = frReadJsonSafe(capPath);
  if (cap) {
    if (body.title && String(body.title).trim()) cap.title = String(body.title).trim();
    if (body.repoSlug && String(body.repoSlug).trim()) cap.repoSlug = String(body.repoSlug).trim();
    if (body.summary && String(body.summary).trim()) cap.summary = String(body.summary).trim();
    writeFileSync(capPath, JSON.stringify(cap, null, 2) + '\n', 'utf8');
  }
  return {
    status: 200,
    body: {
      ok: true,
      toolId,
      archetype,
      pluginDir: `workflows/bricks/${toolId}`,
      stdout: (r.stdout || '').trim(),
      inventory: listForgePlugins(root)
    }
  };
}

export function verifyForgePlugin(projectRoot, body = {}) {
  const root = resolve(projectRoot);
  const toolId = String(body.toolId || '').trim().toLowerCase();
  if (!SAFE_TOOL_ID_RE.test(toolId)) {
    return { status: 400, body: { ok: false, error: '无效的插件 ID' } };
  }
  const plugins = discoverLocalBrickPlugins(root);
  const hit = plugins.find((p) => (p.tool || p.id) === toolId);
  if (!hit) {
    return { status: 404, body: { ok: false, error: `未找到本地插件 ${toolId}` } };
  }
  const hitId = String(hit.tool || hit.id || toolId);
  const verifyScript = join(hit.pluginDir || hit.dir || join(root, 'workflows', 'bricks', hitId), 'verify-plugin.mjs');
  if (!existsSync(verifyScript)) {
    return { status: 404, body: { ok: false, error: `插件 ${toolId} 缺少 verify-plugin.mjs 验真脚本` } };
  }
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [verifyScript], {
    cwd: root,
    encoding: 'utf8',
    timeout: 30000,
    windowsHide: true
  });
  return {
    status: 200,
    body: {
      ok: r.status === 0,
      toolId,
      exitCode: typeof r.status === 'number' ? r.status : 1,
      durationMs: Date.now() - t0,
      stdout: (r.stdout || '').trim().slice(0, 4000),
      stderr: (r.stderr || '').trim().slice(0, 2000)
    }
  };
}

export async function handleForgeSubRoute(req, res, cleanPath, root, readJsonBody) {
  if (cleanPath === '/forge/plugins' && req.method === 'GET') {
    sendJson(res, 200, listForgePlugins(root));
    return true;
  }
  if (cleanPath === '/forge/scaffold' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const out = scaffoldForgePlugin(root, body);
    sendJson(res, out.status, out.body);
    return true;
  }
  if (cleanPath === '/forge/verify' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const out = verifyForgePlugin(root, body);
    sendJson(res, out.status, out.body);
    return true;
  }
  return false;
}
