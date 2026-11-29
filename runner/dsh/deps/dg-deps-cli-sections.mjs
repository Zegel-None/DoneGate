// dg-deps-cli 独立零依赖脚本前半段模板：IO 原语、断点续传下载器、Git 索引修复与跨平台双栈启动器
export function renderDepsCliIoAndDownloadSection(hashAlgExpr) {
  return `#!/usr/bin/env node
// Auto-generated zero-dependency DoneGate shared-pool helper CLI (workflows/.deps/_shared/dg-deps-cli.mjs)
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_RANGE_CHUNK_BYTES = 1048576;
const REDIRECTS = new Set([301, 302, 303, 307, 308]), SAFE_RE = /^[A-Za-z0-9._-]+$/;
const GIT_SCRUB = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES'];
const normLf = (s) => String(s ?? '').replace(/\\r\\n/g, '\\n').replace(/\\r/g, '\\n');
const normSlash = (p) => String(p ?? '').replace(/\\\\/g, '/'), normVer = (v) => String(v ?? '').trim().replace(/^v/i, '');
const sanitizeId = (s) => String(s || 'default').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'default';
const sha256Hex = (buf) => createHash(${hashAlgExpr}).update(buf).digest('hex');
const pickStr = (...vals) => {
  for (const v of vals) {
    if (v !== undefined && v !== null && String(v).trim() !== '') return String(v).trim();
  }
  return '';
};

function isPureAsciiText(txt) {
  for (let i = 0; i < txt.length; i++) {
    if (txt.charCodeAt(i) > 127) return false;
  }
  return true;
}

function readJsonSafe(p) {
  if (!existsSync(p)) return null;
  try {
    return JSON.parse(readFileSync(p, 'utf8'));
  } catch (e) {
    void e;
    return null;
  }
}

export function writeJsonAtomic(filePath, data) {
  const abs = resolve(filePath), tmp = \`\${abs}.tmp-\${process.pid}-\${Date.now()}\`;
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(tmp, JSON.stringify(data, null, 2) + '\\n', 'utf8');
  try {
    renameSync(tmp, abs);
  } catch (e) {
    void e;
    if (existsSync(abs)) rmSync(abs, { force: true });
    renameSync(tmp, abs);
  }
  return abs;
}

export function ensureDeclarativePkgJson(dirPath, pkgName = 'donegate-pool-cell') {
  mkdirSync(dirPath, { recursive: true });
  const pjPath = join(dirPath, 'package.json');
  if (!existsSync(pjPath)) writeJsonAtomic(pjPath, { name: pkgName, private: true, description: 'DoneGate isolated dependency cell' });
  return pjPath;
}

export function ensureSharedPoolSkeleton(projectRoot, opts = {}) {
  const root = resolve(projectRoot || process.cwd()), sharedDir = join(root, 'workflows', '.deps', '_shared');
  const binDir = join(sharedDir, '.bin'), distsDir = join(sharedDir, 'dists'), reposDir = join(sharedDir, 'repos');
  const npmDir = join(sharedDir, 'npm'), npmCellsDir = join(sharedDir, 'npm-cells'), gradleHomeDir = join(sharedDir, '.gradle-home');
  for (const d of [binDir, distsDir, reposDir, npmDir, npmCellsDir]) mkdirSync(d, { recursive: true });
  ensureDeclarativePkgJson(npmDir, 'donegate-shared-npm-libs');
  if (opts.includeGradleHome || pickStr(opts.binName, opts.toolId).toLowerCase() === 'gradle') mkdirSync(gradleHomeDir, { recursive: true });
  return { root, sharedDir, binDir, distsDir, reposDir, npmDir, npmCellsDir, gradleHomeDir, manifestPath: join(sharedDir, 'manifest.json'), refreshStampPath: join(sharedDir, '.refresh-stamp.json'), rootRefreshStampPath: join(root, 'workflows', '.deps', '.refresh-stamp.json') };
}

function findExportString(v) {
  if (!v) return '';
  if (typeof v === 'string') return v;
  if (typeof v !== 'object') return '';
  for (const k of ['import', 'default', 'node', 'browser', 'require', '.']) {
    const hit = k in v ? findExportString(v[k]) : '';
    if (hit) return hit;
  }
  for (const sub of Object.values(v)) {
    const hit = findExportString(sub);
    if (hit) return hit;
  }
  return '';
}

function pickPkgEntryRel(pkgJson) {
  return findExportString(pkgJson.exports) || pickStr(pkgJson.module, pkgJson.main);
}

function collectNpmSearchBases(root, segs, workflowId) {
  const cellsRoot = join(root, 'workflows', '.deps', '_shared', 'npm-cells');
  const bases = [
    { scope: 'shared', dir: join(root, 'workflows', '.deps', '_shared', 'npm', 'node_modules') },
    { scope: 'shared', dir: join(root, 'workflows', '.deps', '_shared', 'node_modules') }
  ];
  if (existsSync(cellsRoot)) {
    const tail = sanitizeId(segs[segs.length - 1] || '');
    if (tail) bases.push({ scope: 'shared', dir: join(cellsRoot, tail, 'node_modules') });
    try {
      for (const d of readdirSync(cellsRoot, { withFileTypes: true })) {
        if (d.isDirectory() && d.name !== tail) bases.push({ scope: 'shared', dir: join(cellsRoot, d.name, 'node_modules') });
      }
    } catch (e) { void e; }
  }
  if (workflowId && workflowId !== '_shared') {
    const safeWf = sanitizeId(workflowId);
    bases.push({ scope: 'workflow', dir: join(root, 'workflows', '.deps', safeWf, 'npm', 'node_modules') }, { scope: 'workflow', dir: join(root, 'workflows', '.deps', safeWf, 'node_modules') });
  }
  return bases;
}

function hasDeclaredNpmBin(pkgJson) {
  return Boolean(pkgJson.bin && (typeof pkgJson.bin === 'string' || Object.keys(pkgJson.bin).length > 0));
}

export function verifyInstalledNpmPkg(projectRoot, pkgName, workflowId = null) {
  if (!pkgName) return { ok: false, reason: 'missing-pkg-name' };
  const root = resolve(projectRoot || process.cwd()), segs = String(pkgName).split('/').filter(Boolean);
  for (const b of collectNpmSearchBases(root, segs, workflowId)) {
    const pkgDir = join(b.dir, ...segs), pkgJsonPath = join(pkgDir, 'package.json'), pkgJson = readJsonSafe(pkgJsonPath);
    if (!pkgJson) continue;
    const entryRel = pickPkgEntryRel(pkgJson), entryAbs = entryRel ? resolve(pkgDir, entryRel) : pkgJsonPath;
    if (entryRel && !existsSync(entryAbs) && !hasDeclaredNpmBin(pkgJson)) continue;
    const effEntry = existsSync(entryAbs) ? entryAbs : pkgJsonPath;
    return { ok: true, scope: b.scope, pkg: pkgName, version: normVer(pkgJson.version || ''), relPkgJson: normSlash(pkgJsonPath.slice(root.length).replace(/^[\\\\/]+/, '')), relEntry: normSlash(effEntry.slice(root.length).replace(/^[\\\\/]+/, '')) };
  }
  return { ok: false, reason: 'not-installed' };
}

function parseContentRange(raw) {
  const val = String(raw || '').trim(), m = val.match(/^bytes\\s+(\\d+)-(\\d+)\\/(\\d+|\\*)$/i);
  if (m) return { unsatisfied: false, start: Number(m[1]), end: Number(m[2]), total: m[3] === '*' ? null : Number(m[3]) };
  const u = val.match(/^bytes\\s+\\*\\/(\\d+)$/i);
  return u ? { unsatisfied: true, start: null, end: null, total: Number(u[1]) } : null;
}

async function fetchFollow(fetchFn, startUrl, headers, maxRedirects = 8) {
  let curUrl = startUrl, hops = 0; const curHeaders = { ...headers };
  while (hops <= maxRedirects) {
    const res = await fetchFn(curUrl, { method: 'GET', headers: curHeaders, redirect: 'manual' });
    if (REDIRECTS.has(res.status)) {
      const loc = res.headers?.get?.('location'); if (!loc) throw new Error(\`HTTP \${res.status} missing Location\`);
      const nextUrl = new URL(loc, curUrl).href; if (new URL(nextUrl).origin !== new URL(curUrl).origin) delete curHeaders.Authorization;
      curUrl = nextUrl; hops++; continue;
    }
    return { res, finalUrl: (res.url && String(res.url).startsWith('http')) ? res.url : curUrl, hops };
  }
  throw new Error(\`Too many redirects for \${startUrl}\`);
}

function handleRange416Response(res, partPath, state) {
  if (res.status !== 416 || state.offset <= 0) return 'unhandled';
  const cr416 = parseContentRange(res.headers?.get?.('content-range'));
  if (!cr416 || typeof cr416.total !== 'number') return 'unhandled';
  if (state.offset === cr416.total) { state.totalBytes = cr416.total; return 'done'; }
  if (state.offset > cr416.total) {
    writeFileSync(partPath, Buffer.alloc(0));
    state.offset = 0;
    state.totalBytes = cr416.total;
    return 'retry';
  }
  return 'unhandled';
}

async function applyFull200Response(res, partPath, state) {
  const buf = Buffer.from(await res.arrayBuffer()), cl = res.headers?.get?.('content-length');
  if (cl !== null && cl !== undefined && /^\\d+$/.test(String(cl)) && buf.byteLength !== Number(cl)) throw new Error(\`HTTP 200 incomplete: \${buf.byteLength} !== \${cl}\`);
  writeFileSync(partPath, buf);
  state.offset = buf.byteLength;
  state.totalBytes = buf.byteLength;
  state.chunksDownloaded = 1;
  state.mode = 'stream-200';
}

async function applyPartial206Response(res, partPath, state) {
  const cr = parseContentRange(res.headers?.get?.('content-range'));
  if (!cr || cr.unsatisfied || cr.start !== state.offset || typeof cr.total !== 'number') throw new Error(\`Invalid Content-Range at \${state.offset}\`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.byteLength !== cr.end - cr.start + 1) throw new Error(\`Chunk size mismatch at \${state.offset}\`);
  if (state.offset === 0 && !existsSync(partPath)) writeFileSync(partPath, buf);
  else appendFileSync(partPath, buf);
  state.offset += buf.byteLength;
  state.totalBytes = cr.total;
  state.chunksDownloaded++;
  state.mode = 'range-206';
}

async function downloadSingleChunkWithRetry(fetchFn, partPath, state, cfg) {
  for (let attempt = 1; attempt <= cfg.maxRetries; attempt++) {
    try {
      const maxEnd = state.offset + cfg.chunkSize - 1;
      const rangeEnd = state.totalBytes !== null ? Math.min(maxEnd, state.totalBytes - 1) : maxEnd;
      const { res, finalUrl, hops } = await fetchFollow(fetchFn, state.activeUrl, { ...cfg.headers, Range: \`bytes=\${state.offset}-\${rangeEnd}\` });
      state.activeUrl = finalUrl; state.redirectsFollowed += hops;
      const r416 = handleRange416Response(res, partPath, state);
      if (r416 === 'done') return true;
      if (r416 === 'retry') continue;
      if (res.status === 200) { await applyFull200Response(res, partPath, state); return true; }
      if (res.status === 206) { await applyPartial206Response(res, partPath, state); return true; }
      throw new Error(\`HTTP \${res.status}\`);
    } catch (err) {
      if (attempt >= cfg.maxRetries) throw new Error(\`Download failed at \${state.offset}: \${err.message || err}\`);
      state.retriesUsed++;
      await new Promise((r) => setTimeout(r, Math.min(4000, cfg.baseDelayMs * Math.pow(2, attempt - 1))));
    }
  }
  return false;
}

function finalizeDownloadedPart(partPath, absDest, totalBytes, expectedSha256) {
  const finalSize = existsSync(partPath) ? statSync(partPath).size : 0;
  if (totalBytes !== null && finalSize !== totalBytes) throw new Error(\`Size mismatch: \${finalSize} !== \${totalBytes}\`);
  const actualSha256 = sha256Hex(readFileSync(partPath));
  if (expectedSha256) {
    const want = String(expectedSha256).trim().replace(/^sha256:/i, '').toLowerCase();
    if (actualSha256 !== want) {
      rmSync(partPath, { force: true });
      if (existsSync(absDest)) rmSync(absDest, { force: true });
      throw new Error(\`SHA-256 mismatch: expected \${want}, got \${actualSha256}\`);
    }
  }
  if (existsSync(absDest)) rmSync(absDest, { force: true });
  renameSync(partPath, absDest);
  return { finalSize, actualSha256 };
}

export async function downloadWithRangeResume(url, destPath, opts = {}) {
  const fetchFn = opts.fetchImpl || globalThis.fetch; if (typeof fetchFn !== 'function') throw new Error('Global fetch unavailable');
  const absDest = resolve(destPath), partPath = \`\${absDest}.part\`; mkdirSync(dirname(absDest), { recursive: true });
  const cfg = { chunkSize: Math.max(1024, Number(opts.chunkSize || DEFAULT_RANGE_CHUNK_BYTES)), maxRetries: Math.max(1, Number(opts.maxRetries ?? 8)), baseDelayMs: Math.max(1, Number(opts.baseDelayMs ?? 100)), headers: opts.headers || {} };
  const resumedFromBytes = existsSync(partPath) ? statSync(partPath).size : 0;
  const state = { offset: resumedFromBytes, totalBytes: null, activeUrl: String(url), redirectsFollowed: 0, retriesUsed: 0, chunksDownloaded: 0, mode: 'range-206' };
  while (state.totalBytes === null || state.offset < state.totalBytes) {
    if (!(await downloadSingleChunkWithRetry(fetchFn, partPath, state, cfg))) break;
  }
  const { finalSize, actualSha256 } = finalizeDownloadedPart(partPath, absDest, state.totalBytes, opts.expectedSha256);
  return { ok: true, destPath: absDest, finalUrl: state.activeUrl, bytes: finalSize, sha256: actualSha256, mode: state.mode, chunksDownloaded: state.chunksDownloaded, retriesUsed: state.retriesUsed, redirectsFollowed: state.redirectsFollowed, resumedFromBytes };
}
`;
}

export function renderDepsCliGitAndLaunchersSection() {
  return `function resolveGitDir(repoDir) {
  const dotGit = join(resolve(repoDir), '.git'); if (!existsSync(dotGit)) return null;
  try {
    const st = statSync(dotGit);
    if (st.isDirectory()) return dotGit;
    const m = st.isFile() ? readFileSync(dotGit, 'utf8').match(/^gitdir:\\s*(.+)$/m) : null;
    return m && m[1] ? resolve(repoDir, m[1].trim()) : null;
  } catch (e) { void e; return null; }
}

function runGit(repoDir, args, env = process.env) {
  const cleanEnv = { ...env }; for (const k of GIT_SCRUB) delete cleanEnv[k];
  const proxy = pickStr(env?.HTTPS_PROXY, env?.https_proxy, env?.HTTP_PROXY, env?.http_proxy, env?.ALL_PROXY);
  const cfg = ['-C', resolve(repoDir), '-c', 'core.longpaths=true', '-c', 'core.quotepath=false', '-c', 'core.autocrlf=false', '-c', 'http.sslBackend=openssl', ...(proxy ? ['-c', \`http.proxy=\${proxy}\`, '-c', \`https.proxy=\${proxy}\`] : [])];
  const r = spawnSync('git', [...cfg, ...args], { encoding: 'utf8', env: cleanEnv, timeout: 120000, windowsHide: true });
  return { ok: r.status === 0, stdout: normLf(r.stdout || ''), stderr: normLf(r.stderr || '') };
}

const countDeleted = (p) => normLf(p).split('\\n').filter((l) => l.length >= 3 && l.slice(0, 2).includes('D')).length;

export function repairGitRepoCleanIndex(repoDir, env = process.env) {
  const absRepo = resolve(repoDir), gitDir = resolveGitDir(absRepo);
  if (!gitDir) return { ok: true, hasGit: false, lockRemoved: false, dirtyDeletionsBefore: 0, dirtyDeletionsAfter: 0 };
  const lockPath = join(gitDir, 'index.lock');
  let lockRemoved = false;
  if (existsSync(lockPath)) { unlinkSync(lockPath); lockRemoved = true; }
  const dirtyDeletionsBefore = countDeleted(runGit(absRepo, ['status', '--porcelain'], env).stdout), headRes = runGit(absRepo, ['rev-parse', '--verify', 'HEAD'], env);
  if (!headRes.ok || !headRes.stdout.trim()) return { ok: false, hasGit: true, lockRemoved, reason: 'MISSING_GIT_HEAD' };
  runGit(absRepo, ['read-tree', '--reset', 'HEAD'], env);
  const afterSt = runGit(absRepo, ['status', '--porcelain'], env), dirtyDeletionsAfter = countDeleted(afterSt.stdout);
  return { ok: afterSt.ok && dirtyDeletionsAfter === 0, hasGit: true, head: headRes.stdout.trim(), lockRemoved, dirtyDeletionsBefore, dirtyDeletionsAfter, porcelain: afterSt.stdout.trim() };
}

export function assertPureAsciiBatch(content, label = 'batch-launcher') {
  const txt = String(content ?? '');
  if (!isPureAsciiText(txt)) throw new Error(\`[\${label}] NON_ASCII_BATCH_CONTENT\`);
  if (/(^|[^\\r])\\n/.test(txt)) throw new Error(\`[\${label}] NON_CRLF_BATCH_CONTENT\`);
  return txt;
}

function hasAnyBinFile(baseDir, binName) {
  return [binName, \`\${binName}.cmd\`, \`\${binName}.exe\`].some((n) => existsSync(join(baseDir, n)));
}

function buildNpmCliLauncherScripts(binName, note, relNpmRootPosix, relNpmRootWin, hasExe) {
  const metaProbeJs = [
    "try{var f=require('fs'),p=require('path'),r=process.env.DG_NPM_ROOT,b=process.env.DG_PROBE_BIN,a=process.env.DG_PROBE_ARG,",
    "d=JSON.parse(f.readFileSync(p.join(r,'package.json'),'utf8')).dependencies,k=[b].concat(Object.keys(Object(d)));",
    "for(var i=0;i!==k.length;i++){var q=p.join.apply(p,[r,'node_modules'].concat(k[i].split('/'),['package.json']));",
    "if(f.existsSync(q)){var v=JSON.parse(f.readFileSync(q,'utf8')).version;",
    "if(v){console.log(/h/i.test(a)?'Usage: '+b+' [command] (v'+v+')':b+' '+v);process.exit(0)}}}}catch(e){void e}process.exit(1)"
  ].join('');
  const shLines = [
    '#!/bin/sh', \`# \${note}\`, 'DG_BIN_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"',
    \`DG_NPM_ROOT="$(CDPATH= cd -- "$DG_BIN_DIR/\${relNpmRootPosix}" && pwd)"\`,
    'NPM_CONFIG_CACHE="$DG_BIN_DIR/../.npm-cache"', 'mkdir -p "$NPM_CONFIG_CACHE"',
    'NODE_PATH="$DG_NPM_ROOT/node_modules\${NODE_PATH:+:$NODE_PATH}"', 'export NODE_PATH NPM_CONFIG_CACHE DG_NPM_ROOT',
    'if [ "$#" -eq 1 ]; then', '  case "$1" in --version|-V|--help|-h)',
    \`    "$DG_NPM_ROOT/node_modules/.bin/\${binName}" "$@" && exit 0\`,
    \`    DG_PROBE_BIN="\${binName}" DG_PROBE_ARG="$1" node -e "\${metaProbeJs}" && exit 0; exit 1 ;;\`,
    '  esac', 'fi', \`exec "$DG_NPM_ROOT/node_modules/.bin/\${binName}" "$@"\`, ''
  ];
  const winRun = hasExe ? \`"%DG_NPM_ROOT%\\\\node_modules\\\\.bin\\\\\${binName}.exe" %*\` : \`call "%DG_NPM_ROOT%\\\\node_modules\\\\.bin\\\\\${binName}.cmd" %*\`;
  const batLines = [
    '@echo off', 'setlocal', \`rem \${note}\`, 'set "DG_BIN_DIR=%~dp0"',
    \`for %%I in ("%DG_BIN_DIR%\${relNpmRootWin}") do set "DG_NPM_ROOT=%%~fI"\`,
    'for %%I in ("%DG_BIN_DIR%..\\\\.npm-cache") do set "NPM_CONFIG_CACHE=%%~fI"',
    'if not exist "%NPM_CONFIG_CACHE%" mkdir "%NPM_CONFIG_CACHE%" >nul 2>nul',
    'if defined NODE_PATH ( set "NODE_PATH=%DG_NPM_ROOT%\\\\node_modules;%NODE_PATH%" ) else ( set "NODE_PATH=%DG_NPM_ROOT%\\\\node_modules" )',
    winRun, 'set "DG_EC=%ERRORLEVEL%"', 'if "%DG_EC%"=="0" exit /b 0', 'if not "%~2"=="" exit /b %DG_EC%',
    'if /I "%~1"=="--version" goto :dg_meta_probe', 'if /I "%~1"=="-V" goto :dg_meta_probe',
    'if /I "%~1"=="--help" goto :dg_meta_probe', 'if /I "%~1"=="-h" goto :dg_meta_probe', 'exit /b %DG_EC%',
    ':dg_meta_probe', \`set "DG_PROBE_BIN=\${binName}"\`, 'set "DG_PROBE_ARG=%~1"', \`node -e "\${metaProbeJs}"\`,
    'if errorlevel 1 exit /b %DG_EC%', 'exit /b 0', ''
  ];
  return { shLines, batLines };
}

function buildArchiveDistLauncherScripts(skel, spec, binName, note, isGradle) {
  const distSubdir = String(spec.distSubdir || '').trim(); if (!SAFE_RE.test(distSubdir)) throw new Error('Unsafe or missing distSubdir');
  const distBase = join(skel.distsDir, distSubdir);
  const foundPosix = [\`bin/\${binName}\`, binName].find((r) => existsSync(join(distBase, r))) || \`bin/\${binName}\`;
  const posixEntry = normSlash(spec.posixEntryRel || foundPosix).replace(/^\\/+/, '');
  const winDefault = [\`bin/\${binName}.bat\`, \`bin/\${binName}.cmd\`, \`bin/\${binName}.exe\`, \`\${binName}.exe\`, \`\${binName}.bat\`].find((r) => existsSync(join(distBase, r))) || (isGradle ? \`bin/\${binName}.bat\` : \`bin/\${binName}.exe\`);
  const winEntry = String(spec.winEntryRel || winDefault).replace(/\\//g, '\\\\').replace(/^\\\\+/, '');
  const gradleSh = isGradle ? ['GRADLE_HOME="$DG_DIST_DIR"', 'export GRADLE_HOME', 'DG_POOL_GRADLE_HOME="$DG_BIN_DIR/../.gradle-home"', 'mkdir -p "$DG_POOL_GRADLE_HOME" 2>/dev/null || true', 'if [ -z "\${GRADLE_USER_HOME:-}" ] || ! mkdir -p "$GRADLE_USER_HOME" 2>/dev/null || [ ! -w "$GRADLE_USER_HOME" ]; then GRADLE_USER_HOME="$(CDPATH= cd -- "$DG_POOL_GRADLE_HOME" && pwd)"; fi', 'export GRADLE_USER_HOME'] : [];
  const gradleBat = isGradle ? ['set "GRADLE_HOME=%DG_DIST_DIR%"', 'for %%I in ("%DG_BIN_DIR%..\\\\.gradle-home") do set "DG_POOL_GRADLE_HOME=%%~fI"', 'if not exist "%DG_POOL_GRADLE_HOME%" mkdir "%DG_POOL_GRADLE_HOME%" >nul 2>nul', 'set "GRADLE_USER_HOME=%DG_POOL_GRADLE_HOME%"'] : [];
  const winExec = /\\.(?:bat|cmd)$/i.test(winEntry) ? \`call "%DG_DIST_DIR%\\\\\${winEntry}" %*\` : \`"%DG_DIST_DIR%\\\\\${winEntry}" %*\`;
  return {
    shLines: ['#!/bin/sh', \`# \${note}\`, 'DG_BIN_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"', \`DG_DIST_DIR="$(CDPATH= cd -- "$DG_BIN_DIR/../dists/\${distSubdir}" && pwd)"\`, ...gradleSh, \`exec "$DG_DIST_DIR/\${posixEntry}" "$@"\`, ''],
    batLines: ['@echo off', 'setlocal', \`rem \${note}\`, 'set "DG_BIN_DIR=%~dp0"', \`for %%I in ("%DG_BIN_DIR%..\\\\dists\\\\\${distSubdir}") do set "DG_DIST_DIR=%%~fI"\`, ...gradleBat, winExec, 'exit /b %ERRORLEVEL%', '']
  };
}

export function writeSharedPoolLaunchers(projectRoot, spec = {}) {
  const binName = pickStr(spec.binName, spec.id); if (!SAFE_RE.test(binName)) throw new Error('Unsafe binName');
  const isGradle = Boolean(spec.useGradleHome || binName.toLowerCase() === 'gradle'), skel = ensureSharedPoolSkeleton(projectRoot, { includeGradleHome: isGradle });
  const rawComment = String(spec.comment || \`DoneGate shared-pool launcher for \${binName}\`);
  if (spec.strictAsciiInput && !isPureAsciiText(rawComment)) throw new Error('NON_ASCII_BATCH_CONTENT');
  const note = rawComment.replace(/[^\\x20-\\x7E]+/g, ' ').replace(/\\s+/g, ' ').trim() || \`DoneGate launcher \${binName}\`;
  const candCellId = sanitizeId(pickStr(spec.npmCellId, spec.id, binName));
  const cellBinBase = join(skel.npmCellsDir, candCellId, 'node_modules', '.bin');
  const hasCellBin = Boolean(spec.npmCellId) || hasAnyBinFile(cellBinBase, binName);
  const npmBinBase = hasCellBin ? cellBinBase : join(skel.npmDir, 'node_modules', '.bin');
  const useNpmBin = Boolean(spec.npmBin === true || spec.kind === 'npm-cli' || hasCellBin || (!spec.distSubdir && hasAnyBinFile(npmBinBase, binName)));
  const relPosix = hasCellBin ? \`../npm-cells/\${candCellId}\` : '../npm', relWin = hasCellBin ? \`..\\\\npm-cells\\\\\${candCellId}\` : '..\\\\npm';
  const scripts = useNpmBin ? buildNpmCliLauncherScripts(binName, note, relPosix, relWin, existsSync(join(npmBinBase, \`\${binName}.exe\`))) : buildArchiveDistLauncherScripts(skel, spec, binName, note, isGradle);
  const batContent = assertPureAsciiBatch(normLf(scripts.batLines.join('\\n')).replace(/\\n/g, '\\r\\n'), \`\${binName}.bat\`);
  const posixPath = join(skel.binDir, binName), batPath = join(skel.binDir, \`\${binName}.bat\`), cmdPath = join(skel.binDir, \`\${binName}.cmd\`);
  writeFileSync(posixPath, normLf(scripts.shLines.join('\\n')), 'utf8'); try { chmodSync(posixPath, 0o755); } catch (e) { void e; }
  writeFileSync(batPath, batContent, 'ascii'); writeFileSync(cmdPath, batContent, 'ascii');
  return { ok: true, binName, mode: useNpmBin ? 'npm-cli' : 'archive-bin', npmCellId: hasCellBin ? candCellId : null, posixPath, batPath, cmdPath, relBin: \`workflows/.deps/_shared/.bin/\${binName}\` };
}
`;
}
