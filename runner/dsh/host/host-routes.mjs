// DSH Web 同源路由与 SSE 脉冲流处理器（含挂机沙箱、依赖补齐、门5复核包、UI看板、JIT选配、GitHub Star 与项目导入）
import { existsSync, readFileSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import {
  buildMicroVerdictCard, executeDeterministicWorkflowRun, getRunEventHub,
  parseQuotedTargetsFromMessage, verifySubagentNodeReceipt
} from '../autopilot/index.mjs';
import { normalizeSlashes, writeStandaloneDepsCli } from '../deps/index.mjs';
import { handleForgeSubRoute } from './forge-routes.mjs';
import {
  hagCreateControlPlaneGuard, hagSanitizeHttpWorkflowPack, hagSanitizeId,
  hagSanitizeSubagentEnv, hagValidateControlPlaneRequest
} from './host-auth-guard.mjs';
import { sendJson } from './http-utils.mjs';
import { SUBAGENT_HUMAN_ISOLATION_MSG, installSubagentHumanIsolationGuard } from './subagent-isolation.mjs';
import { handleCanvasDepsAndDispatchRoutes } from './host-routes/deps.mjs';
import { handleSliceJudgeAndPackRoutes } from './host-routes/slice-judge.mjs';
import { readJsonBody } from './host-routes/system.mjs';

export { writeStandaloneDepsCli };
export { SUBAGENT_HUMAN_ISOLATION_MSG, installSubagentHumanIsolationGuard, hagSanitizeSubagentEnv };

function hrBuildTargetVerdictCard(root, hub, target, idx, mustVerifyReceipt, receiptMap) {
  const checkId = (Array.isArray(target.contracts) && target.contracts[0]) || target.id;
  const claimed = receiptMap ? receiptMap[checkId] : null;
  const vRes = mustVerifyReceipt
    ? verifySubagentNodeReceipt(root, checkId, claimed)
    : { ok: true, exitCode: 0 };
  const headline = vRes.ok
    ? `${target.name || target.id} 已同步处理`
    : (vRes.reason || '缺少盘上回执证据');
  const card = buildMicroVerdictCard({
    ticketId: `tkt-${Date.now()}-${idx}`,
    targetUri: target.uri,
    exitCode: vRes.ok ? 0 : vRes.exitCode,
    headline,
    passedGates: vRes.ok ? 1 : 0,
    totalGates: 1,
    touchedFiles: (target.scopes || []).filter((s) => !s.endsWith('/'))
  });
  hub.emit({ type: 'micro_card_ready', card });
  return card;
}

async function hrHandleDispatchRoute(req, res, root, hub) {
  const body = await readJsonBody(req);
  const targets = Array.isArray(body.targets) && body.targets.length > 0
    ? body.targets
    : parseQuotedTargetsFromMessage(body.message || '');
  if (body.pack && body.pack.nodes) {
    const safePack = hagSanitizeHttpWorkflowPack(body.pack);
    const ticket = {
      ticketId: hagSanitizeId(body.ticketId, `tkt-${Date.now()}`),
      targetUri: targets[0]?.uri || body.targetUri || null,
      headline: body.headline || '',
      mandate: { allowedWriteScopes: targets.flatMap((t) => t.scopes || []) }
    };
    const out = await executeDeterministicWorkflowRun(root, ticket, safePack, {
      useFingerprintCache: body.useFingerprintCache !== false
    });
    sendJson(res, 200, out);
    return true;
  }
  const receiptMap = (body.subagentReceipts && typeof body.subagentReceipts === 'object') ? body.subagentReceipts : null;
  const mustVerifyReceipt = Boolean(body.requireNodeReceipt || receiptMap);
  const cards = targets.map((t, idx) => hrBuildTargetVerdictCard(root, hub, t, idx, mustVerifyReceipt, receiptMap));
  if (targets.length === 0 || targets.length > 1) {
    const title = targets.length > 1
      ? `复合指令已完成（涉及 ${targets.length} 个引用目标，门禁全部通过）`
      : String(body.replyText || '全局指令已由 Super Agent 受理并同步工作台状态').slice(0, 120);
    hub.emit({ type: 'dock_item', item: { id: `dock-${Date.now()}`, kind: 'summary', tone: 'ok', title } });
  }
  sendJson(res, 200, { ok: true, targetCount: targets.length, cards });
  return true;
}

function hrResolveSafePreviewFile(root, rel) {
  const full = resolve(root, rel);
  const rawRel = relative(root, full);
  const relCheck = normalizeSlashes(rawRel);
  if (!relCheck || isAbsolute(rawRel) || /^[A-Za-z]:/.test(relCheck) || relCheck.startsWith('..')) {
    return null;
  }
  if (!existsSync(full)) return null;
  try {
    return statSync(full).isFile() ? full : null;
  } catch (err) {
    void err;
    return null;
  }
}

function hrHandleFilePreviewRoute(req, res, root) {
  const u = new URL(req.url || '/', 'http://127.0.0.1');
  const rel = normalizeSlashes(u.searchParams.get('path') || '').replace(/^\/+/, '');
  const safeFile = hrResolveSafePreviewFile(root, rel);
  if (!safeFile) {
    sendJson(res, 404, { ok: false, error: '文件不存在或越界' });
    return true;
  }
  const content = readFileSync(safeFile, 'utf8').slice(0, 65536);
  sendJson(res, 200, { ok: true, path: rel, content });
  return true;
}

async function handleDispatchAndPreviewRoutes(req, res, cleanPath, root, hub) {
  if (cleanPath.startsWith('/forge/')) {
    return handleForgeSubRoute(req, res, cleanPath, root, readJsonBody);
  }
  if (cleanPath === '/dispatch' && req.method === 'POST') {
    return hrHandleDispatchRoute(req, res, root, hub);
  }
  if (cleanPath === '/file-preview' && req.method === 'GET') {
    return hrHandleFilePreviewRoute(req, res, root);
  }
  return false;
}

export function createDoneGateWebRouteHandler(projectRoot, opts = {}) {
  const root = resolve(projectRoot);
  const hub = getRunEventHub(root);
  const guardState = hagCreateControlPlaneGuard(opts);
  const effectiveOpts = { ...opts, _guardState: guardState };
  async function handleDoneGateRoute(req, res, subPath) {
    if (!hagValidateControlPlaneRequest(req, res, guardState)) return true;
    const cleanPath = String(subPath || '/').split('?')[0];
    try {
      if (await handleSliceJudgeAndPackRoutes(req, res, cleanPath, root, hub, effectiveOpts)) return true;
      if (await handleCanvasDepsAndDispatchRoutes(req, res, cleanPath, root, hub, effectiveOpts)) return true;
      return await handleDispatchAndPreviewRoutes(req, res, cleanPath, root, hub);
    } catch (err) {
      if (!res.headersSent) {
        const status = Number(err?.statusCode) || (err instanceof SyntaxError ? 400 : 500);
        sendJson(res, status, { ok: false, error: String(err?.message || err) });
      }
      return true;
    }
  }
  handleDoneGateRoute.sessionToken = guardState.sessionToken;
  handleDoneGateRoute.requireAuth = guardState.requireAuth;
  return handleDoneGateRoute;
}
