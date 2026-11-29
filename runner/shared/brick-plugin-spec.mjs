// L0 开源工具自包含插件发现、工作流端口数据流总线与 capabilities.json 声明式断言原语（Spec v1.2，<= 185 行）
import { existsSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { readJsonStrict } from '../../skill/io.mjs';

export const LOCAL_BRICK_DIRS = Object.freeze(['workflows/bricks', '.donegate/bricks']);

function bpsNormSlash(p) {
  return String(p || '').replace(/\\/g, '/');
}

function bpsReadNestedField(obj, dotPath) {
  if (!obj || typeof obj !== 'object' || !dotPath) return undefined;
  let cur = obj;
  for (const k of String(dotPath).split('.').filter(Boolean)) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = cur[k];
  }
  return cur;
}

function bpsBuildPluginDescriptor(rootAbs, baseRel, tool, dirAbs) {
  const capPath = join(dirAbs, 'capabilities.json');
  const adpPath = join(dirAbs, 'adapter.mjs');
  if (!existsSync(capPath) || !existsSync(adpPath)) return null;
  const capRes = readJsonStrict(capPath);
  const doc = capRes.ok && capRes.value && typeof capRes.value === 'object' ? capRes.value : null;
  if (!doc || (baseRel === 'bricks' && doc.localPlugin !== true)) return null;
  const resolvedTool = doc.tool || tool;
  const stage = Number(doc.stage) || 4;
  return {
    tool: resolvedTool,
    registryId: doc.registryId || `${resolvedTool}@stage${stage}`,
    stage,
    role: doc.role === 'hard' ? 'hard' : 'soft',
    entryAbs: adpPath,
    entryRel: bpsNormSlash(relative(rootAbs, adpPath)),
    brickDirRel: bpsNormSlash(relative(rootAbs, dirAbs)) + '/',
    capPath,
    capDoc: doc
  };
}

function bpsScanSinglePluginBase(rootAbs, baseRel, seen, out) {
  const baseAbs = join(rootAbs, baseRel);
  if (!existsSync(baseAbs)) return;
  for (const ent of readdirSync(baseAbs, { withFileTypes: true })) {
    if (!ent.isDirectory() || seen.has(ent.name)) continue;
    const desc = bpsBuildPluginDescriptor(rootAbs, baseRel, ent.name, join(baseAbs, ent.name));
    if (!desc) continue;
    seen.add(ent.name);
    out.push(desc);
  }
}

export function discoverLocalBrickPlugins(projectRoot) {
  if (!projectRoot) return [];
  const rootAbs = resolve(projectRoot);
  const seen = new Set();
  const out = [];
  for (const rel of [...LOCAL_BRICK_DIRS, 'bricks']) {
    bpsScanSinglePluginBase(rootAbs, rel, seen, out);
  }
  return out;
}

export function loadBrickCapabilitiesDoc(projectRoot, dgRoot, tool) {
  const localHit = discoverLocalBrickPlugins(projectRoot).find((p) => p.tool === tool);
  if (localHit) return localHit.capDoc;
  for (const base of [projectRoot ? resolve(projectRoot) : '', dgRoot ? resolve(dgRoot) : '']) {
    if (!base) continue;
    const r = readJsonStrict(join(base, 'bricks', tool, 'capabilities.json'));
    if (r.ok && r.value) return r.value;
  }
  return null;
}

function bpsResolveAssertRule(obsItem, nodeConfig) {
  if (obsItem.assert && typeof obsItem.assert === 'object') return obsItem.assert;
  if (typeof obsItem.assert === 'string' && obsItem.assert.trim()) {
    return { op: obsItem.assert.trim(), max: obsItem.max ?? nodeConfig?.max, min: obsItem.min ?? nodeConfig?.min, equals: obsItem.equals };
  }
  const firstOp = (obsItem.enforce === true || obsItem.wired === true) && Array.isArray(obsItem.assertableAs) ? obsItem.assertableAs[0] : '';
  if (!firstOp || firstOp === 'manual') return null;
  return { op: firstOp, max: obsItem.max ?? nodeConfig?.max ?? 0, min: obsItem.min ?? nodeConfig?.min ?? 1, equals: obsItem.equals };
}

const BPS_ASSERT_HANDLERS = {
  zero: (id, val) => (Number(val) === 0 ? null : `${id}=${val}（要求为 0）`),
  empty: (id, val) => {
    const len = (Array.isArray(val) || typeof val === 'string') ? val.length : (val ? 1 : 0);
    return len === 0 ? null : `${id} 非空（长度 ${len}，要求为空）`;
  },
  'non-empty': (id, val) => {
    const ok = Array.isArray(val) ? val.length > 0 : (typeof val === 'number' ? val > 0 : Boolean(val));
    return ok ? null : `${id} 为空或为 0（要求非空产物/观测）`;
  },
  max: (id, val, rule) => {
    const cap = Number(rule.value ?? rule.max ?? 0);
    return Number(val) <= cap ? null : `${id}=${val} 超出上限 ${cap}`;
  },
  min: (id, val, rule) => {
    const floor = Number(rule.value ?? rule.min ?? 1);
    return Number(val) >= floor ? null : `${id}=${val} 低于下限 ${floor}`;
  },
  equals: (id, val, rule) => {
    const target = rule.value !== undefined ? rule.value : rule.equals;
    return val === target ? null : `${id}=${JSON.stringify(val)} 不等于期望值 ${JSON.stringify(target)}`;
  }
};

export function evaluateDeclarativeObservables(capDoc, observation, nodeConfig = {}) {
  const list = Array.isArray(capDoc?.observables) ? capDoc.observables : [];
  if (!list.length || !observation || typeof observation !== 'object') return { handled: false, exitCode: 0, detail: '' };
  let evaluatedCount = 0;
  const failedItems = [];
  for (const item of list) {
    const rule = item && typeof item === 'object' ? bpsResolveAssertRule(item, nodeConfig) : null;
    const fn = rule ? BPS_ASSERT_HANDLERS[String(rule.op || '')] : null;
    if (!fn) continue;
    evaluatedCount++;
    const err = fn(item.id || item.from, bpsReadNestedField(observation, item.from || item.id), rule);
    if (err) failedItems.push(err);
  }
  if (evaluatedCount === 0) return { handled: false, exitCode: 0, detail: '' };
  return failedItems.length > 0
    ? { handled: true, exitCode: 1, detail: `声明式观测未达标：${failedItems.join('；')}` }
    : { handled: true, exitCode: 0, detail: `全部 ${evaluatedCount} 项声明式观测断言通过` };
}

export function collectNodeOutputPortPayload(workCwd, node, tool) {
  if (!tool) return null;
  const adpDir = join(resolve(workCwd), '.donegate', 'adapters', tool);
  const claimRes = readJsonStrict(join(adpDir, 'claim.json'));
  const obsRes = readJsonStrict(join(adpDir, 'observation.json'));
  const rawArts = Array.isArray(claimRes.value?.artifacts) ? claimRes.value.artifacts : [];
  const dataArts = rawArts.filter((a) => a?.path && a.kind !== 'git-anchor').map((a) => ({
    path: bpsNormSlash(a.path), absPath: resolve(workCwd, a.path), kind: a.kind || `${tool}-artifact`, sha256: a.sha256 || '', bytes: a.bytes || 0
  }));
  const byOutSlot = {};
  for (const o of (Array.isArray(node?.outputs) ? node.outputs : [])) {
    if (o?.id) byOutSlot[o.id] = dataArts;
  }
  return {
    nodeId: node?.id || tool, tool, artifacts: dataArts, byOutSlot,
    obsPath: existsSync(join(adpDir, 'observation.json')) ? `.donegate/adapters/${tool}/observation.json` : null,
    observation: obsRes.ok ? obsRes.value : null
  };
}

function bpsAppendLinkArtifacts(lk, up, inSlots, digestParts) {
  const toKey = lk.toSlot || 'default';
  const matched = (lk.fromSlot && up.byOutSlot?.[lk.fromSlot]?.length) ? up.byOutSlot[lk.fromSlot] : up.artifacts;
  const tagged = (matched || []).map((a) => ({ ...a, fromNode: lk.fromNode, fromSlot: lk.fromSlot || '', tool: up.tool }));
  if (!inSlots[toKey]) inSlots[toKey] = [];
  inSlots[toKey].push(...tagged);
  inSlots._all.push(...tagged);
  for (const t of tagged) digestParts.push(`${toKey}:${t.path}:${t.sha256}`);
}

export function buildDownstreamPortEnv(targetNode, links, nodeOutputsMap) {
  if (!targetNode?.id || !(nodeOutputsMap instanceof Map) || nodeOutputsMap.size === 0) {
    return { hasUpstream: false, inSlots: {}, upstreamObs: {}, digestKey: '' };
  }
  const incoming = (Array.isArray(links) ? links : []).filter((l) => l && l.toNode === targetNode.id && l.fromNode !== targetNode.id);
  const inSlots = { _all: [] };
  const upstreamObs = {};
  const digestParts = [];
  for (const lk of incoming) {
    const up = nodeOutputsMap.get(lk.fromNode);
    if (!up) continue;
    bpsAppendLinkArtifacts(lk, up, inSlots, digestParts);
    if (up.observation) upstreamObs[lk.fromNode] = { tool: up.tool, obsPath: up.obsPath, observation: up.observation };
  }
  const hasUpstream = inSlots._all.length > 0 || Object.keys(upstreamObs).length > 0;
  return { hasUpstream, inSlots, upstreamObs, digestKey: digestParts.sort().join('|') };
}
