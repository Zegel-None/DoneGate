// 商图缩约与主干流导向：子流命名元数据推导、Serrano 主干提取、Eades-Lin-Smyth 无环排序与 Aho-Garey-Ullman 传递约简
export const DOMAIN_ARCHETYPES = [
  {
    key: 'intent',
    order: 0,
    match: (id) => id === 'host-dom-grill-me' || id === 'host-dom-root' || id.startsWith('host-dom-openspec'),
    title: '沟通需求与定好验收标准',
    colorKey: 'blue',
    baseTier: 0
  },
  {
    key: 'atlas',
    order: 1,
    match: (id) => id.startsWith('host-dom-atlas-'),
    title: '可视化项目看板与过夜挂机',
    colorKey: 'teal',
    baseTier: 1
  },
  {
    key: 'core',
    order: 2,
    match: (id) => id === 'host-dom-runner' || id.startsWith('host-dom-core-') || id.startsWith('host-dom-cockpit'),
    title: '精准挑文件与真跑验收',
    colorKey: 'indigo',
    baseTier: 2
  },
  {
    key: 'dsh',
    order: 3,
    match: (id) => id.startsWith('host-dom-dsh-'),
    title: '界面实时预览与分派助手',
    colorKey: 'emerald',
    baseTier: 2
  },
  {
    key: 'gates',
    order: 4,
    match: (id) => id.startsWith('host-dom-skill-') || id.startsWith('host-dom-tools') || id.startsWith('host-dom-shared-prim'),
    title: '防 AI 偷懒与代码质量体检',
    colorKey: 'amber',
    baseTier: 5
  }
];

const GENERIC_SUBGRAPH_PALETTE = ['blue', 'teal', 'emerald', 'indigo', 'amber'];

function collectLeafIds(memberNodes) {
  return memberNodes.flatMap((n) => (n.isSubgraph && n.subgraph ? collectLeafIds(n.subgraph.nodes) : [n.id]));
}

function toScopeSlug(rawStr) {
  return String(rawStr || '').replace(/^\.?\//, '').replace(/\/+$/, '').replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 24);
}

function resolveStableSubgraphId(scopePaths, allIds, depth, seqIdx, usedIds) {
  const slugs = [
    ...[...(scopePaths || [])].filter((s) => s && s !== './').sort().map(toScopeSlug),
    ...[...allIds].sort().map(toScopeSlug)
  ].filter(Boolean);
  for (const s of slugs) {
    const cand = `sg-mod-d${depth}-${s}`;
    if (!usedIds.has(cand)) {
      usedIds.add(cand);
      return cand;
    }
  }
  let suffix = seqIdx + 1;
  let fallback = `sg-mod-d${depth}-${slugs[0] || 'g'}-${suffix}`;
  while (usedIds.has(fallback)) {
    suffix += 1;
    fallback = `sg-mod-d${depth}-${slugs[0] || 'g'}-${suffix}`;
  }
  usedIds.add(fallback);
  return fallback;
}

function pickUniqueArchetype(allIds, usedTitles) {
  let best = null;
  let bestHits = 0;
  for (const arch of DOMAIN_ARCHETYPES) {
    if (usedTitles.has(arch.title)) continue;
    const hits = allIds.filter((id) => arch.match(id)).length;
    if (hits > bestHits) {
      bestHits = hits;
      best = arch;
    }
  }
  return best;
}

const SUBFLOW_PLAIN_TITLES = [
  { match: (ids) => ids.some((x) => x.includes('core-verdict') || x.includes('core-slice')), title: '挑准文件与真跑打分' },
  { match: (ids) => ids.some((x) => x.includes('skill-gates') || x.includes('skill-adapters')), title: '拦截偷懒与开源扫描' },
  { match: (ids) => ids.some((x) => x.includes('skill-kit') || x.includes('tools')), title: '基础读写与文档对账' }
];

function buildGenericSubgraphTitle(memberNodes, scopePaths, usedTitles, allIds = []) {
  const hit = SUBFLOW_PLAIN_TITLES.find((r) => !usedTitles.has(r.title) && r.match(allIds));
  if (hit) return hit.title;
  const cleanFirst = String(memberNodes[0]?.title || '核心步骤').replace(/\s*[·(（].*$/, '').trim();
  const cleanSecond = String(memberNodes[1]?.title || '').replace(/\s*[·(（].*$/, '').trim();
  const scopeHint = (scopePaths || []).map((s) => s.replace(/^\.?\//, '').replace(/\/+$/, '')).find(Boolean) || '';
  let cand = cleanSecond && cleanFirst.length + cleanSecond.length <= 16
    ? `${cleanFirst}与${cleanSecond}`
    : `${cleanFirst}等环节`;
  if (usedTitles.has(cand) && scopeHint) cand = `${cleanFirst} (${scopeHint})`;
  if (usedTitles.has(cand)) cand = `${cand} · 子环节${usedTitles.size + 1}`;
  return cand;
}

export function deriveSubgraphMeta(memberNodes, scopePaths, depth, seqIdx, usedTitles, usedIds) {
  const allIds = collectLeafIds(memberNodes);
  const arch = depth === 0 ? pickUniqueArchetype(allIds, usedTitles) : null;
  const title = arch ? arch.title : buildGenericSubgraphTitle(memberNodes, scopePaths, usedTitles, allIds);
  usedTitles.add(title);
  const fallbackColor = GENERIC_SUBGRAPH_PALETTE[seqIdx % GENERIC_SUBGRAPH_PALETTE.length];
  const colorKey = arch ? arch.colorKey : (memberNodes[0]?.colorKey || fallbackColor);
  const id = resolveStableSubgraphId(scopePaths, allIds, depth, seqIdx, usedIds);
  return {
    id,
    title,
    colorKey,
    archOrder: arch ? arch.order : 999,
    tip: `按模块度内聚自动收拢的业务子流（内含 ${memberNodes.length} 步：${memberNodes.map((n) => n.title).join('、')}）· 可点「⊞ 原地展开」在当前画布直接查看，或点「进入子流」下钻`
  };
}

function canReachInGeneralPath(start, target, adj) {
  const visited = new Set([start]);
  const stack = [...(adj.get(start) || [])].filter((w) => w !== target);
  while (stack.length > 0) {
    const cur = stack.pop();
    if (cur === target) return true;
    if (visited.has(cur)) continue;
    visited.add(cur);
    for (const nxt of (adj.get(cur) || [])) {
      if (!visited.has(nxt)) stack.push(nxt);
    }
  }
  return false;
}

export function transitivelyReduceDag(nodes) {
  const idSet = new Set(nodes.map((n) => n.id));
  const adj = new Map(nodes.map((n) => [n.id, (n.nextIds || []).filter((t) => idSet.has(t) && t !== n.id)]));
  for (const n of nodes) {
    const direct = adj.get(n.id) || [];
    if (direct.length <= 1) {
      n.nextIds = direct;
      continue;
    }
    n.nextIds = direct.filter((target) => {
      const reducedAdj = new Map(adj);
      reducedAdj.set(n.id, direct.filter((w) => w !== target));
      return !canReachInGeneralPath(n.id, target, reducedAdj);
    });
    adj.set(n.id, n.nextIds);
  }
  return nodes;
}

function collectDagSourcesAndSinks(innerNodes) {
  const idSet = new Set(innerNodes.map((n) => n.id));
  const indeg = new Map(innerNodes.map((n) => [n.id, 0]));
  const outdeg = new Map(innerNodes.map((n) => [n.id, 0]));
  for (const u of innerNodes) {
    for (const v of (u.nextIds || [])) {
      if (!idSet.has(v) || v === u.id) continue;
      outdeg.set(u.id, (outdeg.get(u.id) || 0) + 1);
      indeg.set(v, (indeg.get(v) || 0) + 1);
    }
  }
  const sources = innerNodes.filter((n) => (indeg.get(n.id) || 0) === 0);
  const sinks = innerNodes.filter((n) => (outdeg.get(n.id) || 0) === 0);
  return {
    sources: sources.length ? sources : innerNodes.slice(0, 1),
    sinks: sinks.length ? sinks : innerNodes.slice(-1)
  };
}

function wireBoundaryPortMaps(srcRec, dstRec) {
  const srcTopId = srcRec.node.id;
  const dstTopId = dstRec.node.id;
  if (!srcRec.single && srcRec.node.subgraph) {
    const { sinks } = collectDagSourcesAndSinks(srcRec.node.subgraph.nodes);
    for (const tail of sinks) {
      srcRec.node.subgraph._exitMap.push({ fromInner: tail.id, toExternal: dstTopId });
    }
  }
  if (!dstRec.single && dstRec.node.subgraph) {
    const { sources } = collectDagSourcesAndSinks(dstRec.node.subgraph.nodes);
    for (const head of sources) {
      dstRec.node.subgraph._entryMap.push({ fromExternal: srcTopId, toInner: head.id });
    }
  }
}

function computeQuotientWeights(groupRecords, dirW) {
  const k = groupRecords.length;
  const qDir = Array.from({ length: k }, () => Array.from({ length: k }, () => 0));
  const strength = Array.from({ length: k }, () => 0);
  for (let a = 0; a < k; a++) {
    for (let b = a + 1; b < k; b++) {
      let fab = 0;
      let fba = 0;
      for (const u of groupRecords[a].memberIdxs) {
        for (const v of groupRecords[b].memberIdxs) {
          fab += dirW[u][v];
          fba += dirW[v][u];
        }
      }
      qDir[a][b] = fab;
      qDir[b][a] = fba;
      strength[a] += fab + fba;
      strength[b] += fab + fba;
    }
  }
  return { qDir, strength };
}

function shouldKeepBackbonePair(a, b, qDir, strength, k, recA, recB) {
  const wab = qDir[a][b] + qDir[b][a];
  if (wab <= 0) return false;
  // 同层并列平级业务子系统（如两个并行中台/界面子系统）若仅存在偶发单边辅助引用，按 Serrano 主干准则不强串成先后链
  const sameStage = !recA.hasGrill && !recB.hasGrill && Math.abs(recA.meanTier - recB.meanTier) < 0.45;
  const uniformShare = 1 / Math.max(2, k - 1);
  const shareA = wab / Math.max(1, strength[a]);
  const shareB = wab / Math.max(1, strength[b]);
  if (sameStage && Math.max(shareA, shareB) < uniformShare) return false;
  return true;
}

function compareGroupOrderItems(a, b, useArchOrder = false) {
  if (a.hasGrill !== b.hasGrill) return a.hasGrill ? -1 : 1;
  const tierDiff = Math.round(a.tier) - Math.round(b.tier);
  if (tierDiff !== 0) return tierDiff;
  if (useArchOrder && a.archOrder !== b.archOrder) return a.archOrder - b.archOrder;
  const flowDiff = b.netFlow - a.netFlow;
  if (flowDiff !== 0) return flowDiff;
  return String(a.id).localeCompare(String(b.id));
}

function computeGroupRankMap(groupRecords, qDir) {
  const items = groupRecords.map((rec, idx) => {
    const outSum = qDir[idx].reduce((s, v) => s + v, 0);
    const inSum = qDir.reduce((s, row) => s + row[idx], 0);
    return {
      idx,
      id: rec.node.id,
      tier: rec.meanTier,
      hasGrill: rec.hasGrill,
      archOrder: rec.archOrder ?? 999,
      netFlow: outSum - inSum
    };
  });
  const useArchOrder = items.filter((it) => !it.hasGrill).every((it) => (it.archOrder ?? 999) < 999);
  const orderedIdx = items
    .sort((a, b) => compareGroupOrderItems(a, b, useArchOrder))
    .map((x) => x.idx);
  return new Map(orderedIdx.map((origIdx, r) => [origIdx, r]));
}

function wireAllReducedGroupPorts(groupRecords) {
  const recById = new Map(groupRecords.map((r) => [r.node.id, r]));
  for (const srcRec of groupRecords) {
    for (const tid of (srcRec.node.nextIds || [])) {
      const dstRec = recById.get(tid);
      if (dstRec) wireBoundaryPortMaps(srcRec, dstRec);
    }
  }
}

function connectBackboneEdge(groupRecords, a, b, rankOf) {
  const aFirst = (rankOf.get(a) || 0) < (rankOf.get(b) || 0);
  const srcNode = groupRecords[aFirst ? a : b].node;
  const dstNode = groupRecords[aFirst ? b : a].node;
  if (!srcNode.nextIds.includes(dstNode.id)) srcNode.nextIds.push(dstNode.id);
}

export function orientAndReduceGroupRecords(groupRecords, dirW) {
  const k = groupRecords.length;
  const { qDir, strength } = computeQuotientWeights(groupRecords, dirW);
  const rankOf = computeGroupRankMap(groupRecords, qDir);
  for (let a = 0; a < k; a++) {
    for (let b = a + 1; b < k; b++) {
      if (shouldKeepBackbonePair(a, b, qDir, strength, k, groupRecords[a], groupRecords[b])) {
        connectBackboneEdge(groupRecords, a, b, rankOf);
      }
    }
  }
  transitivelyReduceDag(groupRecords.map((r) => r.node));
  wireAllReducedGroupPorts(groupRecords);
}
