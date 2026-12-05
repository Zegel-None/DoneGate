// JIT 底座护栏只增不减锁定与派生链改写器
import { resolve } from 'node:path';
import { readSavedWorkbenchState } from '../../../shared/workbench-state.mjs';
import { inspectWorkflowDeps } from '../../deps/index.mjs';
import { composeBrickChainToPack } from './catalog.mjs';
import {
  assignComponentWorkflowAuthorized, inferRequirementBrickAdditions,
  loadCandidateWorkflowMacros, persistComponentBinding
} from './matcher.mjs';

function wfJitBuildLockedFloorResponse(root, componentNode, base, blockedFloor, brickMap, auth, opts) {
  const blockedTitles = blockedFloor.map((id) => brickMap.get(id)?.title || id);
  const pending = {
    requestedRemoveTplIds: blockedFloor, blockedTitles,
    requirementText: String(opts.requirementText || ''), requestedBy: auth.role, requestedAt: new Date().toISOString()
  };
  const nextWithPending = { ...base, pendingFloorApproval: pending, updatedAt: pending.requestedAt };
  if (opts.persist !== false) persistComponentBinding(root, componentNode.id, nextWithPending);
  return {
    ok: false, exitCode: 3, code: 'MANDATORY_FLOOR_LOCKED', requiresHumanApproval: true,
    blockedTplIds: blockedFloor, blockedTitles, binding: nextWithPending,
    reason: `触发「底座只增不减」安全锁：禁止自动卸载底线护栏节点（${blockedTitles.join('、')}）。若因需求降级确需移除，请由人工点击批准放行`
  };
}

function wfJitUnlockApprovedFloor(floorSet, blockedFloor, opts) {
  for (const fId of blockedFloor) {
    if (fId !== 'tpl-anti-slop' || opts.allowStripCoreSlop === true) floorSet.delete(fId);
  }
}

function wfJitFindUnknownExplicitAdd(explicitAdd, brickMap) {
  for (const id of explicitAdd) {
    if (!brickMap.has(id)) {
      return { ok: false, exitCode: 2, code: 'UNKNOWN_BRICK_REJECTED', unknownTplIds: [id], reason: `禁止注入非标手搓脚本：未知节点 ${id}` };
    }
  }
  return null;
}

function wfJitMergeMutatedChain(base, floorSet, reqRemove, explicitAdd, inferred) {
  const removeSet = new Set(reqRemove.filter((id) => !floorSet.has(id)));
  const currentChain = (base.tplIds || ['tpl-anti-slop']).filter((id) => !removeSet.has(id));
  for (const fId of floorSet) {
    if (!currentChain.includes(fId)) currentChain.unshift(fId);
  }
  const preList = inferred.prepend.filter((id) => !currentChain.includes(id) && !removeSet.has(id));
  const postList = [...inferred.append, ...explicitAdd]
    .filter((id) => !currentChain.includes(id) && !preList.includes(id) && !removeSet.has(id));
  return { removeSet, mergedChain: [...preList, ...currentChain, ...postList] };
}

function wfJitBuildMutatedBinding(root, componentNode, base, builtPack, details, opts) {
  const { floorSet, mergedChain, baseTplSet, removeSet, explicitAdd, inferred, brickMap } = details;
  const addedTplIds = mergedChain.filter((id) => !baseTplSet.has(id));
  const dep = inspectWorkflowDeps(root, builtPack);
  const summaryReasons = [...inferred.reasons];
  if (explicitAdd.length) summaryReasons.push(`手动挂载 ${explicitAdd.map((x) => brickMap.get(x)?.title || x).join('、')}`);
  if (removeSet.size) summaryReasons.push(`移除非底座节点 ${[...removeSet].join('、')}`);
  if (!summaryReasons.length) summaryReasons.push('已完成节点私有工作流微调校验（底座护栏保持锁定）');
  const nextMode = addedTplIds.length > 0 || removeSet.size > 0 ? 'jit-forked' : base.mode;
  return {
    nodeId: componentNode.id, nodeTitle: componentNode.title, mode: nextMode,
    baseMacroId: base.baseMacroId, baseMacroName: base.baseMacroName || '节点专属工作流',
    pinnedByHuman: true, mandatoryFloorTplIds: [...floorSet], tplIds: mergedChain,
    addedTplIds, addedTitles: addedTplIds.map((id) => brickMap.get(id)?.title || id),
    deltaCount: addedTplIds.length, depsReady: dep.ready, missingDepsCount: dep.missingCount, missingDeps: dep.missing,
    lastRequirement: String(opts.requirementText || '').trim(), pendingFloorApproval: null,
    revision: (base.revision || 1) + 1, reason: summaryReasons.join('；'),
    pack: builtPack, updatedAt: new Date().toISOString()
  };
}

function wfJitResolveOriginByTpl(root, base, mergedChain, floorSet) {
  const macroTplIds = base.baseMacroId
    ? (loadCandidateWorkflowMacros(root).macros.get(base.baseMacroId)?.tplIds || ['tpl-anti-slop'])
    : ['tpl-anti-slop'];
  const baseTplSet = new Set(macroTplIds);
  const originByTpl = {};
  for (const id of mergedChain) {
    if (floorSet.has(id)) originByTpl[id] = 'floor';
    else originByTpl[id] = baseTplSet.has(id) ? 'macro' : 'jit-added';
  }
  return { baseTplSet, originByTpl };
}

function wfJitResolveOrInitBaseBinding(root, componentNode, auth) {
  const saved = readSavedWorkbenchState(root);
  const existing = (saved.componentWorkflows || {})[componentNode.id];
  if (existing) return { ok: true, base: existing };
  const initRes = assignComponentWorkflowAuthorized(root, componentNode, { actorRole: auth.role, persist: false });
  return { ok: true, base: initRes.binding };
}

export function mutateComponentWorkflowJitAuthorized(projectRoot, componentNode, auth, opts = {}) {
  const root = resolve(projectRoot || process.cwd());
  const { brickMap } = loadCandidateWorkflowMacros(root);
  const base = wfJitResolveOrInitBaseBinding(root, componentNode, auth).base;

  const floorSet = new Set(['tpl-anti-slop', ...(base.mandatoryFloorTplIds || [])]);
  const reqRemove = Array.isArray(opts.removeTplIds) ? opts.removeTplIds : [];
  const blockedFloor = reqRemove.filter((id) => floorSet.has(id));
  const humanApproved = auth.role === 'human' && opts.humanApprovedFloorRemoval === true;

  if (blockedFloor.length > 0 && !humanApproved) {
    return wfJitBuildLockedFloorResponse(root, componentNode, base, blockedFloor, brickMap, auth, opts);
  }
  if (blockedFloor.length > 0) wfJitUnlockApprovedFloor(floorSet, blockedFloor, opts);

  const explicitAdd = Array.isArray(opts.addTplIds) ? opts.addTplIds : [];
  const unknownErr = wfJitFindUnknownExplicitAdd(explicitAdd, brickMap);
  if (unknownErr) return unknownErr;

  const inferred = inferRequirementBrickAdditions(opts.requirementText || '', brickMap);
  const { removeSet, mergedChain } = wfJitMergeMutatedChain(base, floorSet, reqRemove, explicitAdd, inferred);
  const { baseTplSet, originByTpl } = wfJitResolveOriginByTpl(root, base, mergedChain, floorSet);
  const tip = opts.requirementText ? `按新需求微调：${String(opts.requirementText).slice(0, 80)}` : '节点私有派生工作流';
  const built = composeBrickChainToPack(brickMap, mergedChain, {
    id: `jit-${componentNode.id}-r${(base.revision || 1) + 1}`,
    name: `${base.baseMacroName || componentNode.title} · 派生工作流`,
    group: '节点派生工作流', tip, floorSet, originByTpl
  });
  if (!built.ok) return built;

  const updatedBinding = wfJitBuildMutatedBinding(
    root, componentNode, base, built.pack,
    { floorSet, mergedChain, baseTplSet, removeSet, explicitAdd, inferred, brickMap }, opts
  );
  if (opts.persist !== false) persistComponentBinding(root, componentNode.id, updatedBinding);
  return { ok: true, binding: updatedBinding };
}
