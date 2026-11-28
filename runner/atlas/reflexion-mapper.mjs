// Murphy 四态软件反射对账引擎、三级产品流优先工作台装配与 Infra Tray 底座分流器（<= 350 行）
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MAX_PRODUCT_FLOW_DEPTH, isInfraContract } from '../shared/product-flow-schema.mjs';
import { buildProductXrayIndex } from '../shared/xray-anchor-resolver.mjs';

export const MAX_VISUAL_DEPTH = MAX_PRODUCT_FLOW_DEPTH;
export const REFLEXION_STATES = Object.freeze({
  CONVERGENT: 'convergent',
  PLANNED: 'planned',
  ABSENT_WIRE: 'absent_wire',
  DIVERGENT_STALE: 'divergent_stale'
});

const RFX_SEVERITY = { divergent_stale: 3, absent_wire: 2, planned: 1, convergent: 0 };
const STAGE_PALETTE = ['teal', 'indigo', 'blue', 'emerald', 'amber', 'violet'];
const ROLE_LABELS = { guard: '门禁', store: '状态仓', step: '动作' };
const DEFAULT_PROG = { pct: 0, label: '0%', rung: 'PLANNED', worstStatus: 'PLANNED', steps: [], subflows: [] };

function rfxPickWorstState(a, b) {
  return (RFX_SEVERITY[b] ?? 0) > (RFX_SEVERITY[a] ?? 0) ? b : a;
}

function rfxNormScope(raw) {
  return String(raw || '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
}

function rfxModMatchesScopes(modPath, scopes) {
  for (const s of scopes) {
    const ns = rfxNormScope(s);
    if (!ns) continue;
    if (ns.endsWith('/') ? modPath.startsWith(ns) : (modPath === ns || modPath.startsWith(`${ns}/`))) return true;
  }
  return false;
}

function rfxVerifyAnchorSymbol(projectRoot, rawAnchor, exportsByPath) {
  const text = String(rawAnchor || '').trim();
  if (!text) return true;
  const [rawFile, symbol] = text.split(':');
  const relFile = rfxNormScope(rawFile);
  const absFile = resolve(projectRoot, relFile);
  if (!existsSync(absFile)) return false;
  if (!symbol) return true;
  const exps = exportsByPath.get(relFile) || [];
  if (exps.includes(symbol)) return true;
  try {
    return readFileSync(absFile, 'utf8').includes(symbol);
  } catch {
    return false;
  }
}

function rfxClassifyStepState(projectRoot, step, stepProg, hasRedContract, exportsByPath) {
  if (hasRedContract || stepProg.worstStatus === 'BLOCKED' || stepProg.worstStatus === 'STALE') {
    return REFLEXION_STATES.DIVERGENT_STALE;
  }
  if (stepProg.rung === 'PLANNED') return REFLEXION_STATES.PLANNED;
  const anchors = Array.isArray(step?.anchors) ? step.anchors : [];
  if (anchors.some((a) => !rfxVerifyAnchorSymbol(projectRoot, a, exportsByPath))) {
    return REFLEXION_STATES.ABSENT_WIRE;
  }
  if (stepProg.rung === 'DECLARED' || stepProg.worstStatus === 'BROKEN_WIRE') {
    return REFLEXION_STATES.ABSENT_WIRE;
  }
  return REFLEXION_STATES.CONVERGENT;
}

function rfxBuildInfraTray(rawContracts, modules, mech) {
  const items = [];
  for (const rc of rawContracts) {
    if (!isInfraContract(rc)) continue;
    const scopes = Array.isArray(rc.scope) ? rc.scope : [];
    const matchedMods = modules.filter((m) => rfxModMatchesScopes(m.path, scopes));
    const cProg = mech?.contracts?.[rc.id] || DEFAULT_PROG;
    items.push({
      id: rc.id,
      title: rc.title || rc.id,
      why: rc.why || '',
      pct: cProg.pct,
      rung: cProg.rung,
      worstStatus: cProg.worstStatus,
      moduleCount: matchedMods.length,
      scopePaths: scopes
    });
  }
  return {
    count: items.length,
    totalPct: mech?.infra?.pct ?? null,
    worstStatus: mech?.infra?.worstStatus || 'SEALED',
    items
  };
}

function rfxCollectRedContractIds(edges, modById) {
  const redIds = new Set();
  for (const e of edges) {
    if (e.health !== 'red' || e.kind === 'script-ref') continue;
    const sm = modById.get(e.from);
    if (sm?.contractId) redIds.add(sm.contractId);
  }
  return redIds;
}

function rfxEvaluateSubflowSteps(rootAbs, sf, sfProg, hasRed, exportsByPath, nodeStates, summaryCounts) {
  const stMap = new Map((sfProg.steps || []).map((k) => [k.id, k]));
  let sfRfx = hasRed ? REFLEXION_STATES.DIVERGENT_STALE : REFLEXION_STATES.CONVERGENT;
  for (const step of (sf.steps || [])) {
    const kProg = stMap.get(step.id) || DEFAULT_PROG;
    const kState = rfxClassifyStepState(rootAbs, step, kProg, hasRed, exportsByPath);
    nodeStates[step.id] = kState;
    summaryCounts[kState] = (summaryCounts[kState] || 0) + 1;
    sfRfx = rfxPickWorstState(sfRfx, kState);
  }
  nodeStates[sf.id] = sfRfx;
  return sfRfx;
}

function rfxEvaluateSingleFunction(rootAbs, fn, stProg, redContractIds, exportsByPath, nodeStates, summaryCounts) {
  const hasRed = (fn.contracts || []).some((cid) => redContractIds.has(cid));
  const sfProgMap = new Map((stProg.subflows || []).map((sf) => [sf.id, sf]));
  let stageRfx = hasRed ? REFLEXION_STATES.DIVERGENT_STALE : REFLEXION_STATES.CONVERGENT;
  const subflows = Array.isArray(fn.subflows) ? fn.subflows : [];
  if (subflows.length === 0 && stProg.pct === 0) stageRfx = rfxPickWorstState(stageRfx, REFLEXION_STATES.PLANNED);
  for (const sf of subflows) {
    const sfProg = sfProgMap.get(sf.id) || DEFAULT_PROG;
    const sfRfx = rfxEvaluateSubflowSteps(rootAbs, sf, sfProg, hasRed, exportsByPath, nodeStates, summaryCounts);
    stageRfx = rfxPickWorstState(stageRfx, sfRfx);
  }
  nodeStates[fn.id] = stageRfx;
}

export function evaluateProductReflexion(projectRoot, baseAtlas) {
  const rootAbs = resolve(projectRoot);
  const rawContracts = (baseAtlas.rawContracts || []).filter((c) => !c.retired && c.track !== 'explore');
  const modules = baseAtlas.modules || [];
  const mech = baseAtlas.mechanicalProgress || null;
  const exportsByPath = new Map(modules.map((m) => [m.path, Array.isArray(m.exports) ? m.exports : []]));
  const modById = new Map(modules.map((m) => [m.id, m]));
  const redContractIds = rfxCollectRedContractIds(baseAtlas.edges || [], modById);
  const stageById = new Map((mech?.stages || []).map((s) => [s.id, s]));
  const nodeStates = {};
  const summaryCounts = { convergent: 0, planned: 0, absent_wire: 0, divergent_stale: 0 };

  for (const fn of (baseAtlas.functions || [])) {
    const stProg = stageById.get(fn.id) || DEFAULT_PROG;
    rfxEvaluateSingleFunction(rootAbs, fn, stProg, redContractIds, exportsByPath, nodeStates, summaryCounts);
  }

  const xrayByNodeId = buildProductXrayIndex(rootAbs, baseAtlas.functions || [], rawContracts, baseAtlas.branches || []);
  return {
    maxVisualDepth: MAX_VISUAL_DEPTH,
    redContractIds: [...redContractIds].sort(),
    nodeStates,
    summaryCounts,
    infraTray: rfxBuildInfraTray(rawContracts, modules, mech),
    xrayByNodeId
  };
}

function rfxResolveModState(kProg) {
  if (kProg.worstStatus === 'BLOCKED') return 'err';
  if (kProg.pct === 0) return 'plan';
  return kProg.pct === 100 ? 'ok' : 'warn';
}

function rfxMapStepModules(step, kProg, stageMods, fallbackScope) {
  const anchors = Array.isArray(step.anchors) ? step.anchors : [];
  const anchorFiles = anchors.map((a) => rfxNormScope(String(a).split(':')[0])).filter(Boolean);
  const matched = anchorFiles.length > 0
    ? stageMods.filter((m) => rfxModMatchesScopes(m.path, anchorFiles))
    : stageMods.slice(0, 3);
  const state = rfxResolveModState(kProg);
  const role = ROLE_LABELS[step.kind] || '动作';
  if (matched.length > 0) {
    return matched.map((m) => ({ name: m.humanTitle || m.path, role, state, path: m.path, vibeLabel: m.vibeLabel || kProg.rung }));
  }
  return [{ name: step.title || step.id, role, state, path: anchorFiles[0] || fallbackScope || 'functions/' }];
}

function rfxApplySavedBox(saved, defX, defY, defW) {
  return {
    bypassed: Boolean(saved.bypassed),
    collapsed: Boolean(saved.collapsed),
    expanded: Boolean(saved.expanded),
    x: typeof saved.x === 'number' ? saved.x : defX,
    y: typeof saved.y === 'number' ? saved.y : defY,
    w: typeof saved.w === 'number' ? saved.w : defW,
    h: typeof saved.h === 'number' ? saved.h : null
  };
}

function rfxFormatProgLabel(prog) {
  return prog.pct === null ? '待拆解' : `进度 ${prog.label} · ${prog.rung}`;
}

function rfxPrimaryAnchorPath(anchors, scopePaths) {
  if (Array.isArray(anchors) && anchors.length > 0) return rfxNormScope(String(anchors[0]).split(':')[0]);
  return scopePaths[0] || '';
}

function rfxBuildSingleL3Card(stNode, kIdx, sf, progById, stepIds, ctx) {
  const { fn, scopePaths, stageMods, rfxStates, xrayByNodeId, colorKey, savedLayouts } = ctx;
  const kProg = progById.get(stNode.id) || DEFAULT_PROG;
  const mods = rfxMapStepModules(stNode, kProg, stageMods, scopePaths[0]);
  const contracts = fn.contracts || [];
  const shape = stNode.kind || 'step';
  return {
    id: stNode.id,
    step: String(kIdx + 1).padStart(2, '0'),
    semanticLevel: 3,
    semanticShape: shape,
    title: stNode.title || stNode.id,
    sublinePath: rfxPrimaryAnchorPath(stNode.anchors, scopePaths),
    anchors: stNode.anchors || [],
    workflowSlot: sf.workflowSlot || null,
    ioExample: sf.ioExample || null,
    tip: `L3 ${shape} · 机械进度 ${kProg.label} (${kProg.rung})`,
    isSubgraph: false,
    colorKey,
    contractIds: contracts,
    primaryContractId: contracts[0] || null,
    scopePaths,
    mechanicalPct: kProg.pct,
    mechanicalRung: kProg.rung,
    worstStatus: kProg.worstStatus,
    reflexionState: rfxStates[stNode.id] || REFLEXION_STATES.CONVERGENT,
    xray: (xrayByNodeId && xrayByNodeId[stNode.id]) || null,
    customProgressLabel: rfxFormatProgLabel(kProg),
    codeCapsule: { moduleCount: Math.max(1, mods.length), sharedCount: 0, scopePaths },
    ...rfxApplySavedBox(savedLayouts[stNode.id] || {}, 64 + kIdx * 312, 112, 262),
    nextIds: (stNode.next || []).filter((tid) => stepIds.has(tid) && tid !== stNode.id),
    modules: mods
  };
}

function rfxBuildSingleL2Card(sf, sIdx, subflows, sfProgById, fn, ctx) {
  const { scopePaths, stageMods, rfxStates, xrayByNodeId, colorKey, savedLayouts } = ctx;
  const sfProg = sfProgById.get(sf.id) || DEFAULT_PROG;
  const steps = Array.isArray(sf.steps) ? sf.steps : [];
  const stepIds = new Set(steps.map((s) => s.id));
  const progById = new Map((sfProg.steps || []).map((k) => [k.id, k]));
  const l3Nodes = steps.map((stNode, kIdx) => rfxBuildSingleL3Card(stNode, kIdx, sf, progById, stepIds, { fn, ...ctx }));
  const hasSteps = l3Nodes.length > 0;
  const sfModPaths = new Set(l3Nodes.flatMap((n) => (n.modules || []).map((m) => m.path)).filter(Boolean));
  const contracts = fn.contracts || [];
  const wfNote = sf.workflowSlot ? ` · 装备 ${sf.workflowSlot}` : '';
  return {
    id: sf.id,
    step: String(sIdx + 1).padStart(2, '0'),
    semanticLevel: 2,
    title: sf.title || sf.id,
    sublinePath: scopePaths[0] || '',
    workflowSlot: sf.workflowSlot || null,
    ioExample: sf.ioExample || null,
    tip: `L2 特性子流 · 机械进度 ${sfProg.label}${wfNote}`,
    isSubgraph: hasSteps,
    colorKey,
    contractIds: contracts,
    primaryContractId: contracts[0] || null,
    scopePaths,
    mechanicalPct: sfProg.pct,
    mechanicalRung: sfProg.rung,
    worstStatus: sfProg.worstStatus,
    reflexionState: rfxStates[sf.id] || REFLEXION_STATES.CONVERGENT,
    xray: (xrayByNodeId && xrayByNodeId[sf.id]) || null,
    customProgressLabel: rfxFormatProgLabel(sfProg),
    codeCapsule: { moduleCount: Math.max(1, sfModPaths.size || l3Nodes.length), sharedCount: 0, scopePaths },
    subgraph: hasSteps ? { nodes: l3Nodes, groups: [], _entryMap: [], _exitMap: [] } : null,
    ...rfxApplySavedBox(savedLayouts[sf.id] || {}, 64 + sIdx * 320, 104, 268),
    nextIds: sIdx + 1 < subflows.length ? [subflows[sIdx + 1].id] : [],
    modules: hasSteps ? [] : rfxMapStepModules({ id: sf.id, title: sf.title, kind: 'step', anchors: [] }, sfProg, stageMods, scopePaths[0])
  };
}

function rfxBuildSingleL1StageCard(fn, idx, fnIdSet, baseCtx) {
  const { rawById, mechById, rfxStates, xrayByNodeId, savedLayouts, modules } = baseCtx;
  const stProg = mechById.get(fn.id) || DEFAULT_PROG;
  const contracts = fn.contracts || [];
  const scopePaths = [...new Set(contracts.flatMap((cid) => rawById.get(cid)?.scope || []).map(rfxNormScope).filter(Boolean))];
  const stageMods = modules.filter((m) => rfxModMatchesScopes(m.path, scopePaths));
  const colorKey = STAGE_PALETTE[idx % STAGE_PALETTE.length];
  const subflows = Array.isArray(fn.subflows) ? fn.subflows : [];
  const sfProgById = new Map((stProg.subflows || []).map((s) => [s.id, s]));
  const ctx = { scopePaths, stageMods, rfxStates, xrayByNodeId, colorKey, savedLayouts };
  const l2Nodes = subflows.map((sf, sIdx) => rfxBuildSingleL2Card(sf, sIdx, subflows, sfProgById, fn, ctx));
  const hasL2 = l2Nodes.length > 0;
  return {
    id: fn.id,
    archOrder: idx + 1,
    step: String(idx + 1).padStart(2, '0'),
    semanticLevel: 1,
    title: fn.title || fn.id,
    sourceQuote: fn.source || '',
    tip: `${fn.source || fn.title} · 机械进度 ${stProg.label}`,
    isSubgraph: hasL2,
    colorKey,
    scopePaths,
    contractIds: contracts,
    primaryContractId: contracts[0] || null,
    mechanicalPct: stProg.pct,
    mechanicalRung: stProg.rung,
    worstStatus: stProg.worstStatus,
    reflexionState: rfxStates[fn.id] || REFLEXION_STATES.CONVERGENT,
    xray: (xrayByNodeId && xrayByNodeId[fn.id]) || null,
    customProgressLabel: rfxFormatProgLabel(stProg),
    codeCapsule: { moduleCount: Math.max(1, stageMods.length), sharedCount: 0, scopePaths },
    subgraph: hasL2 ? { nodes: l2Nodes, groups: [], _entryMap: [], _exitMap: [] } : null,
    ...rfxApplySavedBox(savedLayouts[fn.id] || {}, 64 + idx * 332, 96, 274),
    nextIds: (Array.isArray(fn.after) ? fn.after : []).filter((tid) => fnIdSet.has(tid) && tid !== fn.id),
    stageModules: stageMods.map((m) => ({ name: m.humanTitle || m.path, role: '模块', state: 'ok', path: m.path })),
    modules: hasL2 ? [] : rfxMapStepModules({ id: fn.id, title: fn.title, kind: 'step', anchors: [] }, stProg, stageMods, scopePaths[0])
  };
}

export function buildProductFlowWorkbenchNodes(baseAtlas, savedState = {}) {
  const functions = [...(baseAtlas.functions || [])].sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  if (functions.length === 0) return [];
  const fnIdSet = new Set(functions.map((f) => f.id));
  const baseCtx = {
    rawById: new Map((baseAtlas.rawContracts || []).map((c) => [c.id, c])),
    mechById: new Map((baseAtlas.mechanicalProgress?.stages || []).map((s) => [s.id, s])),
    rfxStates: baseAtlas.reflexion?.nodeStates || {},
    xrayByNodeId: baseAtlas.reflexion?.xrayByNodeId || {},
    savedLayouts: savedState.hostNodeLayouts || {},
    modules: baseAtlas.modules || []
  };
  return functions.map((fn, idx) => rfxBuildSingleL1StageCard(fn, idx, fnIdSet, baseCtx));
}
