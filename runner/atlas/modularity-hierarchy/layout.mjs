// 叶子业务节点增强与拓扑分层坐标排布：Grill-Me 入口节点、代码胶囊统计与 DAG 最长路径排布
import { basename } from 'node:path';
import { DOMAIN_ARCHETYPES, transitivelyReduceDag } from './quotient-dag.mjs';

const HUMAN_CAPABILITY_TITLES = {
  'host-dom-root': '项目基础设置与测试开关',
  'host-dom-runner': '接收指令并启动各项检查',
  'host-dom-core-cmds': '记录每项功能的完成进度',
  'host-dom-core-slice': '只挑相关文件发给 AI',
  'host-dom-core-verdict': '真跑测试打分并留存记录',
  'host-dom-atlas-scanner': '自动盘点项目功能与改乱风险',
  'host-dom-atlas-shell': '实时状态同步与过夜挂机',
  'host-dom-atlas-canvas': '流程图拖拽、连线与展开收起',
  'host-dom-dsh-deps': '自动安装检查工具（免配环境）',
  'host-dom-dsh-host': '安排后台小助手分头改代码',
  'host-dom-skill-adapters': '调用开源工具查漏洞与坏味道',
  'host-dom-skill-gates': '拦截 AI 偷懒删功能与绕脑代码',
  'host-dom-skill-kit': '基础文件读写与公开发布打包',
  'host-dom-tools': '核对说明文档与实际功能一致'
};

export function createGrillMeCapabilityNode(savedGrill, downstreamIds = []) {
  const base = (savedGrill && typeof savedGrill === 'object') ? savedGrill : {};
  const scopes = Array.isArray(base.scopePaths) && base.scopePaths.length ? base.scopePaths : ['INTENT.md', 'contracts/'];
  const defaultMods = [{ name: '先把模糊想法问清楚并写成可自动检查的清单', role: '定标准', state: 'ok', path: 'INTENT.md' }];
  return {
    ...base,
    id: 'host-dom-grill-me',
    step: '00',
    archTier: 0,
    title: '先把想法聊透、列好验收清单',
    sublinePath: 'INTENT.md',
    tip: base.tip || '先把模糊想法或界面点选记录聊清楚，变成一条条可自动验收的清单',
    scopePaths: scopes,
    contractIds: Array.isArray(base.contractIds) ? base.contractIds : [],
    codeCapsule: { moduleCount: 1, sharedCount: 0, scopePaths: scopes },
    bypassed: false,
    collapsed: false,
    expanded: false,
    color: 'blue',
    colorKey: 'blue',
    x: 64,
    y: 120,
    w: 268,
    h: null,
    nextIds: downstreamIds,
    modules: Array.isArray(base.modules) && base.modules.length ? base.modules : defaultMods
  };
}

function collectNodeNormalizedPaths(nd) {
  const paths = new Set((nd.modules || []).map((m) => m.path).filter(Boolean));
  for (const sp of (nd.scopePaths || [])) {
    const clean = String(sp || '').replace(/\\/g, '/').replace(/^\.\//, '');
    if (clean && clean !== './') paths.add(clean);
  }
  return paths;
}

function countSharedModulesMap(unitNodes) {
  const counts = new Map();
  for (const nd of unitNodes) {
    for (const p of collectNodeNormalizedPaths(nd)) counts.set(p, (counts.get(p) || 0) + 1);
  }
  return counts;
}

export function inferNodeArchTier(nd) {
  if (typeof nd.archTier === 'number') return nd.archTier;
  if (nd.id === 'host-dom-grill-me' || nd.id === 'host-dom-root') return 0;
  if (nd.id === 'host-dom-runner') return 1;
  const hit = DOMAIN_ARCHETYPES.find((d) => d.match(nd.id));
  return hit ? hit.baseTier : 2;
}

function toLeafBusinessNode(nd, sharedMap) {
  const mods = Array.isArray(nd.modules) ? nd.modules : [];
  const scopes = Array.isArray(nd.scopePaths) ? nd.scopePaths : [];
  const sharedModCount = mods.filter((m) => (sharedMap.get(m.path) || 0) > 1).length;
  const scopeShared = scopes.filter((sp) => (sharedMap.get(String(sp || '').replace(/^\.\//, '')) || 0) > 1).length;
  const friendly = HUMAN_CAPABILITY_TITLES[nd.id] || nd.title || basename(nd.sublinePath || nd.id);
  return {
    ...nd,
    archTier: inferNodeArchTier(nd),
    nextIds: [...(nd.nextIds || [])],
    title: friendly,
    isBusinessLeaf: true,
    expanded: false,
    codeCapsule: {
      moduleCount: mods.length,
      sharedCount: Math.max(sharedModCount, scopeShared),
      scopePaths: scopes
    }
  };
}

export function enrichLeafBusinessCapabilityNodes(codeUnitNodes, savedState = {}, includeGrillMe = false) {
  const sharedMap = countSharedModulesMap(codeUnitNodes);
  const leaves = codeUnitNodes.map((nd) => toLeafBusinessNode(nd, sharedMap));
  if (!includeGrillMe && !savedState?.grillMeNode) return leaves;
  const entryTargets = leaves
    .filter((n) => n.archTier <= 2 || n.id.includes('slice') || n.id.includes('root'))
    .map((n) => n.id);
  const fallbackTargets = entryTargets.length > 0 ? entryTargets : (leaves[0] ? [leaves[0].id] : []);
  return [createGrillMeCapabilityNode(savedState?.grillMeNode, fallbackTargets), ...leaves];
}

function relaxDagDepthOnce(nodes, byId, depthMap) {
  for (const u of nodes) {
    const du = depthMap.get(u.id) || 0;
    for (const vid of (u.nextIds || [])) {
      if (byId.has(vid) && (depthMap.get(vid) || 0) < du + 1) depthMap.set(vid, du + 1);
    }
  }
}

function computeLongestDagDepths(nodes) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const depthMap = new Map(nodes.map((n) => [n.id, 0]));
  for (let pass = 0; pass < nodes.length; pass++) relaxDagDepthOnce(nodes, byId, depthMap);
  return depthMap;
}

function applySavedNodeLayout(nd, saved, stepCode, col, row, colCount, maxColCount) {
  const hasSavedColor = Boolean(saved.color && saved.color !== 'none');
  const rowPitch = 198;
  const yCenterOffset = Math.round(((maxColCount - colCount) * rowPitch) / 2);
  return {
    ...nd,
    step: stepCode,
    x: typeof saved.x === 'number' ? saved.x : 64 + col * 342,
    y: typeof saved.y === 'number' ? saved.y : 88 + yCenterOffset + row * rowPitch,
    w: typeof saved.w === 'number' ? saved.w : (nd.w || 272),
    h: typeof saved.h === 'number' ? saved.h : (nd.h ?? null),
    color: hasSavedColor ? saved.color : (nd.color || 'none'),
    colorKey: hasSavedColor ? saved.color : nd.colorKey,
    bypassed: saved.bypassed !== undefined ? Boolean(saved.bypassed) : Boolean(nd.bypassed),
    collapsed: saved.collapsed !== undefined ? Boolean(saved.collapsed) : Boolean(nd.collapsed),
    expanded: saved.expanded !== undefined ? Boolean(saved.expanded) : false
  };
}

function compareDagLayerNodes(a, b, depthMap, useArchOrder = false) {
  const dDiff = (depthMap.get(a.id) || 0) - (depthMap.get(b.id) || 0);
  if (dDiff !== 0) return dDiff;
  const tDiff = inferNodeArchTier(a) - inferNodeArchTier(b);
  if (tDiff !== 0) return tDiff;
  const archDiff = useArchOrder ? (a.archOrder ?? 999) - (b.archOrder ?? 999) : 0;
  if (archDiff !== 0) return archDiff;
  return String(a.id).localeCompare(String(b.id));
}

export function layoutDagLayerNodes(nodes, savedState = {}) {
  transitivelyReduceDag(nodes);
  const depthMap = computeLongestDagDepths(nodes);
  const colTotals = new Map();
  for (const nd of nodes) {
    const c = depthMap.get(nd.id) || 0;
    colTotals.set(c, (colTotals.get(c) || 0) + 1);
  }
  const maxColCount = Math.max(1, ...colTotals.values());
  const colRows = new Map();
  const layouts = savedState?.hostNodeLayouts || {};
  const useArchOrder = nodes.filter((nd) => nd.id !== 'host-dom-grill-me').every((nd) => (nd.archOrder ?? 999) < 999);
  const ordered = [...nodes].sort((a, b) => compareDagLayerNodes(a, b, depthMap, useArchOrder));
  let nonGrillSeq = 0;
  return ordered.map((nd) => {
    const stepCode = nd.id === 'host-dom-grill-me' ? '00' : String(++nonGrillSeq).padStart(2, '0');
    const col = depthMap.get(nd.id) || 0;
    const row = colRows.get(col) || 0;
    colRows.set(col, row + 1);
    return applySavedNodeLayout(nd, layouts[nd.id] || {}, stepCode, col, row, colTotals.get(col) || 1, maxColCount);
  });
}
