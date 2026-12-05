// DSH HTTP 系统、项目初始化/导入路由与请求体/依赖刷新共享辅助原语
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { buildDashboardPayload, exportDashboardHtml } from '../../../atlas/dashboard.mjs';
import {
  inspectAllKnownWorkflowPacks, readSharedRefreshStamp, reconcileSharedPoolOnRefresh
} from '../../deps/index.mjs';
import { starGitHubRepo } from '../github-star.mjs';
import { importExternalProject, initWorkspaceProject } from '../project-ops.mjs';
import { sendJson } from '../http-utils.mjs';

export function syncHubDepsRefreshStamp(root, hub) {
  const stamp = readSharedRefreshStamp(root);
  if (stamp.exists && stamp.seq > Number(hub.lastDepsRefreshSeq || 0)) {
    hub.lastDepsRefreshSeq = stamp.seq;
    const allDeps = inspectAllKnownWorkflowPacks(root);
    hub.emit({
      type: 'workflow_deps_updated',
      packId: stamp.workflowId || '_shared',
      refreshStamp: stamp,
      sharedPool: allDeps.sharedPool,
      reports: allDeps.reports
    });
  }
  return stamp;
}

export function readJsonBody(req, maxBytes = 2 * 1024 * 1024) {
  return new Promise((resolveBody, rejectBody) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        const err = new Error('请求体超出 2MB 限制');
        err.statusCode = 413;
        rejectBody(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const txt = Buffer.concat(chunks).toString('utf8').trim();
      if (!txt) {
        resolveBody({});
        return;
      }
      try {
        resolveBody(JSON.parse(txt));
      } catch (e) {
        const err = new Error(`请求体 JSON 格式无效：${e.message}`);
        err.statusCode = 400;
        rejectBody(err);
      }
    });
    req.on('error', rejectBody);
  });
}

export async function handleSystemAndProjectRoutes(req, res, cleanPath, root, hub, opts) {
  if (cleanPath === '/ping' && req.method === 'GET') {
    sendJson(res, 200, { ok: true, mode: 'dsh-web', root });
    return true;
  }
  if ((cleanPath === '/atlas/refresh' && req.method === 'POST') || (cleanPath === '/rescan' && (req.method === 'POST' || req.method === 'GET'))) {
    const refreshedAt = new Date().toISOString();
    const rec = reconcileSharedPoolOnRefresh(root, null, { trigger: 'atlas-refresh' });
    hub.lastDepsRefreshSeq = rec.refreshStamp.seq;
    const allDeps = inspectAllKnownWorkflowPacks(root);
    hub.emit({
      type: 'workflow_deps_updated',
      packId: '_shared',
      refreshStamp: rec.refreshStamp,
      sharedPool: allDeps.sharedPool,
      reports: allDeps.reports
    });
    mkdirSync(join(root, '.donegate'), { recursive: true });
    exportDashboardHtml(root, join(root, '.donegate', 'dashboard.html'));
    sendJson(res, 200, {
      ok: true, refreshedAt, depsRefreshStamp: rec.refreshStamp,
      sharedPool: allDeps.sharedPool, packDepReports: allDeps.reports,
      atlas: buildDashboardPayload(root)
    });
    return true;
  }
  if (cleanPath === '/github/star' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const out = await starGitHubRepo(root, body, opts);
    if (out.body.ok) {
      hub.emit({
        type: 'dock_item',
        item: { id: `star-${Date.now()}`, kind: 'summary', tone: 'ok', title: `${out.body.starred ? '⭐ 已 Star' : '☆ 已取消 Star'} ${out.body.repoSlug}` }
      });
    }
    sendJson(res, out.status, out.body);
    return true;
  }
  if (cleanPath === '/project/init' && req.method === 'POST') {
    const out = initWorkspaceProject(root);
    hub.emit({ type: 'project_initialized', root });
    sendJson(res, out.status, out.body);
    return true;
  }
  if (cleanPath === '/project/import' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const out = importExternalProject(root, body.targetDir);
    if (out.body.ok) {
      hub.emit({ type: 'project_imported', sandbox: out.body.sandbox });
      hub.emit({ type: 'dock_item', item: { id: `imp-${Date.now()}`, kind: 'summary', tone: 'ok', title: `📂 已导入外部项目「${out.body.sandbox.name}」（${out.body.sandbox.nodes.length} 个模块域）` } });
    }
    sendJson(res, out.status, out.body);
    return true;
  }
  return false;
}
