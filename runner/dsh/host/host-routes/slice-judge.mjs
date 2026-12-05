// DSH HTTP 核心切片、门5盲审、SSE 脉冲流、工作流打包保存与子路由转发器
import { mkdirSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { buildDashboardPayload } from '../../../atlas/dashboard.mjs';
import { cmdCheckNode, cmdSlice, cmdVerifyApply, cmdVerifyPack } from '../../../core/index.mjs';
import { readSavedWorkbenchState } from '../../../shared/workbench-state.mjs';
import {
  buildJitBootstrapSummary, loadAutopilotCheckpoint, loadCampaignCheckpoint
} from '../../autopilot/index.mjs';
import { inspectAllKnownWorkflowPacks, normalizeSlashes } from '../../deps/index.mjs';
import { handleAutopilotSubRoute } from '../autopilot-routes.mjs';
import { handleGovernanceSubRoute } from '../governance-routes.mjs';
import { hagIsSafeId } from '../host-auth-guard.mjs';
import { sendJson } from '../http-utils.mjs';
import { handleWorkflowJitSubRoute } from '../workflow-jit-routes.mjs';
import { handleSystemAndProjectRoutes, readJsonBody, syncHubDepsRefreshStamp } from './system.mjs';

async function hrHandleCoreSliceRoutes(req, res, cleanPath, root) {
  if (cleanPath === '/router' && req.method === 'GET') {
    const r = cmdSlice(root, { routerOnly: true, json: true });
    sendJson(res, r.exitCode === 0 ? 200 : 400, {
      ok: r.exitCode === 0, exitCode: r.exitCode, router: r.router || null, stderr: r.stderr || ''
    });
    return true;
  }
  if (cleanPath === '/slice' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const r = cmdSlice(root, {
      id: body.nodeId || body.id,
      focus: body.focus,
      routerOnly: Boolean(body.routerOnly),
      freezeStub: Boolean(body.freezeStub),
      contextWindow: body.contextWindow,
      utilization: body.utilization,
      maxTokens: body.maxTokens,
      json: true
    });
    sendJson(res, r.exitCode === 0 ? 200 : 400, {
      ok: r.exitCode === 0, exitCode: r.exitCode, capsule: r.capsule || null, router: r.router || null, stderr: r.stderr || ''
    });
    return true;
  }
  return false;
}

async function hrHandleCheckNodeRoute(req, res, cleanPath, root) {
  if (cleanPath !== '/check-node' || req.method !== 'POST') return false;
  const body = await readJsonBody(req);
  const r = cmdCheckNode(root, {
    id: body.nodeId || body.id,
    criterion: body.criterion,
    allowDirty: body.allowDirty !== false,
    allowStubChange: Boolean(body.allowStubChange),
    receipt: true
  });
  sendJson(res, 200, { ok: r.exitCode === 0, exitCode: r.exitCode, receipt: r.receipt || null, stderr: r.stderr || '' });
  return true;
}

function hrHandleEventAndBootstrapRoutes(req, res, cleanPath, root, hub) {
  if (cleanPath === '/events' && req.method === 'GET') {
    const depsRefreshStamp = syncHubDepsRefreshStamp(root, hub);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive'
    });
    res.write(`data: ${JSON.stringify({
      type: 'connected', ts: Date.now(), dockItems: hub.dockItems, depsRefreshStamp,
      cards: [...hub.activeCards.values()], nodeTelemetry: Object.fromEntries(hub.nodeTelemetry),
      autopilot: loadAutopilotCheckpoint(root), campaign: loadCampaignCheckpoint(root)
    })}\n\n`);
    const cleanup = () => { hub.listeners.delete(onEvt); };
    const onEvt = (evt) => {
      try {
        if (res.writableEnded || res.destroyed) {
          cleanup();
          return;
        }
        res.write(`data: ${JSON.stringify(evt)}\n\n`);
      } catch (err) {
        void err;
        cleanup();
      }
    };
    hub.listeners.add(onEvt);
    if (typeof res.on === 'function') {
      res.on('close', cleanup);
      res.on('error', cleanup);
    } else if (typeof req.on === 'function') {
      req.on('close', cleanup);
    }
    return true;
  }
  if (cleanPath === '/bootstrap' && req.method === 'GET') {
    const depsRefreshStamp = syncHubDepsRefreshStamp(root, hub);
    const allDeps = inspectAllKnownWorkflowPacks(root);
    sendJson(res, 200, {
      ok: true, platform: process.platform, depsRefreshStamp,
      sharedPool: allDeps.sharedPool, packDepReports: allDeps.reports,
      atlas: buildDashboardPayload(root), state: readSavedWorkbenchState(root),
      jit: buildJitBootstrapSummary(root), autopilot: loadAutopilotCheckpoint(root),
      campaign: loadCampaignCheckpoint(root), nodeTelemetry: Object.fromEntries(hub.nodeTelemetry),
      dockItems: hub.dockItems, cards: [...hub.activeCards.values()]
    });
    return true;
  }
  return false;
}

function hrResolveSafeVerifyOut(root, rawOut) {
  if (rawOut === undefined || rawOut === null || String(rawOut).trim() === '') {
    return { ok: true, safeOut: undefined };
  }
  const verifyBase = resolve(root, '.donegate', 'verify');
  const candOut = resolve(root, String(rawOut).trim());
  const rawRel = relative(verifyBase, candOut);
  const relOut = normalizeSlashes(rawRel);
  if (!relOut || isAbsolute(rawRel) || relOut.startsWith('..') || /^[A-Za-z]:/.test(relOut)) {
    return { ok: false, safeOut: undefined };
  }
  return { ok: true, safeOut: candOut };
}

async function hrHandleJudgePackRoute(req, res, root, hub) {
  const body = await readJsonBody(req);
  const cid = String(body.contractId || '').trim();
  if (!hagIsSafeId(cid)) {
    sendJson(res, 400, { ok: false, error: '非法的 contractId 参数' });
    return true;
  }
  const outCheck = hrResolveSafeVerifyOut(root, body.out);
  if (!outCheck.ok) {
    sendJson(res, 400, { ok: false, error: '安全限制：judge/pack 输出目录仅允许位于 .donegate/verify/ 子目录内' });
    return true;
  }
  const resPack = cmdVerifyPack(root, { id: cid, base: body.base, head: body.head, out: outCheck.safeOut });
  const relPackDir = resPack.packDir ? normalizeSlashes(relative(root, resPack.packDir)) : null;
  const judgePrompt = relPackDir ? `/donegate-judge 请对复核包 ${relPackDir} 执行 V1–V5 独立盲审并给出 pass/fail/unknown 裁决` : '';
  const packOk = resPack.exitCode === 0;
  const packTitle = packOk
    ? `⚖️ 契约「${cid}」门 5 复核包已生成：${relPackDir}`
    : `⚖️ 契约「${cid}」盲审打包未就绪（exit ${resPack.exitCode}）：${String(resPack.stderr || '').split('\n')[0]}`;
  hub.emit({
    type: 'dock_item',
    item: { id: `judge-${Date.now()}`, kind: packOk ? 'summary' : 'question', tone: packOk ? 'ok' : 'warn', title: packTitle }
  });
  sendJson(res, 200, {
    ok: packOk, exitCode: resPack.exitCode, contractId: cid,
    packDir: resPack.packDir || null, relPackDir, packageHash: resPack.packageHash || null,
    judgePrompt, stdout: resPack.stdout || '', stderr: resPack.stderr || ''
  });
  return true;
}

async function hrHandleJudgeApplyRoute(req, res, root, hub) {
  const body = await readJsonBody(req);
  let vPath = body.verdictPath || null;
  if (!vPath && body.verdict && typeof body.verdict === 'object') {
    const vDir = join(root, '.donegate', 'verify');
    mkdirSync(vDir, { recursive: true });
    vPath = join(vDir, `verdict-${Date.now()}.json`);
    writeFileSync(vPath, JSON.stringify(body.verdict, null, 2) + '\n', 'utf8');
  }
  const resApply = cmdVerifyApply(root, { packDir: body.packDir, verdict: vPath });
  const applyOk = resApply.exitCode === 0;
  hub.emit({
    type: 'dock_item',
    item: {
      id: `japply-${Date.now()}`,
      kind: applyOk ? 'summary' : 'blocked',
      tone: applyOk ? 'ok' : 'bad',
      title: applyOk ? '⚖️ 门 5 盲审裁决已验真并写入哈希链' : `⚖️ 门 5 盲审裁决未通过（exit ${resApply.exitCode}）`
    }
  });
  sendJson(res, 200, { ok: applyOk, exitCode: resApply.exitCode, stdout: resApply.stdout || '', stderr: resApply.stderr || '' });
  return true;
}

async function hrHandleJudgeRoutes(req, res, cleanPath, root, hub) {
  if (cleanPath === '/judge/pack' && req.method === 'POST') {
    return hrHandleJudgePackRoute(req, res, root, hub);
  }
  if (cleanPath === '/judge/apply' && req.method === 'POST') {
    return hrHandleJudgeApplyRoute(req, res, root, hub);
  }
  return false;
}

async function hrHandleWorkflowPackSaveRoute(req, res, cleanPath, root, hub) {
  if (cleanPath !== '/workflow-pack/save' || req.method !== 'POST') return false;
  const body = await readJsonBody(req);
  const pack = body.pack;
  if (!pack || !pack.id || !Array.isArray(pack.nodes)) {
    sendJson(res, 400, { ok: false, error: '无效的 .workflow.json：缺少 id 或 nodes 数组' });
    return true;
  }
  const safeId = String(pack.id).replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 64) || 'custom-workflow';
  const normalized = {
    schemaVersion: pack.schemaVersion || '1.0', id: safeId, name: pack.name || safeId,
    group: pack.group || '项目声明式工作流', tip: pack.tip || '工作台导入/保存的声明式工作流',
    deps: Array.isArray(pack.deps) ? pack.deps : [], nodes: pack.nodes,
    links: Array.isArray(pack.links) ? pack.links : [], groups: Array.isArray(pack.groups) ? pack.groups : []
  };
  const st = readSavedWorkbenchState(root);
  st.customPacks = { ...st.customPacks, [safeId]: normalized };
  st.updatedAt = new Date().toISOString();
  mkdirSync(join(root, '.donegate'), { recursive: true });
  writeFileSync(join(root, '.donegate', 'workbench-state.json'), JSON.stringify(st, null, 2) + '\n', 'utf8');
  let wfRelPath = null;
  if (body.writeToWorkflowsDir !== false) {
    mkdirSync(join(root, 'workflows'), { recursive: true });
    wfRelPath = `workflows/${safeId}.workflow.json`;
    writeFileSync(join(root, wfRelPath), JSON.stringify(normalized, null, 2) + '\n', 'utf8');
  }
  hub.emit({ type: 'workflow_pack_saved', packId: safeId, pack: normalized, filePath: wfRelPath });
  sendJson(res, 200, { ok: true, packId: safeId, pack: normalized, filePath: wfRelPath });
  return true;
}

export async function handleSliceJudgeAndPackRoutes(req, res, cleanPath, root, hub, opts) {
  if (cleanPath.startsWith('/jit/')) {
    return handleWorkflowJitSubRoute(req, res, cleanPath, root, hub, readJsonBody);
  }
  if (cleanPath.startsWith('/autopilot/')) {
    return handleAutopilotSubRoute(req, res, cleanPath, root, readJsonBody);
  }
  if (cleanPath.startsWith('/governance/')) {
    return handleGovernanceSubRoute(req, res, cleanPath, root, hub, readJsonBody);
  }
  if (await handleSystemAndProjectRoutes(req, res, cleanPath, root, hub, opts)) return true;
  if (await hrHandleCoreSliceRoutes(req, res, cleanPath, root)) return true;
  if (await hrHandleCheckNodeRoute(req, res, cleanPath, root)) return true;
  if (hrHandleEventAndBootstrapRoutes(req, res, cleanPath, root, hub)) return true;
  if (await hrHandleJudgeRoutes(req, res, cleanPath, root, hub)) return true;
  return hrHandleWorkflowPackSaveRoute(req, res, cleanPath, root, hub);
}
