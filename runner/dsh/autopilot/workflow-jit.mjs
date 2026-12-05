// 预置工作流打底 + 节点级即时派生（JIT 选配器）：总控/Worker 权限硬隔离、底座只增不减锁、.deps 就绪度优先与一键沉淀工作流
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readSavedWorkbenchState } from '../../shared/workbench-state.mjs';
import {
  CORE_ATOMIC_BRICKS, composeBrickChainToPack, listAtomicBrickCatalog
} from './workflow-jit/catalog.mjs';
import {
  assignComponentWorkflowAuthorized, loadCandidateWorkflowMacros, persistComponentBinding
} from './workflow-jit/matcher.mjs';
import { mutateComponentWorkflowJitAuthorized } from './workflow-jit/mutator.mjs';

export {
  CORE_ATOMIC_BRICKS, composeBrickChainToPack, listAtomicBrickCatalog, loadCandidateWorkflowMacros
};

function wfJitMapMacroSummary(m) {
  return {
    id: m.id, name: m.name, group: m.group, tip: m.tip,
    tplIds: m.tplIds, mandatoryTplIds: m.mandatoryTplIds,
    depsReady: m.depsReady, missingDepsCount: m.missingDepsCount
  };
}

function wfJitMapBrickSummary(b) {
  return {
    tplId: b.tplId, category: b.category, title: b.title,
    mandatoryFloor: Boolean(b.mandatoryFloor), ready: Boolean(b.ready), repoSlug: b.repoSlug || ''
  };
}

export function buildJitBootstrapSummary(projectRoot) {
  const root = resolve(projectRoot || process.cwd());
  const saved = readSavedWorkbenchState(root);
  const { macros, brickMap } = loadCandidateWorkflowMacros(root);
  return {
    componentWorkflows: saved.componentWorkflows || {},
    macros: [...macros.values()].map(wfJitMapMacroSummary),
    bricks: [...brickMap.values()].map(wfJitMapBrickSummary)
  };
}

export function assignComponentWorkflow(projectRoot, componentNode, opts = {}) {
  const auth = assertPlannerAuthority(opts.actorRole);
  if (!auth.ok) return auth;
  return assignComponentWorkflowAuthorized(projectRoot, componentNode, opts);
}

function wfJitBuildNormalizedMacroPack(binding, safeId, macroName, macroMeta) {
  const keywords = String(macroMeta.keywords || binding.nodeTitle || '')
    .split(/[\s,，、/]+/).map((s) => s.trim()).filter((s) => s.length >= 2).slice(0, 8);
  const cleanNodes = binding.pack.nodes.map((n) => ({ ...n, jitOrigin: 'macro' }));
  const defaultTip = binding.lastRequirement
    ? `由节点「${binding.nodeTitle}」实战派生沉淀：${binding.lastRequirement}`
    : `由节点「${binding.nodeTitle}」一键沉淀的确定性预置工作流`;
  return {
    schemaVersion: '1.0', id: safeId, name: macroName,
    group: macroMeta.group || '项目沉淀工作流',
    tip: macroMeta.tip || defaultTip,
    mandatoryTplIds: binding.mandatoryFloorTplIds || ['tpl-anti-slop'],
    matchProfile: { domains: macroMeta.domains || ['custom'], keywords },
    deps: Array.isArray(binding.pack.deps) ? binding.pack.deps : [],
    nodes: cleanNodes, links: binding.pack.links || [], groups: []
  };
}

export function promoteComponentJitToMacro(projectRoot, nodeId, macroMeta = {}) {
  const auth = assertPlannerAuthority(macroMeta.actorRole || 'human');
  if (!auth.ok) return auth;
  const root = resolve(projectRoot || process.cwd());
  const saved = readSavedWorkbenchState(root);
  const binding = (saved.componentWorkflows || {})[nodeId];
  if (!binding || !binding.pack || !Array.isArray(binding.pack.nodes)) {
    return { ok: false, exitCode: 3, code: 'NO_COMPONENT_WORKFLOW', reason: `节点 ${nodeId} 尚未挂载可沉淀的工作流` };
  }
  const rawId = macroMeta.macroId || `macro-${nodeId}-${Date.now().toString(36).slice(-4)}`;
  const safeId = String(rawId).replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 56) || 'custom-macro';
  const macroName = String(macroMeta.name || `${binding.nodeTitle || nodeId}沉淀工作流`).trim();
  const normalizedPack = wfJitBuildNormalizedMacroPack(binding, safeId, macroName, macroMeta);

  let wfRelPath = null;
  if (macroMeta.writeToWorkflowsDir !== false) {
    mkdirSync(join(root, 'workflows'), { recursive: true });
    wfRelPath = `workflows/${safeId}.workflow.json`;
    writeFileSync(join(root, wfRelPath), JSON.stringify(normalizedPack, null, 2) + '\n', 'utf8');
  }
  const solidifiedBinding = {
    ...binding, mode: 'macro', baseMacroId: safeId, baseMacroName: macroName,
    addedTplIds: [], addedTitles: [], deltaCount: 0,
    reason: `已沉淀为全局可复用预置工作流「${macroName}」`,
    pack: normalizedPack, updatedAt: new Date().toISOString()
  };
  persistComponentBinding(root, nodeId, solidifiedBinding, normalizedPack);
  return { ok: true, macroId: safeId, macro: normalizedPack, filePath: wfRelPath, binding: solidifiedBinding };
}

/**
 * 校验工作流规划/变更调用方角色权限。
 * 拦截执行端 Worker 篡改验收工作流，仅放行总控或人工角色。
 */
export function assertPlannerAuthority(actorRole = 'super-agent') {
  const norm = String(actorRole || 'super-agent').trim().toLowerCase();
  if (norm === 'worker' || norm === 'executor' || norm === 'coder') {
    return {
      ok: false, exitCode: 2, code: 'WORKER_CANNOT_MUTATE_WORKFLOW',
      reason: '权限隔离拦截：执行端 Worker 仅可按锁定工作流过关，无权选配、篡改或删减验收工作流（仅限总控 Super Agent 或人工操作）'
    };
  }
  return { ok: true, role: norm === 'human' || norm === 'owner' ? 'human' : 'super-agent' };
}

export function mutateComponentWorkflowJit(projectRoot, componentNode, opts = {}) {
  const auth = assertPlannerAuthority(opts.actorRole);
  if (!auth.ok) return auth;
  return mutateComponentWorkflowJitAuthorized(projectRoot, componentNode, auth, opts);
}
