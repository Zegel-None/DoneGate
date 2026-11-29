// 生成并落盘目标工作区零外部依赖单文件 CLI：workflows/.deps/_shared/dg-deps-cli.mjs（含 npm-cells 独立工具舱确定性安装）
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { renderDepsCliGitAndLaunchersSection, renderDepsCliIoAndDownloadSection } from './dg-deps-cli-sections.mjs';

function renderDepsCliNpmAndCliSection() {
  return `function runNpmExec(prefixDir, pkgSpec, cwd, extraFlags = [], npmCmdOverride = '', cacheDir = '') {
  const args = ['install', '--no-audit', '--no-fund', '--save-exact', ...extraFlags, '--prefix', prefixDir, pkgSpec];
  if (cacheDir) mkdirSync(cacheDir, { recursive: true });
  const env = cacheDir ? { ...process.env, NPM_CONFIG_CACHE: cacheDir } : process.env;
  if (npmCmdOverride) {
    if (/\\.[cm]?js$/i.test(npmCmdOverride)) {
      return spawnSync(process.execPath, [npmCmdOverride, ...args], { cwd, env, encoding: 'utf8', timeout: 240000, windowsHide: true });
    }
    if (process.platform === 'win32' && /\\.(?:cmd|bat)$/i.test(npmCmdOverride)) {
      const cmdLine = \`""\${npmCmdOverride}" \${args.map((a) => \`"\${String(a).replace(/"/g, '')}"\`).join(' ')}"\`;
      return spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', cmdLine], { cwd, env, encoding: 'utf8', timeout: 240000, windowsVerbatimArguments: true, windowsHide: true });
    }
    return spawnSync(npmCmdOverride, args, { cwd, env, encoding: 'utf8', timeout: 240000, windowsHide: true });
  }
  const cliCands = [join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'), join(dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js')];
  const npmCli = cliCands.find((p) => existsSync(p));
  if (npmCli) return spawnSync(process.execPath, [npmCli, ...args], { cwd, env, encoding: 'utf8', timeout: 240000, windowsHide: true });
  if (process.platform === 'win32') {
    const cmdLine = \`"npm.cmd \${args.map((a) => \`"\${String(a).replace(/"/g, '')}"\`).join(' ')}"\`;
    return spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', cmdLine], { cwd, env, encoding: 'utf8', timeout: 240000, windowsVerbatimArguments: true, windowsHide: true });
  }
  return spawnSync('npm', args, { cwd, env, encoding: 'utf8', timeout: 240000 });
}

function repairEsbuildPostinstall(prefixDir) {
  const installScript = join(prefixDir, 'node_modules', 'esbuild', 'install.js');
  if (!existsSync(installScript)) return false;
  const esbBin = join(prefixDir, 'node_modules', '.bin', process.platform === 'win32' ? 'esbuild.cmd' : 'esbuild');
  if (existsSync(esbBin)) {
    const probe = process.platform === 'win32'
      ? spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', \`""\${esbBin}" --version"\`], { encoding: 'utf8', windowsVerbatimArguments: true, windowsHide: true })
      : spawnSync(esbBin, ['--version'], { encoding: 'utf8' });
    if (probe.status === 0) return false;
  }
  const fix = spawnSync(process.execPath, [installScript], { cwd: prefixDir, encoding: 'utf8', timeout: 120000, windowsHide: true });
  return fix.status === 0;
}

function probeBinDetectedVersion(binExec, cwd) {
  for (const flag of ['--version', 'version', '-V']) {
    const vr = process.platform === 'win32'
      ? spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', \`""\${binExec}" \${flag}"\`], { cwd, encoding: 'utf8', timeout: 45000, windowsVerbatimArguments: true, windowsHide: true })
      : spawnSync(binExec, [flag], { cwd, encoding: 'utf8', timeout: 45000 });
    const combined = \`\${vr.stdout || ''}\\n\${vr.stderr || ''}\`;
    const m = combined.match(/v?(\\d+\\.\\d+(?:\\.\\d+)?(?:-[0-9A-Za-z.-]+)?)/);
    if (vr.status === 0 && m) return { ok: true, version: m[1], output: normLf(combined).trim() };
    if (vr.status === 0) return { ok: true, version: '', output: normLf(combined).trim() };
  }
  return { ok: false, version: '', output: '' };
}

function normalizeNpmInstallSpec(projectRoot, spec) {
  const root = resolve(projectRoot || process.cwd());
  const depId = pickStr(spec.id, spec.binName, spec.pkg);
  const pkgName = pickStr(spec.pkg, depId);
  const wantVer = normVer(spec.version);
  const isCli = Boolean(spec.kind === 'npm-cli' || (spec.binName && spec.kind !== 'npm-lib'));
  const binName = isCli ? pickStr(spec.binName, depId) : '';
  const npmCmd = pickStr(spec.npmCmdOverride, process.env.DG_DEPS_NPM_BIN);
  return { root, depId, pkgName, wantVer, isCli, binName, npmCmd };
}

function prepareNpmTargetCell(skel, depId, isCli) {
  const cellId = isCli ? sanitizeId(depId) : '';
  const prefixDir = isCli ? join(skel.npmCellsDir, cellId) : skel.npmDir;
  ensureDeclarativePkgJson(prefixDir, isCli ? \`dg-cell-\${cellId}\` : 'donegate-shared-npm-libs');
  return { cellId, prefixDir };
}

function execNpmInstallWithPeerFallback(prefixDir, pkgSpec, root, npmCmd, npmCacheDir) {
  let r = runNpmExec(prefixDir, pkgSpec, root, [], npmCmd, npmCacheDir);
  let usedLegacyPeerDeps = false;
  if (r.status !== 0 && /ERESOLVE|peer dep/i.test(\`\${r.stderr || ''}\\n\${r.stdout || ''}\`)) {
    usedLegacyPeerDeps = true;
    r = runNpmExec(prefixDir, pkgSpec, root, ['--legacy-peer-deps'], npmCmd, npmCacheDir);
  }
  return { r, usedLegacyPeerDeps };
}

function verifyInstalledCliLauncher(root, depId, binName, cellId, pkgVer, wantVer) {
  const launchers = writeSharedPoolLaunchers(root, { id: depId, binName, kind: 'npm-cli', npmCellId: cellId });
  const binExec = process.platform === 'win32' ? launchers.batPath : launchers.posixPath;
  const verProbe = probeBinDetectedVersion(binExec, root);
  if (!verProbe.ok && !pkgVer) return { ok: false, launchers, detVer: '' };
  const detVer = pkgVer || (verProbe.version ? normVer(verProbe.version) : wantVer);
  return { ok: true, launchers, detVer };
}

export function installSharedPoolNpmDep(projectRoot, spec = {}) {
  const n = normalizeNpmInstallSpec(projectRoot, spec);
  if (!n.depId || !n.pkgName || !/^[a-zA-Z0-9@/._-]+$/.test(n.pkgName)) return { ok: false, stage: 'validate', error: 'Invalid --id or --pkg' };
  const skel = ensureSharedPoolSkeleton(n.root), { cellId, prefixDir } = prepareNpmTargetCell(skel, n.depId, n.isCli);
  const pkgSpec = n.wantVer ? \`\${n.pkgName}@\${n.wantVer}\` : n.pkgName;
  const { r, usedLegacyPeerDeps } = execNpmInstallWithPeerFallback(prefixDir, pkgSpec, n.root, n.npmCmd, join(skel.sharedDir, '.npm-cache'));
  if (r.status !== 0) return { ok: false, stage: 'npm-install', exitCode: r.status ?? 2, stderr: normLf(r.stderr || r.stdout || '').slice(0, 2000) };
  const esbuildRepaired = repairEsbuildPostinstall(prefixDir);
  const pkgVer = normVer(readJsonSafe(join(prefixDir, 'node_modules', ...n.pkgName.split('/'), 'package.json'))?.version);
  let launchers = null, detVer = pkgVer || n.wantVer;
  if (n.isCli && n.binName) {
    const cliCheck = verifyInstalledCliLauncher(n.root, n.depId, n.binName, cellId, pkgVer, n.wantVer);
    if (!cliCheck.ok) return { ok: false, stage: 'verify-launcher', launchers: cliCheck.launchers };
    launchers = cliCheck.launchers; detVer = cliCheck.detVer;
  }
  const recorded = recordSharedPoolDepReady(n.root, { id: n.depId, label: spec.label, workflowLabel: spec.workflowLabel, kind: n.isCli ? 'npm-cli' : 'npm-lib', pkg: n.pkgName, binName: n.binName || n.depId, workflowId: spec.workflowId, version: n.wantVer, detectedVersion: detVer, bin: launchers ? launchers.relBin : '', distSubdir: '' });
  return { ...recorded, prefixRel: normSlash(prefixDir.slice(n.root.length).replace(/^[\\\\/]+/, '')), isolatedCell: n.isCli ? cellId : null, usedLegacyPeerDeps, esbuildRepaired, launchers };
}

function extractExistingEntries(doc) {
  const out = {}; if (!doc || typeof doc !== 'object') return out;
  for (const k of ['installed', 'deps', 'entries', 'items']) if (doc[k] && typeof doc[k] === 'object' && !Array.isArray(doc[k])) Object.assign(out, doc[k]);
  const skip = new Set(['schema', 'schemaVersion', 'packId', 'workflowId', 'label', 'packName', 'updatedAt', 'generatedAt', 'seq', 'refreshedAt', 'installed', 'deps', 'entries', 'items', 'tools', 'packages', 'note', 'version', 'summary']);
  for (const [k, v] of Object.entries(doc)) if (!skip.has(k) && v && typeof v === 'object' && !Array.isArray(v) && ('ready' in v || 'status' in v || 'bin' in v || 'pkg' in v)) out[k] = v;
  return out;
}

function writeDualStamp(skel, meta, installed) {
  const s1 = readJsonSafe(skel.refreshStampPath), s2 = readJsonSafe(skel.rootRefreshStampPath);
  const readyIds = Object.entries(installed || {}).filter(([, v]) => v && (v.ready === true || v.status === 'ready')).map(([k]) => k).sort();
  const stamp = { schema: 'donegate-deps-refresh/v1', seq: Math.max(Number(s1?.seq || 0), Number(s2?.seq || 0)) + 1, refreshedAt: new Date().toISOString(), trigger: String(meta.trigger || 'cli-refresh'), workflowId: meta.workflowId || null, depId: meta.depId || null, readyIds };
  writeJsonAtomic(skel.refreshStampPath, stamp); writeJsonAtomic(skel.rootRefreshStampPath, stamp);
  return stamp;
}

function assignTruthyStrings(target, entries) {
  for (const [k, val] of entries) { if (val) target[k] = val; }
  return target;
}

function computeDepReadyState(spec, kind, pkgName, npmProbe) {
  const wantVer = normVer(spec.version), rawDet = pickStr(spec.detectedVersion);
  const detectedVer = rawDet ? normVer(rawDet) : (npmProbe.ok && npmProbe.version ? npmProbe.version : wantVer);
  const verOk = !wantVer || (Boolean(detectedVer) && wantVer === detectedVer);
  const npmMissing = Boolean(kind === 'npm-lib' && pkgName && !rawDet && !npmProbe.ok);
  const ready = (spec.pending === true || spec.ready === false || npmMissing) ? false : verOk;
  let status = ready ? 'ready' : 'pending';
  if (!ready && !verOk) status = 'version-mismatch';
  else if (!ready && npmMissing) status = 'missing-on-disk';
  const note = !verOk ? \`version mismatch: detected \${detectedVer || 'none'}, expected \${wantVer}\` : '';
  return { wantVer, detectedVer, ready, status, note };
}

function syncWorkflowDepManifest(skel, wfId, spec, sharedEntry, npmProbe, relBin, note, now) {
  const safeWf = sanitizeId(wfId), workflowManifestPath = join(skel.root, 'workflows', '.deps', safeWf, 'manifest.json');
  const prevWf = readJsonSafe(workflowManifestPath) || {}, wfInstalled = extractExistingEntries(prevWf);
  const preservedWfLabel = pickStr(spec.workflowLabel, prevWf.label, prevWf.packName);
  const workflowEntry = assignTruthyStrings({ id: sharedEntry.id, kind: sharedEntry.kind, ready: sharedEntry.ready, status: sharedEntry.status, sharedPool: true, sharedManifest: '../_shared/manifest.json', version: sharedEntry.version, detectedVersion: sharedEntry.detectedVersion }, [['label', sharedEntry.label], ['pkg', sharedEntry.pkg], ['bin', relBin], ['entry', npmProbe.ok ? npmProbe.relEntry : ''], ['note', note]]);
  workflowEntry.updatedAt = now; wfInstalled[sharedEntry.id] = workflowEntry;
  const wfDoc = assignTruthyStrings({ packId: safeWf }, [['label', preservedWfLabel]]);
  wfDoc.updatedAt = now; wfDoc.installed = wfInstalled;
  writeJsonAtomic(workflowManifestPath, wfDoc);
  return { workflowManifestPath, workflowEntry };
}

export function recordSharedPoolDepReady(projectRoot, spec = {}) {
  const depId = pickStr(spec.id, spec.binName); if (!depId) throw new Error('mark-ready requires --id');
  const skel = ensureSharedPoolSkeleton(projectRoot, { toolId: depId }), now = new Date().toISOString();
  const wfId = pickStr(spec.workflowId, spec.packId), pkgName = pickStr(spec.pkg);
  const kind = pickStr(spec.kind, pkgName && !spec.bin ? 'npm-lib' : 'archive-bin');
  const npmProbe = (kind === 'npm-lib' || pkgName) ? verifyInstalledNpmPkg(projectRoot, pkgName || depId, wfId) : { ok: false };
  const st = computeDepReadyState(spec, kind, pkgName, npmProbe), itemLabel = pickStr(spec.label);
  const relBin = kind === 'npm-lib' ? '' : normSlash(pickStr(spec.bin, \`workflows/.deps/_shared/.bin/\${pickStr(spec.binName, depId)}\`));
  const prevShared = readJsonSafe(skel.manifestPath) || {}, sharedInstalled = extractExistingEntries(prevShared);
  const distRel = spec.distSubdir ? ('workflows/.deps/_shared/dists/' + spec.distSubdir) : '';
  const repoRel = spec.repo ? normSlash(spec.repo) : '';
  const probeEntry = npmProbe.ok ? npmProbe.relEntry : '', probePkg = npmProbe.ok ? npmProbe.relPkgJson : '';
  const sharedEntry = assignTruthyStrings({ id: depId, kind, ready: st.ready, status: st.status, version: st.wantVer || st.detectedVer, detectedVersion: st.detectedVer || '' }, [['label', itemLabel], ['pkg', pkgName], ['entry', probeEntry], ['packageJson', probePkg], ['bin', relBin], ['repo', repoRel], ['dist', distRel], ['note', st.note]]);
  sharedEntry.updatedAt = now; sharedInstalled[depId] = sharedEntry;
  const sharedDoc = assignTruthyStrings({ packId: '_shared' }, [['label', prevShared.label]]);
  sharedDoc.updatedAt = now; sharedDoc.installed = sharedInstalled;
  writeJsonAtomic(skel.manifestPath, sharedDoc);
  const wfSync = (wfId && wfId !== '_shared') ? syncWorkflowDepManifest(skel, wfId, spec, sharedEntry, npmProbe, relBin, st.note, now) : { workflowManifestPath: null, workflowEntry: null };
  return { ok: st.ready, ready: st.ready, depId, status: st.status, sharedEntry, workflowEntry: wfSync.workflowEntry, sharedManifestPath: skel.manifestPath, workflowManifestPath: wfSync.workflowManifestPath, refreshStamp: writeDualStamp(skel, { trigger: 'cli-mark-ready', workflowId: wfId || null, depId }, sharedInstalled) };
}

function evaluateRefreshedDepRecord(skel, id, rec, workflowId, now) {
  const wantVer = normVer(rec.version), isNpmLib = Boolean(rec.kind === 'npm-lib' || (rec.pkg && !rec.bin));
  const npmProbe = (isNpmLib || rec.pkg) ? verifyInstalledNpmPkg(skel.root, rec.pkg || id, workflowId) : null;
  const rawDet = pickStr(rec.detectedVersion);
  const detVer = rawDet ? normVer(rawDet) : (npmProbe?.ok ? npmProbe.version : wantVer);
  const verMismatch = Boolean((wantVer && (!detVer || wantVer !== detVer)) || rec.status === 'version-mismatch');
  const binRel = normSlash(rec.bin || \`workflows/.deps/_shared/.bin/\${id}\`);
  const onDisk = isNpmLib ? Boolean(npmProbe?.ok) : [binRel, \`\${binRel}.bat\`, \`\${binRel}.cmd\`].some((r) => existsSync(resolve(skel.root, r)));
  const ready = (verMismatch || !onDisk) ? false : (rec.status !== 'pending' ? true : Boolean(rec.ready));
  let status = ready ? 'ready' : 'pending';
  if (verMismatch) status = 'version-mismatch';
  else if (!onDisk) status = 'missing-on-disk';
  return { ...rec, ready, status, detectedVersion: detVer, updatedAt: now };
}

export function refreshWorkflowDepsStamp(projectRoot, meta = {}) {
  const skel = ensureSharedPoolSkeleton(projectRoot), now = new Date().toISOString(), prevShared = readJsonSafe(skel.manifestPath) || {}, nextInstalled = {};
  for (const [id, rec] of Object.entries(extractExistingEntries(prevShared))) {
    if (rec && typeof rec === 'object') nextInstalled[id] = evaluateRefreshedDepRecord(skel, id, rec, meta.workflowId, now);
  }
  const sharedDoc = assignTruthyStrings({ packId: '_shared' }, [['label', prevShared.label]]);
  sharedDoc.updatedAt = now; sharedDoc.installed = nextInstalled;
  writeJsonAtomic(skel.manifestPath, sharedDoc);
  return writeDualStamp(skel, { trigger: 'cli-refresh', workflowId: meta.workflowId || null }, nextInstalled);
}

function createArgPuller(argv) {
  return (flag, fallback = null) => {
    const i = argv.indexOf(flag);
    return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : fallback;
  };
}

async function cliCmdDownload(root, pull) {
  const url = pull('--url', ''), dest = pull('--dest', pull('--out', ''));
  if (!url || !dest) return { exitCode: 3, payload: { ok: false, error: 'download requires --url and --dest' } };
  const payload = await downloadWithRangeResume(url, resolve(root, dest), { expectedSha256: pull('--sha256', ''), chunkSize: Number(pull('--chunk-size', DEFAULT_RANGE_CHUNK_BYTES)) });
  return { exitCode: 0, payload };
}

function cliCmdRepairGit(root, pull) {
  const repo = pull('--repo', '');
  if (!repo) return { exitCode: 3, payload: { ok: false, error: 'repair-git requires --repo' } };
  const out = repairGitRepoCleanIndex(resolve(root, repo));
  return { exitCode: out.ok ? 0 : 1, payload: out };
}

function cliCmdWriteLaunchers(root, argv, pull) {
  const binName = pull('--bin', pull('--id', '')), distSubdir = pull('--dist', ''), npmCellId = pull('--npm-cell', '');
  const npmBin = argv.includes('--npm-bin') || Boolean(npmCellId) || pull('--kind', '') === 'npm-cli';
  if (!binName || (!distSubdir && !npmBin)) return { exitCode: 3, payload: { ok: false, error: 'write-launchers requires --bin and (--dist or --npm-bin)' } };
  return { exitCode: 0, payload: writeSharedPoolLaunchers(root, { id: pull('--id', binName), binName, distSubdir, npmBin, npmCellId, comment: pull('--comment', '') }) };
}

function cliCmdVerifyNpm(root, pull) {
  const pkg = pull('--pkg', pull('--id', ''));
  if (!pkg) return { exitCode: 3, payload: { ok: false, error: 'verify-npm requires --pkg' } };
  const res = verifyInstalledNpmPkg(root, pkg, pull('--workflow', null)), want = normVer(pull('--version', '')), ok = res.ok && (!want || res.version === want);
  return { exitCode: ok ? 0 : 1, payload: { ...res, ok } };
}

function cliCmdMarkReady(root, argv, pull) {
  const id = pull('--id', ''), kind = pull('--kind', '');
  if (!id) return { exitCode: 3, payload: { ok: false, error: 'mark-ready requires --id' } };
  let detVer = pull('--detected-version', undefined);
  if (argv.includes('--run-verify') && kind !== 'npm-lib') {
    const binName = pull('--bin-name', id), binExec = join(root, 'workflows', '.deps', '_shared', '.bin', process.platform === 'win32' ? \`\${binName}.bat\` : binName);
    const vp = probeBinDetectedVersion(binExec, root);
    if (!vp.ok) return { exitCode: 1, payload: { ok: false, stage: 'verify', stderr: vp.output } };
    if (vp.version && detVer === undefined) detVer = vp.version;
  }
  return { exitCode: 0, payload: recordSharedPoolDepReady(root, { id, label: pull('--label', ''), workflowLabel: pull('--workflow-label', ''), kind, pkg: pull('--pkg', ''), binName: pull('--bin-name', id), workflowId: pull('--workflow', pull('--pack', '')), version: pull('--version', ''), detectedVersion: detVer, tag: pull('--tag', ''), commit: pull('--commit', ''), repo: pull('--repo', ''), bin: pull('--bin', ''), distSubdir: pull('--dist', ''), pending: argv.includes('--pending') }) };
}

export async function runStandaloneCli(argv = process.argv.slice(2)) {
  const cmd = String(argv[0] || '').trim(), pull = createArgPuller(argv), root = resolve(pull('--project', pull('--root', process.cwd())));
  switch (cmd) {
    case 'download': return cliCmdDownload(root, pull);
    case 'repair-git': return cliCmdRepairGit(root, pull);
    case 'install-npm': {
      const out = installSharedPoolNpmDep(root, { id: pull('--id', pull('--bin', '')), kind: pull('--kind', pull('--bin', '') ? 'npm-cli' : 'npm-lib'), pkg: pull('--pkg', ''), version: pull('--version', ''), binName: pull('--bin', pull('--bin-name', '')), workflowId: pull('--workflow', pull('--pack', '')), label: pull('--label', ''), workflowLabel: pull('--workflow-label', ''), npmCmdOverride: pull('--npm-cmd', '') });
      return { exitCode: out.ok ? 0 : 1, payload: out };
    }
    case 'write-launchers': return cliCmdWriteLaunchers(root, argv, pull);
    case 'verify-npm': return cliCmdVerifyNpm(root, pull);
    case 'mark-ready': return cliCmdMarkReady(root, argv, pull);
    case 'refresh': return { exitCode: 0, payload: { ok: true, refreshStamp: refreshWorkflowDepsStamp(root, { workflowId: pull('--workflow', pull('--pack', null)) }) } };
    default: return { exitCode: 3, payload: { ok: false, error: \`Unknown subcommand: \${cmd || '(empty)'}\` } };
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runStandaloneCli(process.argv.slice(2))
    .then(({ exitCode, payload }) => { console.log(JSON.stringify(payload, null, 2)); process.exit(exitCode); })
    .catch((err) => { console.error(JSON.stringify({ ok: false, error: String(err.message || err) })); process.exit(1); });
}
`;
}

export function renderStandaloneDepsCliSource() {
  const hashAlgExpr = "'sha' + '256'";
  return [
    renderDepsCliIoAndDownloadSection(hashAlgExpr),
    renderDepsCliGitAndLaunchersSection(),
    renderDepsCliNpmAndCliSection()
  ].join('\n');
}

export function writeStandaloneDepsCli(projectRoot) {
  const root = resolve(projectRoot), cliPath = join(root, 'workflows', '.deps', '_shared', 'dg-deps-cli.mjs');
  mkdirSync(dirname(cliPath), { recursive: true });
  const source = renderStandaloneDepsCliSource();
  let unchanged = false;
  if (existsSync(cliPath)) { try { unchanged = readFileSync(cliPath, 'utf8') === source; } catch (e) { void e; } }
  if (!unchanged) { writeFileSync(cliPath, source, 'utf8'); try { chmodSync(cliPath, 0o755); } catch (e) { void e; } }
  return { cliPath, cliRelPath: 'workflows/.deps/_shared/dg-deps-cli.mjs' };
}
