// 工作台注水拓扑引擎：模块单元归并、无环依赖有向图构建与宿主沙箱节点装配
import { existsSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { buildAdaptiveBusinessHierarchy } from '../modularity-hierarchy.mjs';
import { buildProductFlowWorkbenchNodes } from '../reflexion-mapper.mjs';

const SMALL_PROJECT_MODULE_LIMIT = 18;
const LANE_RANK = { ui: 0, api: 1, tool: 2 };
const LANE_ROLE_LABEL = { ui: '界面', api: '接口', tool: '工具' };

const HYD_WB_SUBUNIT_RULES = [
  { match: (p) => !p.includes('/'), key: 'root', title: '项目基础设置与测试开关', scope: './', tier: 0 },
  { match: (p) => p.startsWith('runner/') && p.indexOf('/', 7) === -1, key: 'runner', title: '接收指令并启动各项检查', scope: 'runner/', tier: 1 },
  { match: (p) => p.startsWith('runner/core/') && /\/(?:cmd-|commands-|progress\.|dashboard\.)/.test(p), key: 'core-cmds', title: '记录每项功能的完成进度', scope: 'runner/core/', tier: 2 },
  { match: (p) => p.startsWith('runner/core/') && /\/(?:ast-stub|barrel-stub|context-router|hermetic-capsule|dom-wiring|graph-edges|node-micro-gate)/.test(p), key: 'core-slice', title: '只挑相关文件发给 AI', scope: 'runner/core/', tier: 3 },
  { match: (p) => p.startsWith('runner/core/'), key: 'core-verdict', title: '真跑测试打分并留存记录', scope: 'runner/core/', tier: 4 },
  { match: (p) => p.startsWith('runner/atlas/') && /\/(?:scan-|assemble-atlas|hydrate-workbench|humanize|contract\.|index\.)/.test(p), key: 'atlas-scanner', title: '自动盘点项目功能与改乱风险', scope: 'runner/atlas/', tier: 3 },
  { match: (p) => p.startsWith('runner/atlas/') && /\/(?:serve-atlas|ui-|wb-catalog|wb-jit-|wb-subagent|wb-dsh-|wb-forge-|wb-xray-|wb-story-)/.test(p), key: 'atlas-shell', title: '实时状态同步与过夜挂机', scope: 'runner/atlas/', tier: 2 },
  { match: (p) => p.startsWith('runner/atlas/'), key: 'atlas-canvas', title: '流程图拖拽、连线与展开收起', scope: 'runner/atlas/', tier: 3 },
  { match: (p) => p.startsWith('runner/shared/'), key: 'shared-prim', title: '共享底座原语与浏览器拉起器', scope: 'runner/shared/', tier: 0 },
  { match: (p) => p.startsWith('runner/cockpit/'), key: 'cockpit', title: '主控三级变焦驾驶舱视图', scope: 'runner/cockpit/', tier: 1 },
  { match: (p) => p.startsWith('runner/dsh/deps/'), key: 'dsh-deps', title: '自动安装检查工具（免配环境）', scope: 'runner/dsh/deps/', tier: 3 },
  { match: (p) => p.startsWith('runner/dsh/autopilot/'), key: 'dsh-autopilot', title: '工作流编译与多组件过夜挂机', scope: 'runner/dsh/autopilot/', tier: 2 },
  { match: (p) => p.startsWith('runner/dsh/'), key: 'dsh-host', title: '安排后台小助手分头改代码', scope: 'runner/dsh/host/', tier: 2 },
  { match: (p) => p.startsWith('skill/adapters/'), key: 'skill-adapters', title: '调用开源工具查漏洞与坏味道', scope: 'skill/adapters/', tier: 5 },
  { match: (p) => p.startsWith('skill/') && /\/(?:check-|cognitive-complexity|commit-hygiene|schema-lite)/.test(p), key: 'skill-gates', title: '拦截 AI 偷懒删功能与绕脑代码', scope: 'skill/', tier: 5 },
  { match: (p) => p.startsWith('skill/'), key: 'skill-kit', title: '基础文件读写与公开发布打包', scope: 'skill/', tier: 5 },
  { match: (p) => p.startsWith('tools/'), key: 'tools', title: '核对说明文档与实际功能一致', scope: 'tools/', tier: 6 }
];

function laneOrderRank(lane) {
  return LANE_RANK[lane] ?? 3;
}

function mapModRoleLabel(mod) {
  return LANE_ROLE_LABEL[mod.lane] || '底座';
}

function mapModState(mod) {
  if ((mod.touchedByBranches || []).length > 1 || mod.tone === 'bad') return 'err';
  if (mod.isWild || mod.tone === 'warn') return 'warn';
  return 'ok';
}

function hydWbPickPrimaryLane(lanes) {
  for (const lane of ['ui', 'api', 'tool']) {
    if (lanes.has(lane)) return lane;
  }
  return 'core';
}

function hydWbBuildSingleModuleUnits(modules) {
  const titleCounts = new Map();
  const rawTitles = modules.map((m) => m.entrypoints?.[0]?.humanTitle || m.humanTitle || basename(m.path));
  for (const t of rawTitles) titleCounts.set(t, (titleCounts.get(t) || 0) + 1);

  return modules.map((m, i) => {
    const baseTitle = rawTitles[i];
    const humanTitle = (titleCounts.get(baseTitle) || 0) > 1 ? `${baseTitle} (${basename(m.path)})` : baseTitle;
    const isRoot = m.domainKey === 'root';
    const dirScope = isRoot ? './' : `${m.domainKey}/`;
    return {
      id: m.id,
      nodeId: `host-mod-${m.path.replace(/[^A-Za-z0-9_-]/g, '-')}`,
      key: m.path,
      isRoot,
      archTier: isRoot ? 0 : laneOrderRank(m.lane) + 1,
      primaryLane: m.lane || 'core',
      humanTitle,
      sublinePath: m.path,
      baseScopes: [m.path, dirScope],
      mods: [m],
      wildCount: m.isWild ? 1 : 0,
      activeBranches: m.touchedByBranches || []
    };
  });
}

function hydWbInferGenericSubunit(mod, domTitleByKey) {
  const matched = HYD_WB_SUBUNIT_RULES.find((r) => r.match(mod.path));
  if (matched) return matched;
  const parts = mod.path.split('/').filter(Boolean);
  let subKey = parts[0] || 'root';
  if (['apps', 'packages', 'services', 'modules'].includes(parts[0]) && parts.length >= 4) {
    subKey = `${parts[0]}/${parts[1]}/${parts[2]}`;
  } else if (parts.length >= 3) {
    subKey = `${parts[0]}/${parts[1]}`;
  }
  return {
    key: subKey,
    title: domTitleByKey.get(subKey) || domTitleByKey.get(mod.domainKey) || subKey,
    scope: `${subKey}/`,
    tier: laneOrderRank(mod.lane) + 1
  };
}

function hydWbBuildLargeProjectUnits(modules, rawDomains) {
  const domTitleByKey = new Map((rawDomains || []).map((d) => [d.key, d.humanTitle]));
  const bucketMap = new Map();
  for (const m of modules) {
    const spec = hydWbInferGenericSubunit(m, domTitleByKey);
    if (!bucketMap.has(spec.key)) {
      bucketMap.set(spec.key, {
        id: `unit:${spec.key}`,
        nodeId: `host-dom-${spec.key.replace(/[^A-Za-z0-9_-]/g, '-')}`,
        key: spec.key,
        isRoot: spec.key === 'root',
        archTier: spec.tier,
        humanTitle: spec.title,
        sublinePath: spec.scope,
        baseScopes: [spec.scope],
        mods: [],
        lanes: new Set(),
        branches: new Set(),
        wildCount: 0
      });
    }
    const u = bucketMap.get(spec.key);
    u.mods.push(m);
    u.lanes.add(m.lane || 'core');
    if (m.isWild) u.wildCount++;
    for (const b of (m.touchedByBranches || [])) u.branches.add(b);
  }
  return [...bucketMap.values()].map((u) => ({
    ...u,
    primaryLane: hydWbPickPrimaryLane(u.lanes),
    activeBranches: [...u.branches]
  }));
}

function hydWbMapFallbackDomainUnit(d) {
  const isRoot = d.key === 'root';
  const scope = isRoot ? './' : `${d.key}/`;
  return {
    id: d.id,
    nodeId: `host-dom-${d.key.replace(/[^A-Za-z0-9_-]/g, '-')}`,
    key: d.key,
    isRoot,
    archTier: isRoot ? 0 : laneOrderRank(d.primaryLane) + 1,
    primaryLane: d.primaryLane || 'core',
    humanTitle: d.humanTitle || d.key,
    sublinePath: scope,
    baseScopes: [scope],
    mods: [],
    wildCount: d.wildCount || 0,
    activeBranches: d.activeBranches || []
  };
}

function hydWbResolveUnitsFromAtlas(baseAtlas) {
  const modules = baseAtlas.modules || [];
  if (modules.length > 0 && modules.length <= SMALL_PROJECT_MODULE_LIMIT) {
    return hydWbBuildSingleModuleUnits(modules);
  }
  if (modules.length > SMALL_PROJECT_MODULE_LIMIT) {
    return hydWbBuildLargeProjectUnits(modules, baseAtlas.domains || []);
  }
  return (baseAtlas.domains || []).map(hydWbMapFallbackDomainUnit);
}

function hydWbComputeEdgeWeight(srcMod, isRootSrc, edgeKind) {
  if (isRootSrc) return 8;
  const isAuxCheck = /(?:^|\/)(?:tests?|__tests__|e2e|check-|self-test|fixtures?|progress-note)[^/]*\.|\.(?:test|spec)\./i.test(srcMod.path);
  if (isAuxCheck) return 1;
  return edgeKind === 'script-ref' ? 2 : 4;
}

function hydWbAccumulateUnitEdgeWeights(units, edges) {
  const unitByModId = new Map();
  const modById = new Map();
  for (const u of units) {
    for (const m of u.mods) {
      unitByModId.set(m.id, u);
      modById.set(m.id, m);
    }
  }
  const weightMap = new Map();
  const countMap = new Map();
  const reverseNotes = new Map();
  for (const e of edges) {
    const srcU = unitByModId.get(e.from);
    const dstU = unitByModId.get(e.to);
    const srcMod = modById.get(e.from);
    if (!srcU || !dstU || !srcMod || srcU.id === dstU.id) continue;
    if (dstU.isRoot) {
      reverseNotes.set(srcU.id, (reverseNotes.get(srcU.id) || 0) + 1);
      continue;
    }
    const pairKey = `${srcU.id}->${dstU.id}`;
    weightMap.set(pairKey, (weightMap.get(pairKey) || 0) + hydWbComputeEdgeWeight(srcMod, srcU.isRoot, e.kind));
    countMap.set(pairKey, (countMap.get(pairKey) || 0) + 1);
  }
  return { weightMap, countMap, reverseNotes };
}

function hydWbLinkUnitPair(ua, ub, ctx) {
  const wab = ctx.weightMap.get(`${ua.id}->${ub.id}`) || 0;
  const wba = ctx.weightMap.get(`${ub.id}->${ua.id}`) || 0;
  if (wab === 0 && wba === 0) return;
  const preferAB = wab > wba || (wab === wba && ua.archTier <= ub.archTier);
  const [win, lose, loseW, loseKey] = preferAB
    ? [ua.id, ub.id, wba, `${ub.id}->${ua.id}`]
    : [ub.id, ua.id, wab, `${ua.id}->${ub.id}`];
  ctx.nextUnitMap.get(win).add(lose);
  if (loseW > 0) ctx.reverseNotes.set(lose, (ctx.reverseNotes.get(lose) || 0) + (ctx.countMap.get(loseKey) || 1));
}

function hydWbOrientUnitPairs(units, weightMap, countMap, reverseNotes) {
  const nextUnitMap = new Map(units.map((u) => [u.id, new Set()]));
  const ctx = { weightMap, countMap, reverseNotes, nextUnitMap };
  for (let i = 0; i < units.length; i++) {
    for (let j = i + 1; j < units.length; j++) {
      hydWbLinkUnitPair(units[i], units[j], ctx);
    }
  }
  return nextUnitMap;
}

function hydWbCompareDfsOrder(a, b) {
  if (a.isRoot && !b.isRoot) return -1;
  if (b.isRoot && !a.isRoot) return 1;
  if (a.archTier !== b.archTier) return a.archTier - b.archTier;
  return laneOrderRank(a.primaryLane) - laneOrderRank(b.primaryLane);
}

function hydWbDfsPruneCycle(u, nextUnitMap, rootIds, color) {
  color.set(u, 1);
  for (const v of Array.from(nextUnitMap.get(u) || [])) {
    if (rootIds.has(v) || color.get(v) === 1) nextUnitMap.get(u).delete(v);
    else if (!color.get(v)) hydWbDfsPruneCycle(v, nextUnitMap, rootIds, color);
  }
  color.set(u, 2);
}

function hydWbRelaxUnitEdges(nextUnitMap, rootIds, depthByUnit) {
  for (const [u, targets] of nextUnitMap.entries()) {
    const nextDepth = (depthByUnit.get(u) || 0) + 1;
    for (const v of targets) {
      if (!rootIds.has(v) && (depthByUnit.get(v) || 0) < nextDepth) depthByUnit.set(v, nextDepth);
    }
  }
}

function hydWbCompareUnitTopology(a, b, depthByUnit) {
  if (a.isRoot && !b.isRoot) return -1;
  if (b.isRoot && !a.isRoot) return 1;
  const diff = (depthByUnit.get(a.id) || 0) - (depthByUnit.get(b.id) || 0);
  if (diff !== 0) return diff;
  if (a.archTier !== b.archTier) return a.archTier - b.archTier;
  const lr = laneOrderRank(a.primaryLane) - laneOrderRank(b.primaryLane);
  return lr !== 0 ? lr : a.key.localeCompare(b.key);
}

function buildAcyclicUnitTopology(units, edges) {
  const { weightMap, countMap, reverseNotes } = hydWbAccumulateUnitEdgeWeights(units, edges);
  const nextUnitMap = hydWbOrientUnitPairs(units, weightMap, countMap, reverseNotes);
  const rootIds = new Set(units.filter((u) => u.isRoot).map((u) => u.id));
  const color = new Map();
  for (const u of [...units].sort(hydWbCompareDfsOrder)) {
    if (!color.get(u.id)) hydWbDfsPruneCycle(u.id, nextUnitMap, rootIds, color);
  }
  const initDepth = rootIds.size > 0 ? 1 : 0;
  const depthByUnit = new Map(units.map((u) => [u.id, u.isRoot ? 0 : initDepth]));
  for (let pass = 0; pass < units.length; pass++) {
    hydWbRelaxUnitEdges(nextUnitMap, rootIds, depthByUnit);
  }
  const sortedUnits = [...units].sort((a, b) => hydWbCompareUnitTopology(a, b, depthByUnit));
  return { sortedUnits, nextUnitMap, depthByUnit, reverseNotes };
}

function hydWbComputeUnitColumn(unit, hasEdges, hasRoot, depthByUnit) {
  if (unit.isRoot) return 0;
  const rootOffset = hasRoot ? 1 : 0;
  if (hasEdges) return depthByUnit.get(unit.id) || rootOffset;
  return laneOrderRank(unit.primaryLane) + rootOffset;
}

function hydWbModMatchesScope(modPath, rawScope) {
  const ns = rawScope.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!ns) return true;
  return ns.endsWith('/') ? modPath.startsWith(ns) : (modPath === ns || modPath.startsWith(ns + '/'));
}

function hydWbCollectUnitScopes(unit, contractIds, rawById) {
  const scopeSet = new Set(unit.baseScopes || []);
  for (const cid of contractIds) {
    const rc = rawById.get(cid);
    for (const sp of (rc?.scope || [])) {
      const clean = typeof sp === 'string' ? sp.trim().replace(/\\/g, '/') : '';
      if (clean && (unit.mods.length === 0 || unit.mods.some((m) => hydWbModMatchesScope(m.path, clean)))) {
        scopeSet.add(clean);
      }
    }
  }
  return [...scopeSet];
}

function hydWbBuildUnitTip(unit, contractIds, reverseCount) {
  const modCount = unit.mods.length;
  const tipParts = [modCount === 1 ? `源码模块：${unit.mods[0].path}` : `共 ${modCount} 个源码模块`];
  if (unit.wildCount > 0) tipParts.push(`${unit.wildCount} 个尚未挂入契约保护`);
  if (contractIds.length > 0) tipParts.push(`关联契约：${contractIds.join('、')}`);
  if (reverseCount) tipParts.push(`含 ${reverseCount} 处反向自检调用`);
  if ((unit.activeBranches || []).length > 1) tipParts.push(`活跃支线：${unit.activeBranches.join(' / ')}`);
  return tipParts.join(' · ');
}

function hydWbResolveLifecycleLabel(contractIds, summaryById) {
  if (contractIds.length === 0) return '未挂契约';
  return summaryById.get(contractIds[0])?.lifecycleLabel || '草稿待冻结';
}

function hydWbMapHostModuleCard(m) {
  const epNames = (m.entrypoints || []).map((ep) => ep.humanTitle).filter(Boolean);
  const name = epNames.length > 0 ? `${m.humanTitle}（${epNames.join(' / ')}）` : m.humanTitle;
  return {
    name, role: mapModRoleLabel(m), state: mapModState(m),
    path: m.path, vibeLabel: m.vibeLabel, aiPrompt: m.aiPrompt, techSummary: m.techSummary
  };
}

function hydWbBuildHostUnitNode(unit, idx, ctx) {
  const { unitById, rawById, summaryById, nextUnitMap, depthByUnit, reverseNotes, colCounts, savedState, hasEdges, hasRoot } = ctx;
  const col = hydWbComputeUnitColumn(unit, hasEdges, hasRoot, depthByUnit);
  const rowIdx = colCounts.get(col) || 0;
  colCounts.set(col, rowIdx + 1);

  const contractIds = [...new Set(unit.mods.map((m) => m.contractId).filter(Boolean))];
  const nodeId = unit.nodeId;
  const saved = (savedState.hostNodeLayouts || {})[nodeId] || {};
  const nextIds = [...(nextUnitMap.get(unit.id) || [])]
    .map((uid) => unitById.get(uid)?.nodeId || null)
    .filter(Boolean);

  return {
    id: nodeId,
    step: String(idx + 1).padStart(2, '0'),
    title: unit.humanTitle,
    sublinePath: unit.sublinePath || '',
    tip: hydWbBuildUnitTip(unit, contractIds, reverseNotes.get(unit.id)),
    contractIds,
    primaryContractId: contractIds[0] || null,
    lifecycleLabel: hydWbResolveLifecycleLabel(contractIds, summaryById),
    scopePaths: hydWbCollectUnitScopes(unit, contractIds, rawById),
    workflowBinding: (savedState.componentWorkflows || {})[nodeId] || null,
    bypassed: Boolean(saved.bypassed),
    collapsed: Boolean(saved.collapsed),
    expanded: saved.expanded !== undefined ? Boolean(saved.expanded) : false,
    color: saved.color || 'none',
    x: typeof saved.x === 'number' ? saved.x : 56 + col * 316,
    y: typeof saved.y === 'number' ? saved.y : 68 + rowIdx * 238,
    w: typeof saved.w === 'number' ? saved.w : 256,
    h: typeof saved.h === 'number' ? saved.h : null,
    nextIds,
    modules: unit.mods.map(hydWbMapHostModuleCard)
  };
}

export function buildHostSandboxFromAtlas(baseAtlas, savedState, projectRoot = null) {
  const rawUnits = hydWbResolveUnitsFromAtlas(baseAtlas);
  const { sortedUnits, nextUnitMap, depthByUnit, reverseNotes } = buildAcyclicUnitTopology(
    rawUnits,
    baseAtlas.edges || []
  );
  const ctx = {
    unitById: new Map(sortedUnits.map((u) => [u.id, u])),
    rawById: new Map((baseAtlas.rawContracts || []).map((c) => [c.id, c])),
    summaryById: new Map(((baseAtlas.status && baseAtlas.status.contractSummaries) || []).map((s) => [s.id, s])),
    nextUnitMap, depthByUnit, reverseNotes,
    colCounts: new Map(), savedState,
    hasEdges: (baseAtlas.edges || []).length > 0,
    hasRoot: sortedUnits.some((u) => u.isRoot)
  };
  const codeUnitNodes = sortedUnits.map((unit, idx) => hydWbBuildHostUnitNode(unit, idx, ctx));
  const absProj = projectRoot ? resolve(projectRoot) : null;
  const hasInitializedIntent = Boolean(absProj && (existsSync(join(absProj, 'INTENT.md')) || existsSync(join(absProj, 'contracts')) || existsSync(join(absProj, 'donegate', 'SKILL.md'))));
  const productNodes = buildProductFlowWorkbenchNodes(baseAtlas, savedState);
  const productMode = productNodes.length > 0;
  const businessNodes = productMode ? productNodes : buildAdaptiveBusinessHierarchy(codeUnitNodes, savedState, hasInitializedIntent);
  const infraTray = baseAtlas.reflexion?.infraTray || { count: 0, totalPct: null, worstStatus: 'SEALED', items: [] };
  return {
    id: 'host-workspace',
    name: `${baseAtlas.project.name}（当前本仓）`,
    repoSlug: `local/${baseAtlas.project.name}`,
    isHost: true,
    readonly: false,
    productMode,
    infraTray,
    tip: productMode
      ? `${baseAtlas.project.summary} · 三级产品价值流视图（底层支撑底座已归入底部托盘）`
      : `${baseAtlas.project.summary} · 按模块度内聚增益自适应折叠业务流，支持原地展开与代码架构透视`,
    nodes: businessNodes,
    codeUnitNodes,
    groups: Array.isArray(savedState.hostGroups) ? savedState.hostGroups : []
  };
}
