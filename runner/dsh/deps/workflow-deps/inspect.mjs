// 工作流依赖盘面探针、共享池摘要与已知工作流批量巡检
import { existsSync, readdirSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';
import { readJsonStrict } from '../../../../skill/io.mjs';
import { normalizeSlashes } from '../win-paths.mjs';
import {
  parseFlexibleDepsManifest, readSharedRefreshStamp, scanSharedPoolDiskInventory, verifyInstalledNpmPackage
} from '../shared-pool-installer.mjs';
import {
  BUILTIN_CATALOG_PACK_SPECS, DG_ROOT, buildProvisionAgentPrompt, findExecutableInDirs,
  getSharedWorkflowDepsPaths, getWorkflowDepsPaths, isNonEmptyRepoDir, isNpmLibItem,
  normalizeDepVer, resolveWorkflowDepItems, sanitizeId, versionsMatch
} from './items.mjs';

function checkVerifyPathExists(root, relPath) {
  if (!relPath) return true;
  const abs = resolve(root, relPath);
  return existsSync(abs) || existsSync(`${abs}.bat`) || existsSync(`${abs}.cmd`) || existsSync(`${abs}.exe`);
}

function isManifestRecValid(rec, sharedRec, root, ignoreSharedPool) {
  if (!rec || rec.ready !== true || rec.versionMismatch === true || rec.status === 'missing-on-disk') return false;
  if (rec.verifyPath && !checkVerifyPathExists(root, rec.verifyPath)) return false;
  if (rec.sharedPool === true) {
    if (ignoreSharedPool) return false;
    if (sharedRec && (sharedRec.ready === false || sharedRec.versionMismatch === true || sharedRec.status === 'missing-on-disk')) return false;
    if (sharedRec && sharedRec.verifyPath && !checkVerifyPathExists(root, sharedRec.verifyPath)) return false;
  }
  return true;
}

export function wfdLoadParsedManifest(manifestPath) {
  if (!existsSync(manifestPath)) return { entriesById: {}, lookup: () => null };
  const res = readJsonStrict(manifestPath);
  return res.ok && res.value ? parseFlexibleDepsManifest(res.value) : { entriesById: {}, lookup: () => null };
}

function wfdHasRecordVersionMismatch(rec, wantVer) {
  if (!rec) return false;
  if (rec.versionMismatch) return true;
  return Boolean(rec.detectedVersion && !versionsMatch(wantVer, rec.detectedVersion));
}

function wfdResolveBinCandidate(it, diskRec, ctx) {
  const inWf = findExecutableInDirs(it.bin, ctx.localBins, ctx.platform);
  if (inWf) return { resolvedVia: 'workflow-deps', resolvedPath: normalizeSlashes(inWf), detectedOverride: null };
  const inShared = ctx.ignoreSharedPool ? null : findExecutableInDirs(it.bin, ctx.sharedBins, ctx.platform);
  if (inShared) return { resolvedVia: 'shared-deps', resolvedPath: normalizeSlashes(inShared), detectedOverride: null };
  if (diskRec && versionsMatch(it.version, diskRec.version)) {
    return {
      resolvedVia: 'shared-deps',
      resolvedPath: diskRec.relBin,
      detectedOverride: diskRec.version ? normalizeDepVer(diskRec.version) : null
    };
  }
  if (it.allowHostEnv) {
    const inHost = findExecutableInDirs(it.bin, ctx.hostBins, ctx.platform);
    if (inHost) return { resolvedVia: 'host-env', resolvedPath: normalizeSlashes(inHost), detectedOverride: null };
  }
  return null;
}

function wfdResolveRepoCandidate(it, repoShort, ctx) {
  const repoCloneDir = join(ctx.paths.reposDir, sanitizeId(it.id));
  if (isNonEmptyRepoDir(repoCloneDir)) {
    return { resolvedVia: 'workflow-repo', resolvedPath: normalizeSlashes(repoCloneDir) };
  }
  if (ctx.ignoreSharedPool) return null;
  const sharedRepoDir = join(ctx.shared.reposDir, sanitizeId(repoShort || it.id));
  if (isNonEmptyRepoDir(sharedRepoDir)) {
    return { resolvedVia: 'shared-repo', resolvedPath: normalizeSlashes(sharedRepoDir) };
  }
  const altSharedRepoDir = join(ctx.shared.reposDir, sanitizeId(it.id));
  if (isNonEmptyRepoDir(altSharedRepoDir)) {
    return { resolvedVia: 'shared-repo', resolvedPath: normalizeSlashes(altSharedRepoDir) };
  }
  return null;
}

function wfdResolvePrimaryDepMatch(it, rec, sharedRec, npmCheck, allowSharedNpm, diskRec, ctx) {
  if (isNpmLibItem(it) && npmCheck.ok && allowSharedNpm && versionsMatch(it.version, npmCheck.version)) {
    return {
      resolvedVia: npmCheck.scope === 'shared' ? 'shared-npm' : 'workflow-npm',
      resolvedPath: npmCheck.relPkgJson,
      detectedOverride: npmCheck.version
    };
  }
  const recVer = rec?.detectedVersion || rec?.version || sharedRec?.version;
  if (isManifestRecValid(rec, sharedRec, ctx.root, ctx.ignoreSharedPool) && versionsMatch(it.version, recVer)) {
    const fallbackDir = rec.sharedPool ? ctx.shared.relDir : ctx.paths.relDir;
    return {
      resolvedVia: rec.sharedPool ? 'workflow-shared-manifest' : 'workflow-manifest',
      resolvedPath: rec.verifyPath || rec.entry || rec.bin || sharedRec?.bin || fallbackDir,
      detectedOverride: null
    };
  }
  const sharedVer = sharedRec?.detectedVersion || sharedRec?.version;
  if (!ctx.ignoreSharedPool && isManifestRecValid(sharedRec, null, ctx.root, false) && versionsMatch(it.version, sharedVer)) {
    return {
      resolvedVia: 'shared-manifest',
      resolvedPath: sharedRec.verifyPath || sharedRec.entry || sharedRec.bin || ctx.shared.relDir,
      detectedOverride: null
    };
  }
  if (it.bin) return wfdResolveBinCandidate(it, diskRec, ctx);
  return null;
}

function wfdResolveUnmismatchedDep(it, repoShort, rec, sharedRec, npmCheck, allowSharedNpm, diskRec, ctx) {
  const primary = wfdResolvePrimaryDepMatch(it, rec, sharedRec, npmCheck, allowSharedNpm, diskRec, ctx);
  if (primary) return primary;
  if (it.pkg && npmCheck.ok && allowSharedNpm && versionsMatch(it.version, npmCheck.version)) {
    return {
      resolvedVia: npmCheck.scope === 'shared' ? 'shared-npm' : 'workflow-npm',
      resolvedPath: npmCheck.relPkgJson,
      detectedOverride: null
    };
  }
  if (!it.bin && !isNpmLibItem(it)) {
    const repoHit = wfdResolveRepoCandidate(it, repoShort, ctx);
    if (repoHit) return { ...repoHit, detectedOverride: null };
  }
  return null;
}

function wfdInspectSingleDepItem(it, ctx) {
  const repoShort = it.repo ? it.repo.split('/').pop() : '';
  const matchKeys = [it.id, it.pkg, it.bin, it.repo, repoShort].filter(Boolean);
  const rec = ctx.wfManifest.lookup(matchKeys);
  const sharedRec = ctx.sharedManifest.lookup(matchKeys);
  const npmCheck = it.pkg ? verifyInstalledNpmPackage(ctx.root, it.pkg, ctx.packId) : { ok: false };
  const allowSharedNpm = !(ctx.ignoreSharedPool && npmCheck.scope === 'shared');
  const diskRec = isNpmLibItem(it) ? null : ctx.sharedDisk.lookup(matchKeys);
  const explicitMismatch = wfdHasRecordVersionMismatch(rec, it.version) || wfdHasRecordVersionMismatch(sharedRec, it.version);

  const npmVerHint = npmCheck.ok && allowSharedNpm ? npmCheck.version : '';
  let detectedVersion = normalizeDepVer(
    npmVerHint || rec?.detectedVersion || sharedRec?.detectedVersion || rec?.version || sharedRec?.version || diskRec?.version || ''
  );
  let resolvedVia = null;
  let resolvedPath = null;

  if (!explicitMismatch) {
    const hit = wfdResolveUnmismatchedDep(it, repoShort, rec, sharedRec, npmCheck, allowSharedNpm, diskRec, ctx);
    if (hit) {
      resolvedVia = hit.resolvedVia;
      resolvedPath = hit.resolvedPath;
      if (hit.detectedOverride !== null) detectedVersion = hit.detectedOverride;
    }
  }

  const ready = Boolean(resolvedVia);
  let status = 'missing';
  if (ready) status = 'ready';
  else if (explicitMismatch) status = 'version-mismatch';
  return { ...it, ready, status, detectedVersion, resolvedVia, resolvedPath };
}

export function inspectWorkflowDeps(projectRoot, pack, opts = {}) {
  const platform = opts.platform || process.platform;
  const env = opts.env || process.env;
  const root = resolve(projectRoot || process.cwd());
  const packId = (pack && pack.id) || 'default';
  const paths = getWorkflowDepsPaths(root, packId, platform);
  const shared = getSharedWorkflowDepsPaths(root, platform);
  const ignoreSharedPool = opts.ignoreSharedPool === true;

  const wfManifest = wfdLoadParsedManifest(paths.manifestPath);
  const sharedManifest = wfdLoadParsedManifest(shared.manifestPath);
  const sharedDisk = ignoreSharedPool ? { exists: false, tools: [], lookup: () => null } : scanSharedPoolDiskInventory(root, platform);
  const refreshStamp = readSharedRefreshStamp(root);

  const pathSep = platform === 'win32' ? ';' : delimiter;
  const rawPath = String(env.PATH ?? env.Path ?? env.path ?? '');
  const ctx = {
    root, packId, platform, paths, shared, ignoreSharedPool, wfManifest, sharedManifest, sharedDisk,
    localBins: [paths.binDir, paths.npmBinDir, paths.venvBinDir],
    sharedBins: [shared.binDir, shared.npmBinDir, shared.venvBinDir],
    hostBins: [join(root, 'node_modules', '.bin'), join(DG_ROOT, 'node_modules', '.bin'), ...rawPath.split(pathSep).filter(Boolean)]
  };

  const items = resolveWorkflowDepItems(root, pack).map((it) => wfdInspectSingleDepItem(it, ctx));
  const missing = items.filter((x) => !x.ready);
  return {
    packId, packName: (pack && pack.name) || packId, depsDir: paths.relDir, sharedDepsDir: shared.relDir,
    ready: missing.length === 0, total: items.length, readyCount: items.length - missing.length,
    missingCount: missing.length, items, missing, refreshStamp,
    agentPrompt: buildProvisionAgentPrompt(pack, paths.relDir, shared.relDir, missing)
  };
}

function wfdMergeDiskReadyItems(diskTools, parsed, byId) {
  for (const t of diskTools) {
    const known = parsed.lookup([t.id]);
    if (known && (known.versionMismatch || known.status === 'pending')) continue;
    const k = t.id.toLowerCase();
    if (!byId.has(k)) byId.set(k, { id: t.id, version: t.version || '', bin: t.relBin, source: 'shared-disk' });
    else if (!byId.get(k).version && t.version) byId.get(k).version = t.version;
  }
}

function wfdFormatSharedSummaryLabel(readyItems) {
  if (readyItems.length === 0) return '';
  const labels = readyItems.map((x) => {
    const cap = x.id.charAt(0).toUpperCase() + x.id.slice(1);
    return x.version ? `${cap} ${x.version}` : cap;
  });
  return labels.length <= 2 ? `${labels.join('、')} 已就绪` : `${labels.slice(0, 2).join('、')} 等 ${labels.length} 项已就绪`;
}

export function summarizeSharedPoolStatus(projectRoot, opts = {}) {
  const root = resolve(projectRoot || process.cwd());
  const platform = opts.platform || process.platform;
  const shared = getSharedWorkflowDepsPaths(root, platform);
  const parsed = wfdLoadParsedManifest(shared.manifestPath);
  const disk = scanSharedPoolDiskInventory(root, platform);
  const byId = new Map();
  for (const rec of Object.values(parsed.entriesById)) {
    if (!rec.ready || rec.versionMismatch) continue;
    byId.set(rec.id.toLowerCase(), {
      id: rec.id, version: rec.detectedVersion || rec.version || '',
      bin: rec.bin || rec.entry || `workflows/.deps/_shared/.bin/${rec.id}`, source: 'shared-manifest'
    });
  }
  wfdMergeDiskReadyItems(disk.tools, parsed, byId);
  const readyItems = [...byId.values()];
  return {
    sharedDepsDir: shared.relDir,
    readyCount: readyItems.length,
    readyItems,
    summaryLabel: wfdFormatSharedSummaryLabel(readyItems)
  };
}

export function inspectAllKnownWorkflowPacks(projectRoot, extraPacks = {}, opts = {}) {
  const root = resolve(projectRoot || process.cwd());
  const mergedPacks = { ...BUILTIN_CATALOG_PACK_SPECS };
  for (const base of [DG_ROOT, root]) {
    const wfDir = join(base, 'workflows');
    if (!existsSync(wfDir)) continue;
    try {
      for (const f of readdirSync(wfDir).filter((x) => x.endsWith('.workflow.json'))) {
        const r = readJsonStrict(join(wfDir, f));
        if (r.ok && r.value && r.value.id && Array.isArray(r.value.nodes)) mergedPacks[r.value.id] = r.value;
      }
    } catch (err) { void err; }
  }
  const wbState = join(root, '.donegate', 'workbench-state.json');
  if (existsSync(wbState)) {
    const st = readJsonStrict(wbState);
    if (st.ok && st.value?.customPacks && typeof st.value.customPacks === 'object') {
      Object.assign(mergedPacks, st.value.customPacks);
    }
  }
  if (extraPacks && typeof extraPacks === 'object') Object.assign(mergedPacks, extraPacks);
  const reports = {};
  for (const [id, pk] of Object.entries(mergedPacks)) {
    if (pk && typeof pk === 'object') reports[id] = inspectWorkflowDeps(root, pk, opts);
  }
  return {
    refreshStamp: readSharedRefreshStamp(root),
    sharedPool: summarizeSharedPoolStatus(root, opts),
    reports
  };
}

function wfdFindNamedWorkflowPack(root, wfId, opts) {
  const wfJson = join(root, 'workflows', `${sanitizeId(wfId)}.workflow.json`);
  if (existsSync(wfJson)) {
    const parsed = readJsonStrict(wfJson);
    if (parsed.ok && parsed.value) return parsed.value;
  }
  const wbState = join(root, '.donegate', 'workbench-state.json');
  if (existsSync(wbState)) {
    const st = readJsonStrict(wbState);
    const customPack = st.ok && st.value?.customPacks?.[wfId];
    if (customPack) return customPack;
  }
  if (opts.useCatalogSpec === true && BUILTIN_CATALOG_PACK_SPECS[wfId]) {
    return BUILTIN_CATALOG_PACK_SPECS[wfId];
  }
  return null;
}

function wfdBuildSyntheticDepItem(id, wfInstalled, sharedInstalled, diskTools) {
  const rec = wfInstalled[id] || sharedInstalled[id] || diskTools.find((t) => t.id === id) || {};
  const isLib = rec.kind === 'npm-lib' || (rec.pkg && !rec.bin);
  const rawBin = rec.bin || rec.canonicalRelBin || '';
  let binName = '';
  if (!isLib) {
    const binTail = rawBin ? normalizeSlashes(rawBin).replace(/\.(?:exe|cmd|bat|com|ps1|sh)$/i, '').split('/').pop() : id;
    binName = binTail || id;
  }
  return {
    id, title: rec.label || id, version: rec.version || '',
    kind: rec.kind || (isLib ? 'npm-lib' : 'archive-bin'),
    pkg: rec.pkg || '', bin: binName, repo: rec.repo || '', allowHostEnv: false
  };
}

export function readWorkflowDepsStatus(projectRoot, workflowOrPack = null, opts = {}) {
  const root = resolve(projectRoot || process.cwd());
  if (workflowOrPack && typeof workflowOrPack === 'object') {
    return inspectWorkflowDeps(root, workflowOrPack, opts);
  }
  const wfId = String(workflowOrPack || '_shared').trim() || '_shared';
  if (wfId !== '_shared') {
    const namedPack = wfdFindNamedWorkflowPack(root, wfId, opts);
    if (namedPack) return inspectWorkflowDeps(root, namedPack, opts);
  }
  const paths = getWorkflowDepsPaths(root, wfId, opts.platform);
  const shared = getSharedWorkflowDepsPaths(root, opts.platform);
  const wfInstalled = wfdLoadParsedManifest(paths.manifestPath).entriesById;
  const sharedInstalled = wfdLoadParsedManifest(shared.manifestPath).entriesById;
  const ignoreShared = opts.ignoreSharedPool === true;
  const disk = ignoreShared ? { tools: [] } : scanSharedPoolDiskInventory(root, opts.platform);
  const sharedIds = ignoreShared ? [] : [...Object.keys(sharedInstalled), ...disk.tools.map((t) => t.id)];
  const allIds = [...new Set([...Object.keys(wfInstalled), ...sharedIds])];
  if (allIds.length === 0 && BUILTIN_CATALOG_PACK_SPECS[wfId]) {
    return inspectWorkflowDeps(root, BUILTIN_CATALOG_PACK_SPECS[wfId], opts);
  }
  const syntheticDeps = allIds.map((id) => wfdBuildSyntheticDepItem(id, wfInstalled, sharedInstalled, disk.tools));
  return inspectWorkflowDeps(root, { id: wfId, name: wfId, deps: syntheticDeps, nodes: [] }, opts);
}
