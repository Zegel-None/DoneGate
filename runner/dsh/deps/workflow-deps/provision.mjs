// 工作流依赖环境注入、npm 前缀安装与工单落盘置备
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { readJsonStrict } from '../../../../skill/io.mjs';
import {
  ensureSharedPoolSkeleton, parseFlexibleDepsManifest, refreshWorkflowDepsStamp,
  resolvePoolGradleUserHome, writeJsonAtomic, writeSharedPoolLaunchers
} from '../shared-pool-installer.mjs';
import {
  findExecutableInDirs, getSharedWorkflowDepsPaths, getWorkflowDepsPaths,
  isNpmCliItem, isNpmLibItem, normalizeDepVer, sanitizeId
} from './items.mjs';
import { inspectWorkflowDeps } from './inspect.mjs';

export function buildWorkflowDepEnv(projectRoot, packId, baseEnv = process.env, platform = process.platform) {
  const root = resolve(projectRoot);
  const paths = getWorkflowDepsPaths(root, packId, platform);
  const shared = getSharedWorkflowDepsPaths(root, platform);
  const extraBins = [
    paths.binDir, paths.npmBinDir, paths.venvBinDir,
    shared.binDir, shared.npmBinDir, shared.venvBinDir
  ].filter((d, idx, arr) => existsSync(d) && arr.indexOf(d) === idx);
  const pathSep = platform === 'win32' ? ';' : delimiter;
  const curPath = String(baseEnv.PATH ?? baseEnv.Path ?? baseEnv.path ?? '');
  const nextEnv = { ...baseEnv };
  delete nextEnv.Path;
  delete nextEnv.path;
  nextEnv.PATH = extraBins.length ? [...extraBins, curPath].filter(Boolean).join(pathSep) : curPath;
  nextEnv.DG_WORKFLOW_DEPS_DIR = paths.absDir;
  nextEnv.DG_SHARED_DEPS_DIR = shared.absDir;
  const sharedNodeMods = join(shared.absDir, 'npm', 'node_modules');
  if (existsSync(sharedNodeMods)) {
    nextEnv.NODE_PATH = nextEnv.NODE_PATH ? `${sharedNodeMods}${pathSep}${nextEnv.NODE_PATH}` : sharedNodeMods;
  }
  const hasGradle = existsSync(shared.gradleHomeDir) || Boolean(findExecutableInDirs('gradle', [paths.binDir, shared.binDir], platform));
  if (hasGradle) nextEnv.GRADLE_USER_HOME = resolvePoolGradleUserHome(root, baseEnv);
  return nextEnv;
}

function wfdSpawnNpmOnce(prefixDir, spec, cwd, platform, extraFlags = []) {
  const npmArgs = ['install', '--no-audit', '--no-fund', '--save-exact', ...extraFlags, '--prefix', prefixDir, spec];
  const cliCands = [
    join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    join(dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js')
  ];
  const npmCli = cliCands.find((p) => existsSync(p));
  if (npmCli) return spawnSync(process.execPath, [npmCli, ...npmArgs], { cwd, encoding: 'utf8', timeout: 180000, windowsHide: true });
  if (platform === 'win32') {
    const cmdLine = `"npm.cmd ${npmArgs.map((a) => `"${String(a).replace(/"/g, '')}"`).join(' ')}"`;
    return spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', cmdLine], { cwd, encoding: 'utf8', timeout: 180000, windowsVerbatimArguments: true, windowsHide: true });
  }
  return spawnSync('npm', npmArgs, { cwd, encoding: 'utf8', timeout: 180000 });
}

export function runNpmPrefixInstall(prefixDir, spec, cwd, platform = process.platform) {
  if (!/^[a-zA-Z0-9@/._-]+$/.test(String(spec || ''))) return { status: 2, error: new Error('非法包名规格') };
  mkdirSync(prefixDir, { recursive: true });
  const pjPath = join(prefixDir, 'package.json');
  if (!existsSync(pjPath)) writeJsonAtomic(pjPath, { name: 'donegate-pool-cell', private: true });
  const first = wfdSpawnNpmOnce(prefixDir, spec, cwd, platform, []);
  if (first.status !== 0 && /ERESOLVE|peer dep/i.test(`${first.stderr || ''}\n${first.stdout || ''}`)) {
    return wfdSpawnNpmOnce(prefixDir, spec, cwd, platform, ['--legacy-peer-deps']);
  }
  return first;
}

function wfdReadJsonDocOrEmpty(filePath) {
  return existsSync(filePath) ? (readJsonStrict(filePath).value || {}) : {};
}

function wfdApplyMarkedInstalledIds(markInstalledIds, itemById, useShared, now, installed, sharedInstalled) {
  if (!Array.isArray(markInstalledIds)) return;
  for (const rawId of markInstalledIds) {
    const id = String(rawId);
    const it = itemById.get(id);
    const metaVer = normalizeDepVer(it?.version || '');
    const sharedRec = { id };
    if (it?.kind) sharedRec.kind = it.kind;
    if (it?.pkg) sharedRec.pkg = it.pkg;
    Object.assign(sharedRec, {
      ready: true, status: 'ready', version: metaVer, detectedVersion: metaVer, updatedAt: now, source: 'agent-verified'
    });
    installed[id] = useShared ? { ...sharedRec, sharedPool: true, sharedManifest: '../_shared/manifest.json' } : sharedRec;
    if (useShared) sharedInstalled[id] = sharedRec;
  }
}

function wfdRunMissingNpmInstalls(root, missing, targetNpmPrefix, useShared, now, installed, sharedInstalled) {
  for (const m of missing) {
    if ((!isNpmLibItem(m) && !isNpmCliItem(m)) || !m.pkg) continue;
    const isCli = isNpmCliItem(m);
    const cellId = isCli ? sanitizeId(m.id) : '';
    const prefix = (useShared && isCli) ? join(dirname(targetNpmPrefix), 'npm-cells', cellId) : targetNpmPrefix;
    const spec = m.version ? `${m.pkg}@${normalizeDepVer(m.version)}` : m.pkg;
    const r = runNpmPrefixInstall(prefix, spec, root);
    if (r.status !== 0) continue;
    if (useShared && isCli && m.bin) {
      writeSharedPoolLaunchers(root, { id: m.id, binName: m.bin, npmBin: true, npmCellId: cellId });
    }
    const cleanVer = normalizeDepVer(m.version);
    const sharedRec = {
      id: m.id, kind: m.kind, pkg: m.pkg, ready: true, status: 'ready',
      version: cleanVer, detectedVersion: cleanVer, updatedAt: now,
      source: useShared ? 'shared-npm-prefix' : 'npm-prefix'
    };
    installed[m.id] = useShared ? { ...sharedRec, sharedPool: true, sharedManifest: '../_shared/manifest.json' } : sharedRec;
    if (useShared) sharedInstalled[m.id] = sharedRec;
  }
}

export function provisionWorkflowDeps(projectRoot, pack, opts = {}) {
  const root = resolve(projectRoot || process.cwd());
  const packId = (pack && pack.id) || 'default';
  const packName = (pack && pack.name) || packId;
  const paths = getWorkflowDepsPaths(root, packId);
  const shared = getSharedWorkflowDepsPaths(root);
  const useShared = opts.isolatedOnly !== true;
  const inspectOpts = opts.env ? { env: opts.env } : {};

  for (const d of [paths.binDir, paths.distsDir, join(paths.absDir, 'npm'), paths.reposDir]) {
    mkdirSync(d, { recursive: true });
  }
  const before = inspectWorkflowDeps(root, pack, inspectOpts);
  let cliRelPath = 'workflows/.deps/_shared/dg-deps-cli.mjs';
  if (useShared) {
    const needGradle = before.items.some((x) => x.id === 'gradle' || x.bin === 'gradle');
    cliRelPath = ensureSharedPoolSkeleton(root, { includeGradleHome: needGradle }).cliRelPath;
  }

  const curWfParsed = parseFlexibleDepsManifest(wfdReadJsonDocOrEmpty(paths.manifestPath));
  const installed = { ...curWfParsed.entriesById };
  const curSharedDoc = useShared ? wfdReadJsonDocOrEmpty(shared.manifestPath) : {};
  const curSharedParsed = parseFlexibleDepsManifest(curSharedDoc);
  const sharedInstalled = { ...curSharedParsed.entriesById };
  const itemById = new Map(before.items.map((x) => [x.id, x]));
  const now = new Date().toISOString();

  wfdApplyMarkedInstalledIds(opts.markInstalledIds, itemById, useShared, now, installed, sharedInstalled);
  if (opts.runNpm === true) {
    const targetNpmPrefix = useShared ? join(shared.absDir, 'npm') : join(paths.absDir, 'npm');
    wfdRunMissingNpmInstalls(root, before.missing, targetNpmPrefix, useShared, now, installed, sharedInstalled);
  }

  const wfLabel = curWfParsed.topLabel || packName;
  writeJsonAtomic(paths.planPath, {
    packId, packName, depsDir: paths.relDir, sharedDepsDir: shared.relDir, cliHelper: cliRelPath,
    generatedAt: now, items: before.items, agentPrompt: before.agentPrompt
  });
  writeJsonAtomic(paths.manifestPath, { packId, label: wfLabel, updatedAt: now, installed });
  let refreshStamp = null;
  if (useShared) {
    const sharedLabel = curSharedParsed.topLabel ? { label: curSharedParsed.topLabel } : {};
    writeJsonAtomic(shared.manifestPath, { packId: '_shared', ...sharedLabel, updatedAt: now, installed: sharedInstalled });
    refreshStamp = refreshWorkflowDepsStamp(root, { trigger: 'provision', workflowId: packId });
  }
  const after = inspectWorkflowDeps(root, pack, inspectOpts);
  return {
    ok: true, ...after, cliHelper: cliRelPath, refreshStamp: refreshStamp || after.refreshStamp,
    planFile: `${paths.relDir}/PROVISION-PLAN.json`,
    manifestFile: `${paths.relDir}/manifest.json`,
    sharedManifestFile: `${shared.relDir}/manifest.json`
  };
}
