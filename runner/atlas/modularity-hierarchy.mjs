// 零魔法数字项目看板拓扑生长引擎门面：整合 Louvain 社团发现、商图传递约简与分层排布
import { partitionByLouvainModularity } from './modularity-hierarchy/louvain.mjs';
import { deriveSubgraphMeta, orientAndReduceGroupRecords, transitivelyReduceDag } from './modularity-hierarchy/quotient-dag.mjs';
import {
  createGrillMeCapabilityNode,
  enrichLeafBusinessCapabilityNodes,
  inferNodeArchTier,
  layoutDagLayerNodes
} from './modularity-hierarchy/layout.mjs';

export { createGrillMeCapabilityNode, enrichLeafBusinessCapabilityNodes, transitivelyReduceDag };

export const MAX_VISUAL_DEPTH = 3;

function buildMultiMemberGroupRecord(rawMembers, memberIdxs, depth, gIdx, usedTitles, usedIds) {
  const memberIdSet = new Set(rawMembers.map((m) => m.id));
  const scopedMembers = rawMembers.map((m) => ({
    ...m,
    nextIds: (m.nextIds || []).filter((tid) => memberIdSet.has(tid))
  }));
  const meta = deriveSubgraphMeta(scopedMembers, [...new Set(rawMembers.flatMap((m) => m.scopePaths || []))], depth, gIdx, usedTitles, usedIds);
  const innerHierarchy = (scopedMembers.length >= 4 && depth + 1 < MAX_VISUAL_DEPTH - 1)
    ? buildHierarchyRecursive(scopedMembers, depth + 1, {}, usedIds, usedTitles)
    : layoutDagLayerNodes(scopedMembers, {});
  const scopePaths = [...new Set(rawMembers.flatMap((m) => m.scopePaths || []))];
  const contractIds = [...new Set(rawMembers.flatMap((m) => m.contractIds || []))];
  const sharedSum = rawMembers.reduce((s, m) => s + (m.codeCapsule?.sharedCount || 0), 0);
  const modSum = rawMembers.reduce((s, m) => s + (m.codeCapsule?.moduleCount || (m.modules || []).length), 0);
  const hasGrill = rawMembers.some((m) => m.id === 'host-dom-grill-me');
  const meanTier = hasGrill ? -1 : (rawMembers.reduce((s, m) => s + inferNodeArchTier(m), 0) / rawMembers.length);

  return {
    single: false,
    hasGrill,
    meanTier,
    archOrder: meta.archOrder,
    memberIdxs,
    node: {
      id: meta.id,
      archOrder: meta.archOrder,
      step: '01',
      archTier: Math.max(0, Math.round(meanTier)),
      title: meta.title,
      tip: meta.tip,
      isSubgraph: true,
      colorKey: meta.colorKey,
      scopePaths,
      contractIds,
      primaryContractId: contractIds[0] || null,
      codeCapsule: { moduleCount: modSum, sharedCount: sharedSum, scopePaths },
      subgraph: { nodes: innerHierarchy, groups: [], _entryMap: [], _exitMap: [] },
      bypassed: false,
      collapsed: false,
      expanded: false,
      x: 64,
      y: 88,
      w: 274,
      h: null,
      nextIds: [],
      modules: []
    }
  };
}

function buildHierarchyRecursive(nodes, depth, savedState, usedIds = new Set(), usedTitles = new Set()) {
  const rootSaved = depth === 0 ? savedState : {};
  if (nodes.length <= 3 || depth >= MAX_VISUAL_DEPTH - 1) return layoutDagLayerNodes(nodes, rootSaved);
  const part = partitionByLouvainModularity(nodes, depth);
  const groups = Array.isArray(part) ? part : part.groups;
  if (groups.every((g) => g.length === 1)) return layoutDagLayerNodes(nodes, rootSaved);
  const groupRecords = groups.map((memberIdxs, gIdx) => {
    const rawMembers = memberIdxs.map((i) => nodes[i]);
    if (rawMembers.length === 1) {
      const m = rawMembers[0];
      return {
        single: true,
        hasGrill: m.id === 'host-dom-grill-me',
        meanTier: inferNodeArchTier(m),
        archOrder: 999,
        memberIdxs,
        node: { ...m, nextIds: [] }
      };
    }
    return buildMultiMemberGroupRecord(rawMembers, memberIdxs, depth, gIdx, usedTitles, usedIds);
  });

  orientAndReduceGroupRecords(groupRecords, part.dirW);
  return layoutDagLayerNodes(groupRecords.map((r) => r.node), rootSaved);
}

export function buildAdaptiveBusinessHierarchy(codeUnitNodes, savedState = {}, hasInitializedIntent = false) {
  if (codeUnitNodes.length === 0) {
    if (!hasInitializedIntent && !savedState?.grillMeNode) return [];
    return [createGrillMeCapabilityNode(savedState?.grillMeNode, [])];
  }
  const leaves = enrichLeafBusinessCapabilityNodes(codeUnitNodes, savedState, hasInitializedIntent);
  const usedIds = new Set(leaves.map((n) => n.id));
  const usedTitles = new Set(leaves.map((n) => String(n.title || '').trim()).filter(Boolean));
  return buildHierarchyRecursive(leaves, 0, savedState, usedIds, usedTitles);
}
