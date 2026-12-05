// DSH HTTP 画布渲染、工作台状态保存、共享依赖池巡检补齐与目录打开路由
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { exportDashboardHtml } from '../../../atlas/dashboard.mjs';
import { readSavedWorkbenchState } from '../../../shared/workbench-state.mjs';
import {
  buildDshFileResourceAddress, inspectAllKnownWorkflowPacks, inspectWorkflowDeps,
  openInWindowsOrHostExplorer, provisionWorkflowDeps, readWorkflowDepsStatus,
  reconcileSharedPoolOnRefresh, resolveSafeWorkspaceFolders
} from '../../deps/index.mjs';
import { hagInjectSessionTokenHtml } from '../host-auth-guard.mjs';
import { sendJson } from '../http-utils.mjs';
import { hrHandleObservationPreviewRoute } from './obs-preview.mjs';
import { readJsonBody, syncHubDepsRefreshStamp } from './system.mjs';

async function hrHandleDepsInspectRoute(req, res, root, hub) {
  const refreshStamp = syncHubDepsRefreshStamp(root, hub);
  if (req.method === 'GET') {
    const u = new URL(req.url || '/', 'http://127.0.0.1');
    const wfId = u.searchParams.get('workflow') || u.searchParams.get('packId') || null;
    const allDeps = inspectAllKnownWorkflowPacks(root);
    sendJson(res, 200, {
      ok: true, refreshStamp, sharedPool: allDeps.sharedPool,
      reports: allDeps.reports,
      report: readWorkflowDepsStatus(root, wfId)
    });
    return true;
  }
  const body = await readJsonBody(req);
  if (body.packs && typeof body.packs === 'object') {
    const allDeps = inspectAllKnownWorkflowPacks(root, body.packs);
    sendJson(res, 200, { ok: true, refreshStamp, sharedPool: allDeps.sharedPool, reports: allDeps.reports });
    return true;
  }
  const allDeps = inspectAllKnownWorkflowPacks(root);
  const report = body.pack ? inspectWorkflowDeps(root, body.pack) : readWorkflowDepsStatus(root, body.workflowId || body.packId || null);
  sendJson(res, 200, { ok: true, refreshStamp, sharedPool: allDeps.sharedPool, reports: allDeps.reports, report });
  return true;
}

async function hrHandleDepsRefreshRoute(req, res, root, hub) {
  const body = await readJsonBody(req);
  const wfId = body.workflowId || body.packId || (body.pack && body.pack.id) || null;
  const rec = reconcileSharedPoolOnRefresh(root, wfId, { trigger: 'http-refresh' });
  hub.lastDepsRefreshSeq = rec.refreshStamp.seq;
  const extraPacks = (body.packs && typeof body.packs === 'object') ? body.packs : {};
  const allDeps = inspectAllKnownWorkflowPacks(root, extraPacks);
  let report = null;
  if (body.pack) report = inspectWorkflowDeps(root, body.pack);
  else if (wfId && allDeps.reports[wfId]) report = allDeps.reports[wfId];
  else report = readWorkflowDepsStatus(root, wfId);

  hub.emit({
    type: 'workflow_deps_updated', packId: report.packId, refreshStamp: rec.refreshStamp,
    sharedPool: allDeps.sharedPool, reports: allDeps.reports, report
  });
  sendJson(res, 200, {
    ok: true, refreshStamp: rec.refreshStamp, sharedPool: allDeps.sharedPool,
    reports: allDeps.reports, report
  });
  return true;
}

async function hrHandleDepsProvisionRoute(req, res, root, hub, opts) {
  const body = await readJsonBody(req);
  const rawPack = body.pack || {};
  const onlyNodeId = body.onlyNodeId ? String(body.onlyNodeId).trim() : '';
  const filteredNodes = Array.isArray(rawPack.nodes) ? rawPack.nodes.filter((n) => n && n.id === onlyNodeId) : [];
  const targetPack = onlyNodeId ? { ...rawPack, nodes: filteredNodes, deps: [] } : rawPack;
  const result = provisionWorkflowDeps(root, targetPack, {
    runNpm: body.runNpm === true,
    isolatedOnly: body.isolatedOnly === true,
    markInstalledIds: Array.isArray(body.markInstalledIds) ? body.markInstalledIds : undefined
  });
  const wantSpawn = result.missingCount > 0 && body.spawnSubagent === true;
  let subRes = null;
  if (wantSpawn && typeof opts.dispatchSubagent === 'function') {
    subRes = await opts.dispatchSubagent({
      sessionId: body.sessionId || null,
      label: `补齐工作流依赖: ${result.packName}`,
      prompt: result.agentPrompt
    });
  }
  const payload = wantSpawn
    ? { ...result, subagentDispatched: Boolean(subRes?.dispatched), subagentName: subRes?.name || null, fallbackAutoSubmit: !subRes?.dispatched }
    : result;
  const poolPath = result.sharedDepsDir || result.depsDir;
  const title = result.ready
    ? `工作流「${result.packName}」全部 ${result.total} 项依赖已在共享池 ${poolPath} 就位，可随时运行`
    : `已建立共享依赖池 ${poolPath} 并派发后台补齐工单（待装 ${result.missingCount} 项）`;
  hub.emit({ type: 'workflow_deps_updated', packId: result.packId, report: payload });
  hub.emit({ type: 'dock_item', item: { id: `wfdep-${Date.now()}`, kind: result.ready ? 'summary' : 'receipt', tone: result.ready ? 'ok' : 'warn', title } });
  sendJson(res, 200, payload);
  return true;
}

async function hrHandleOpenFolderRoute(req, res, root) {
  const body = await readJsonBody(req);
  const resolved = resolveSafeWorkspaceFolders(root, body.paths);
  let openedCount = 0;
  if (body.openOs !== false) {
    for (const r of resolved) {
      if (r.exists && r.absPath && openInWindowsOrHostExplorer(r.absPath)) openedCount++;
    }
  }
  const dshResources = body.sessionId
    ? resolved.filter((r) => r.exists && r.requested).map((r) => buildDshFileResourceAddress(body.sessionId, root, r.requested))
    : [];
  sendJson(res, 200, { ok: true, openedCount, resolved, dshResources });
  return true;
}

export async function handleCanvasDepsAndDispatchRoutes(req, res, cleanPath, root, hub, opts) {
  if (cleanPath === '/observation-preview' && req.method === 'GET') {
    return hrHandleObservationPreviewRoute(req, res, root, hub);
  }
  if (cleanPath === '/canvas' && req.method === 'GET') {
    const htmlPath = join(root, '.donegate', 'dashboard-dsh.html');
    mkdirSync(join(root, '.donegate'), { recursive: true });
    exportDashboardHtml(root, htmlPath);
    const rawHtml = readFileSync(htmlPath, 'utf8');
    const finalHtml = opts && opts._guardState?.requireAuth
      ? hagInjectSessionTokenHtml(rawHtml, opts._guardState.sessionToken)
      : rawHtml;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(finalHtml);
    return true;
  }
  if (cleanPath === '/state' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const next = { ...readSavedWorkbenchState(root), ...body, updatedAt: new Date().toISOString() };
    mkdirSync(join(root, '.donegate'), { recursive: true });
    writeFileSync(join(root, '.donegate', 'workbench-state.json'), JSON.stringify(next, null, 2) + '\n', 'utf8');
    hub.emit({ type: 'state_saved', updatedAt: next.updatedAt });
    sendJson(res, 200, { ok: true, updatedAt: next.updatedAt });
    return true;
  }
  if ((cleanPath === '/workflow-deps/inspect' || cleanPath === '/deps/status') && (req.method === 'POST' || req.method === 'GET')) {
    return hrHandleDepsInspectRoute(req, res, root, hub);
  }
  if ((cleanPath === '/workflow-deps/refresh' || cleanPath === '/deps/refresh') && req.method === 'POST') {
    return hrHandleDepsRefreshRoute(req, res, root, hub);
  }
  if ((cleanPath === '/workflow-deps/provision' || cleanPath === '/deps/provision') && req.method === 'POST') {
    return hrHandleDepsProvisionRoute(req, res, root, hub, opts);
  }
  if (cleanPath === '/open-folder' && req.method === 'POST') {
    return hrHandleOpenFolderRoute(req, res, root);
  }
  return false;
}
