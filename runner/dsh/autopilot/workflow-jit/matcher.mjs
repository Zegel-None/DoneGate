// JIT 预置工作流加载、组件语义打分匹配、需求增量推断与组件绑定落盘
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readJsonStrict } from '../../../../skill/io.mjs';
import { readSavedWorkbenchState } from '../../../shared/workbench-state.mjs';
import { inspectWorkflowDeps } from '../../deps/index.mjs';
import { BUILTIN_MACRO_DEFS, DG_ROOT, composeBrickChainToPack, listAtomicBrickCatalog } from './catalog.mjs';

function wfJitReadWorkflowDirPacks(wfDir, target) {
  if (!existsSync(wfDir)) return;
  try {
    const files = readdirSync(wfDir).filter((x) => x.endsWith('.workflow.json'));
    for (const f of files) {
      const r = readJsonStrict(join(wfDir, f));
      if (r.ok && r.value?.id && Array.isArray(r.value.nodes)) {
        target[r.value.id] = r.value;
      }
    }
  } catch (err) {
    void err;
  }
}

function wfJitRegisterExtraMacro(root, id, pk, macros) {
  if (!pk || !Array.isArray(pk.nodes) || pk.nodes.length === 0) return;
  const tplIds = pk.nodes.map((n) => n.tplId).filter(Boolean);
  const dep = inspectWorkflowDeps(root, pk);
  const mandatoryTplIds = Array.isArray(pk.mandatoryTplIds) && pk.mandatoryTplIds.length
    ? pk.mandatoryTplIds
    : ['tpl-anti-slop'];
  macros.set(id, {
    ...pk, tplIds, mandatoryTplIds,
    matchProfile: pk.matchProfile || {},
    depsReady: dep.ready, missingDepsCount: dep.missingCount, missingDeps: dep.missing
  });
}

export function loadCandidateWorkflowMacros(projectRoot) {
  const root = resolve(projectRoot || process.cwd());
  const brickMap = listAtomicBrickCatalog(root);
  const macros = new Map();
  for (const def of BUILTIN_MACRO_DEFS) {
    const floorSet = new Set(['tpl-anti-slop', ...(def.mandatoryTplIds || [])].filter((id) => brickMap.has(id)));
    const built = composeBrickChainToPack(brickMap, def.tplIds, {
      id: def.id, name: def.name, group: def.group, floorSet, matchProfile: def.matchProfile
    });
    if (built.ok) {
      const dep = inspectWorkflowDeps(root, built.pack);
      macros.set(def.id, {
        ...built.pack, tplIds: def.tplIds, depsReady: dep.ready,
        missingDepsCount: dep.missingCount, missingDeps: dep.missing
      });
    }
  }
  const saved = readSavedWorkbenchState(root);
  const extraPacks = { ...saved.customPacks };
  for (const base of [DG_ROOT, root]) {
    wfJitReadWorkflowDirPacks(join(base, 'workflows'), extraPacks);
  }
  for (const [id, pk] of Object.entries(extraPacks)) {
    wfJitRegisterExtraMacro(root, id, pk, macros);
  }
  return { macros, brickMap };
}

function extractComponentSignals(node) {
  const hay = [
    node.title || '', node.tip || '',
    ...(node.scopePaths || []),
    ...((node.modules || []).flatMap((m) => [m.name || '', m.role || '', m.path || '']))
  ].join(' ').toLowerCase();
  const paths = [...(node.scopePaths || []), ...((node.modules || []).map((m) => String(m.path || '').toLowerCase()))];
  const roles = new Set((node.modules || []).map((m) => m.role));
  return { hay, paths, roles };
}

export function inferRequirementBrickAdditions(reqText, brickMap) {
  const q = String(reqText || '').toLowerCase();
  const prepend = [];
  const append = [];
  const reasons = [];
  if (/公式|解析|语法|规格|复杂规则|重构|边界|schema|spec|表达式/.test(q) && brickMap.has('tpl-openspec')) {
    prepend.push('tpl-openspec');
    reasons.push('前置追加 OpenSpec 规格审校（核验新公式/规则边界）');
  }
  if (/文案|润色|提示语|说明|报告|去ai味|话术/.test(q) && brickMap.has('tpl-deai-polish')) {
    prepend.push('tpl-deai-polish');
    reasons.push('追加去 AI 味文案润色套件');
  }
  if (/联网|汇率|api|密钥|token|支付|鉴权|口令|webhook|外部接口|请求/.test(q)) {
    if (brickMap.has('tpl-gitleaks')) { append.push('tpl-gitleaks'); reasons.push('追加 Gitleaks 密钥防泄漏扫描'); }
    if (brickMap.has('tpl-router-rule')) { append.push('tpl-router-rule'); reasons.push('追加 0/1/2/3 条件分支承接断网离线桩降级'); }
  }
  if (/界面|ui|按钮|弹窗|跳转|交互|点击|前端|样式|表单|键盘/.test(q) && brickMap.has('tpl-playwright')) {
    append.push('tpl-playwright');
    reasons.push('追加 Playwright 网页真实点击联调');
  }
  if (/精度|浮点|变异|金融|复式|账本|算价|科学计算|核心算法/.test(q)) {
    const stryker = brickMap.get('tpl-adp-stryker');
    const biome = brickMap.get('tpl-biome-knip');
    if (stryker && stryker.ready) {
      append.push('tpl-adp-stryker');
      reasons.push('追加本地已就绪 Stryker 变异测试节点');
    } else if (biome) {
      append.push('tpl-biome-knip');
      reasons.push('优先选用静态语法与死代码节点（避免未就绪重依赖卡顿）');
    }
  }
  if (/上线|迁移|删库|不可逆|生产发版|人工确认/.test(q) && brickMap.has('tpl-human-gate')) {
    append.push('tpl-human-gate');
    reasons.push('末尾追加人工审批闸门');
  }
  return { prepend, append, reasons };
}

export function persistComponentBinding(projectRoot, nodeId, binding, extraPackToSave = null) {
  const root = resolve(projectRoot);
  const st = readSavedWorkbenchState(root);
  st.componentWorkflows = { ...st.componentWorkflows, [nodeId]: binding };
  if (extraPackToSave && extraPackToSave.id) {
    st.customPacks = { ...st.customPacks, [extraPackToSave.id]: extraPackToSave };
  }
  st.updatedAt = new Date().toISOString();
  mkdirSync(join(root, '.donegate'), { recursive: true });
  writeFileSync(join(root, '.donegate', 'workbench-state.json'), JSON.stringify(st, null, 2) + '\n', 'utf8');
  return st;
}

function wfJitScoreDomainRoles(domains, roles) {
  let bonus = 0;
  if (domains.includes('ui') && roles.has('界面')) bonus += 26;
  if (domains.includes('api') && (roles.has('接口') || roles.has('安全'))) bonus += 26;
  if (domains.includes('core') && (roles.has('底座') || roles.has('工具') || roles.has('逻辑'))) bonus += 20;
  return bonus;
}

function wfJitScoreMacroMatch(macro, sig) {
  const mp = macro.matchProfile || {};
  let score = 0;
  for (const kw of (mp.keywords || [])) {
    if (sig.hay.includes(String(kw).toLowerCase())) score += 18;
  }
  for (const ext of (mp.exts || [])) {
    if (sig.paths.some((p) => p.endsWith(ext))) score += 14;
  }
  score += wfJitScoreDomainRoles(mp.domains || [], sig.roles);
  if (macro.depsReady) score += 22;
  return score;
}

function wfJitSelectBestMacro(macros, componentNode, opts) {
  if (opts.preferredMacroId && macros.has(opts.preferredMacroId)) {
    return { bestMacro: macros.get(opts.preferredMacroId), bestScore: 999 };
  }
  if (opts.preferScratchJit) return { bestMacro: null, bestScore: -1 };
  const sig = extractComponentSignals(componentNode);
  let bestMacro = null;
  let bestScore = -1;
  for (const m of macros.values()) {
    const score = wfJitScoreMacroMatch(m, sig);
    if (score > bestScore) {
      bestScore = score;
      bestMacro = m;
    }
  }
  return { bestMacro, bestScore };
}

function wfJitBuildSynthesizedBinding(root, brickMap, componentNode, existing, opts) {
  const sig = extractComponentSignals(componentNode);
  const inferred = inferRequirementBrickAdditions(sig.hay, brickMap);
  const readyPre = inferred.prepend.filter((id) => brickMap.get(id)?.ready);
  const readyApp = inferred.append.filter((id) => brickMap.get(id)?.ready);
  const chain = [...new Set([...readyPre, 'tpl-anti-slop', ...readyApp, 'tpl-router-rule'])].filter((id) => brickMap.has(id));
  const floorSet = new Set(['tpl-anti-slop']);
  const built = composeBrickChainToPack(brickMap, chain, {
    id: `jit-${componentNode.id}`,
    name: `「${componentNode.title}」现场直拼工作流`,
    floorSet
  });
  const dep = inspectWorkflowDeps(root, built.pack);
  return {
    nodeId: componentNode.id, nodeTitle: componentNode.title, mode: 'jit-synthesized',
    baseMacroId: null, baseMacroName: '现场直拼工作流', pinnedByHuman: Boolean(opts.pinnedByHuman),
    mandatoryFloorTplIds: [...floorSet], tplIds: chain, addedTplIds: chain.filter((x) => x !== 'tpl-anti-slop'),
    deltaCount: Math.max(0, chain.length - 1), depsReady: dep.ready, missingDepsCount: dep.missingCount, missingDeps: dep.missing,
    revision: (existing?.revision || 0) + 1,
    reason: '未命中高分预置工作流，总控已优先从本地就绪节点池现场直拼专属工作流',
    pack: built.pack, updatedAt: new Date().toISOString()
  };
}

function wfJitBuildMatchedMacroBinding(root, brickMap, bestMacro, bestScore, componentNode, existing, opts) {
  const tplIds = Array.isArray(bestMacro.tplIds) && bestMacro.tplIds.length
    ? bestMacro.tplIds
    : bestMacro.nodes.map((n) => n.tplId).filter(Boolean);
  const floorCandidates = ['tpl-anti-slop', ...(bestMacro.mandatoryTplIds || [])];
  const floorSet = new Set(floorCandidates.filter((id) => tplIds.includes(id) || id === 'tpl-anti-slop'));
  const chain = tplIds.includes('tpl-anti-slop') ? tplIds : ['tpl-anti-slop', ...tplIds];
  const built = composeBrickChainToPack(brickMap, chain, {
    id: bestMacro.id, name: bestMacro.name, group: bestMacro.group, floorSet, matchProfile: bestMacro.matchProfile
  });
  const packToUse = built.ok ? built.pack : bestMacro;
  const dep = inspectWorkflowDeps(root, packToUse);
  const reason = bestMacro.depsReady
    ? `匹配预置工作流「${bestMacro.name}」（环境依赖已就绪，0 规划延迟复用）`
    : `匹配预置工作流「${bestMacro.name}」（待补齐 ${dep.missingCount} 项依赖）`;
  return {
    nodeId: componentNode.id, nodeTitle: componentNode.title, mode: 'macro',
    baseMacroId: bestMacro.id, baseMacroName: bestMacro.name, score: bestScore,
    pinnedByHuman: Boolean(opts.pinnedByHuman), mandatoryFloorTplIds: [...floorSet],
    tplIds: chain, addedTplIds: [], deltaCount: 0,
    depsReady: dep.ready, missingDepsCount: dep.missingCount, missingDeps: dep.missing,
    revision: (existing?.revision || 0) + 1, reason,
    pack: packToUse, updatedAt: new Date().toISOString()
  };
}

export function assignComponentWorkflowAuthorized(projectRoot, componentNode, opts = {}) {
  const root = resolve(projectRoot || process.cwd());
  const { macros, brickMap } = loadCandidateWorkflowMacros(root);
  const saved = readSavedWorkbenchState(root);
  const existing = (saved.componentWorkflows || {})[componentNode.id];
  if (existing && existing.pinnedByHuman && !opts.forceReassign && !opts.preferredMacroId) {
    return { ok: true, skippedPinned: true, binding: existing };
  }

  const { bestMacro, bestScore } = wfJitSelectBestMacro(macros, componentNode, opts);
  const binding = (!bestMacro || bestScore < 15)
    ? wfJitBuildSynthesizedBinding(root, brickMap, componentNode, existing, opts)
    : wfJitBuildMatchedMacroBinding(root, brickMap, bestMacro, bestScore, componentNode, existing, opts);
  if (opts.persist !== false) persistComponentBinding(root, componentNode.id, binding);
  return { ok: true, binding };
}
