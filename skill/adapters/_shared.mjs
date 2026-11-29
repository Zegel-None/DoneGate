// 适配器层唯一公共运行器（Adapter Protocol v1.1 · IoC 模板底座，仅依赖 Node 内置模块）
//
// 为什么存在本模块：
//   消除全部具体适配器（以 adapters.registry.json 为准）里重复手搓的参数解析、--stage/--checked-by 越权拦截、注册表校验、
//   跨平台二进制查找与版本提取、semver 范围核对、git 脏树拒收、SHA-256 哈希与严格九字段落盘。
//   所有具体适配器禁止直接 import node:crypto 或 node:child_process，必须统一调用 runAdapter。
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ADAPTERS_REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

export const shaBytes = (buf) => createHash('sha256').update(buf).digest('hex');

export function fail(code, msg) {
  console.error(msg);
  process.exit(code);
}

export function semverInRange(version, range) {
  const m = String(version || '').match(/^(\d+)\.(\d+)\.(\d+)/);
  const rm = String(range || '').match(/^>=(\d+)\.(\d+)\.(\d+)\s+<(\d+)\.(\d+)\.(\d+)$/);
  if (!m || !rm) return false;
  const cmp = (a, b) => (a[0] !== b[0] ? a[0] - b[0] : a[1] !== b[1] ? a[1] - b[1] : a[2] - b[2]);
  const cur = [+m[1], +m[2], +m[3]];
  return cmp(cur, [+rm[1], +rm[2], +rm[3]]) >= 0 && cmp(cur, [+rm[4], +rm[5], +rm[6]]) < 0;
}

export function parseJsonOrFail(rawText, label) {
  try {
    return JSON.parse(rawText);
  } catch (e) {
    fail(3, `${label} 输出 JSON 截断或损坏：${e.message}`);
  }
}

export function withTempDir(prefix, fn) {
  const d = mkdtempSync(join(tmpdir(), prefix));
  try {
    return fn(d);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
}

export function hashInputFiles(rootDir, relPaths, missingLabel = '输入文件') {
  const inputs = [];
  for (const fp of relPaths) {
    const norm = String(fp).replace(/\\/g, '/');
    const abs = resolve(rootDir, norm);
    if (!existsSync(abs)) fail(3, `${missingLabel}不存在：${norm}`);
    let buf;
    try { buf = readFileSync(abs); } catch { fail(3, `${missingLabel}不可读：${norm}`); }
    inputs.push({ path: norm, sha256: shaBytes(buf), bytes: buf.length, buffer: buf });
  }
  return inputs;
}

export function checkFreshFileOrFail(absPath, displayRel, dryRun, headCommitSec, stalePrefix = '陈旧报告退 3') {
  if (!existsSync(absPath)) fail(3, `报告不存在：${displayRel}`);
  let st, buf;
  try { st = statSync(absPath); buf = readFileSync(absPath); } catch (e) { fail(3, `报告不可读：${e.message}`); }
  if (!dryRun && headCommitSec > 0 && st.mtimeMs <= headCommitSec * 1000) {
    fail(3, `${stalePrefix}：${displayRel} 修改时间早于或等于 HEAD 提交时间`);
  }
  return buf;
}

export function buildWinBatchSpawn(batPath, args = []) {
  const quoteCmd = (raw) => {
    const s = String(raw ?? '');
    if (!s) return '""';
    return /[\s"&|<>^()=;,^%]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const inner = [quoteCmd(batPath), ...args.map(quoteCmd)].join(' ');
  return {
    cmd: process.env.ComSpec || 'cmd.exe',
    args: ['/d', '/s', '/c', `"${inner}"`],
    extraOpts: { windowsVerbatimArguments: true, windowsHide: true }
  };
}

function adpShBuildExecEntry(cmdPath) {
  const isWinBatch = process.platform === 'win32' && /\.(cmd|bat)$/i.test(cmdPath);
  return { cmd: cmdPath, prefixArgs: [], isWinBatch };
}

function adpShProbeSystemPath(spec) {
  const finder = process.platform === 'win32' ? 'where.exe' : 'which';
  const w = spawnSync(finder, [spec], { encoding: 'utf8', windowsHide: true });
  if (w.status !== 0 || !(w.stdout || '').trim()) return null;
  const lines = w.stdout.trim().split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (process.platform !== 'win32') return adpShBuildExecEntry(lines[0]);
  const winExec = lines.find((l) => /\.(exe|cmd|bat|com)$/i.test(l));
  if (winExec) return adpShBuildExecEntry(winExec);
  const firstExt = lines.find((l) => /\.[A-Za-z0-9]+$/.test(l));
  return firstExt ? { cmd: firstExt, prefixArgs: [], isWinBatch: false } : null;
}

function adpShBuildFallbackList(spec, fallbackCandidates) {
  const isWin = process.platform === 'win32';
  const home = process.env.USERPROFILE || homedir();
  const appDataNpm = isWin && process.env.APPDATA ? join(process.env.APPDATA, 'npm') : null;
  return [
    ...fallbackCandidates,
    ...(appDataNpm ? [join(appDataNpm, spec + '.cmd'), join(appDataNpm, spec + '.exe')] : []),
    join(home, 'bin', isWin ? spec + '.exe' : spec),
    isWin ? join(home, 'bin', spec + '.cmd') : null,
    join(home, '.local', 'bin', isWin ? spec + '.exe' : spec)
  ];
}

function adpShBuildProjectVenvCandidates(spec, rootDir) {
  if (!rootDir) return [];
  const isWin = process.platform === 'win32';
  const binNames = isWin ? [spec + '.exe', spec + '.cmd', spec + '.bat'] : [spec];
  const sharedRoot = join(rootDir, 'workflows', '.deps', '_shared');
  const venvDirs = [
    ...(isWin
      ? [join(rootDir, '.venv', 'Scripts'), join(rootDir, 'venv', 'Scripts'), join(sharedRoot, 'venv', 'Scripts')]
      : [join(rootDir, '.venv', 'bin'), join(rootDir, 'venv', 'bin'), join(sharedRoot, 'venv', 'bin')]),
    join(sharedRoot, '.bin'),
    join(sharedRoot, 'npm', 'node_modules', '.bin'),
    join(sharedRoot, 'npm-cells', spec, 'node_modules', '.bin')
  ];
  const out = [];
  for (const d of venvDirs) for (const bn of binNames) out.push(join(d, bn));
  return out;
}

// 跨平台解析可执行文件路径（显式路径 → 项目 .venv → PATH → 常见用户安装目录）
export function resolveExecutable(spec, fallbackCandidates = [], rootDir = null, opts = {}) {
  const explicitOnly = Boolean(opts.explicitOnly);
  if (/[\\/]/.test(spec)) {
    if (existsSync(spec)) return adpShBuildExecEntry(spec);
    if (rootDir) {
      const fromRoot = resolve(rootDir, spec);
      if (existsSync(fromRoot)) return adpShBuildExecEntry(fromRoot);
    }
    return null;
  }
  if (!explicitOnly) {
    for (const vc of adpShBuildProjectVenvCandidates(spec, rootDir)) {
      if (vc && existsSync(vc)) return adpShBuildExecEntry(vc);
    }
  }
  const fromPath = adpShProbeSystemPath(spec);
  if (fromPath) return fromPath;
  if (explicitOnly) return null;
  for (const c of adpShBuildFallbackList(spec, fallbackCandidates)) {
    if (c && existsSync(c)) return adpShBuildExecEntry(c);
  }
  return null;
}

export function readFirstJsonInDir(dirPath) {
  try {
    const files = readdirSync(dirPath).filter((f) => /\.json$/i.test(f)).sort();
    return files.length > 0 ? readFileSync(join(dirPath, files[0]), 'utf8') : null;
  } catch (err) {
    void err;
    return null;
  }
}

function adpShCreateArgHelpers(argv) {
  if (argv.includes('--stage') || argv.includes('--checked-by')) {
    fail(2, '协议违规：禁止传入 --stage 或 --checked-by（仅从 registry 抄录）');
  }
  const arg = (k, d = null) => {
    const i = argv.indexOf(k);
    return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d;
  };
  const hasFlag = (k) => argv.includes(k);
  const rawArgAfter = (k) => {
    const i = argv.indexOf(k);
    return i >= 0 ? (argv[i + 1] ?? '') : null;
  };
  return { arg, hasFlag, rawArgAfter };
}

function adpShIsValidCheckedBy(checkedBy) {
  const isRef = (cb) => typeof cb === 'string' && /^[^/]+\/[^/]+$/.test(cb);
  if (Array.isArray(checkedBy)) return checkedBy.length > 0 && checkedBy.every(isRef);
  return isRef(checkedBy);
}

function adpShValidateLocalCapDoc(capPath, doc, spec, registryId) {
  const normCap = capPath.replace(/\\/g, '/');
  const isLocalPath = normCap.includes('/workflows/bricks/') || normCap.includes('/.donegate/bricks/');
  if (!doc || (doc.localPlugin !== true && !isLocalPath)) return null;
  if (doc.tool && doc.tool !== spec.tool) return null;
  const stage = Number(doc.stage) || 4;
  const expectedId = doc.registryId || `${spec.tool}@stage${stage}`;
  if (registryId !== expectedId) fail(2, '未在本地插件 capabilities.json 匹配的 --registry-id：' + registryId);
  if (!Array.isArray(doc.blindSpots) || doc.blindSpots.length === 0) fail(2, '本地插件必须声明非空 blindSpots[]：' + spec.tool);
  return {
    id: expectedId, tool: spec.tool, stage, role: doc.role === 'hard' ? 'hard' : 'soft',
    checkedBy: doc.checkedBy || 'local/workflow', protocolVersion: doc.protocolVersion || '1.2',
    testedToolRange: doc.testedToolRange || '>=0.0.0 <999.0.0', blindSpots: doc.blindSpots
  };
}

function adpShTryLoadLocalPluginEntry(rootDir, spec, registryId) {
  const scriptDir = process.argv[1] ? dirname(resolve(process.argv[1])) : '';
  const candidates = [
    scriptDir ? join(scriptDir, 'capabilities.json') : '',
    join(rootDir, 'workflows', 'bricks', spec.tool, 'capabilities.json'),
    join(rootDir, '.donegate', 'bricks', spec.tool, 'capabilities.json')
  ].filter(Boolean);
  for (const capPath of candidates) {
    if (!existsSync(capPath)) continue;
    let doc;
    try { doc = JSON.parse(readFileSync(capPath, 'utf8')); } catch (e) { fail(2, '本地插件 capabilities.json 损坏：' + e.message); }
    const hit = adpShValidateLocalCapDoc(capPath, doc, spec, registryId);
    if (hit) return hit;
  }
  return null;
}

function adpShLoadRegistryEntry(rootDir, spec, registryId) {
  const localEntry = adpShTryLoadLocalPluginEntry(rootDir, spec, registryId);
  const regPath = existsSync(join(rootDir, 'adapters.registry.json'))
    ? join(rootDir, 'adapters.registry.json')
    : join(ADAPTERS_REPO, 'adapters.registry.json');
  let entry = localEntry;
  if (!entry) {
    let reg;
    try { reg = JSON.parse(readFileSync(regPath, 'utf8')); } catch (e) { fail(2, 'adapters.registry.json 不可读或损坏：' + e.message); }
    entry = Array.isArray(reg.adapters) ? reg.adapters.find((a) => a.id === registryId && a.tool === spec.tool) : null;
  }
  if (!entry) fail(2, '未在 adapters.registry.json 登记的 --registry-id：' + registryId);
  const validStage = Number.isInteger(entry.stage) && entry.stage >= 1 && entry.stage <= 20;
  const badProto = entry.protocolVersion !== '1.1' && entry.protocolVersion !== '1.2';
  if (badProto || !validStage || !adpShIsValidCheckedBy(entry.checkedBy)) {
    fail(2, 'registry 条目协议版本或字段非法：' + registryId);
  }
  return entry;
}

function adpShCreateBinRunner(resolved, rootDir, customEnv, timeoutMs) {
  return (args, opts = {}) => {
    const baseOpts = {
      cwd: opts.cwd || rootDir,
      env: opts.env ? { ...customEnv, ...opts.env } : customEnv,
      encoding: 'utf8',
      maxBuffer: opts.maxBuffer || 64 * 1024 * 1024,
      timeout: opts.timeout || timeoutMs,
      windowsHide: true
    };
    if (resolved.isWinBatch) {
      const wb = buildWinBatchSpawn(resolved.cmd, args);
      return spawnSync(wb.cmd, wb.args, { ...baseOpts, ...wb.extraOpts });
    }
    return spawnSync(resolved.cmd, [...resolved.prefixArgs, ...args], baseOpts);
  };
}

function adpShReadPackageVersionFallback(rootDir) {
  const pkgPath = join(rootDir, 'package.json');
  if (!existsSync(pkgPath)) return '1.0.0';
  try {
    return JSON.parse(readFileSync(pkgPath, 'utf8')).version || '1.0.0';
  } catch (err) {
    void err;
    return '1.0.0';
  }
}

function adpShResolveRuntimeAndVersion(spec, rootDir, arg, hasFlag, entry) {
  if (typeof spec.resolveVersion === 'function') {
    return { runBin: null, toolVer: spec.resolveVersion({ arg, rootDir, repoDir: ADAPTERS_REPO, entry, fail }) };
  }
  if (spec.mode === 'artifact' || spec.mode === 'knowledge' || spec.mode === 'custom') {
    return { runBin: null, toolVer: arg('--tool-version', adpShReadPackageVersionFallback(rootDir)) };
  }
  const defaultBin = spec.defaultBin || spec.tool;
  const hasExplicitBin = hasFlag('--bin');
  const binSpec = arg('--bin', defaultBin);
  const customEnv = spec.env ? { ...process.env, ...spec.env } : process.env;
  const fallbacks = hasExplicitBin ? [] : (typeof spec.binFallbacks === 'function' ? spec.binFallbacks(homedir()) : []);
  const resolved = resolveExecutable(binSpec, fallbacks, rootDir, { explicitOnly: hasExplicitBin });
  if (!resolved) fail(3, `${defaultBin} 不可用 / ${defaultBin} 不在 PATH：${binSpec}`);

  const runBin = adpShCreateBinRunner(resolved, rootDir, customEnv, spec.timeoutMs || 120000);
  const verR = runBin(spec.versionArgs || ['--version'], { timeout: 20000 });
  if (verR.error || verR.status !== 0) fail(3, `${defaultBin} 不可用 / ${defaultBin} 不在 PATH：${binSpec}`);
  const verMatch = ((verR.stdout || '') + (verR.stderr || '')).match(/(\d+\.\d+\.\d+)/);
  if (!verMatch) fail(3, `无法解析 ${defaultBin} 版本`);
  return { runBin, toolVer: verMatch[1] };
}

function adpShReadGitAnchor(rootDir, dryRun) {
  let anchor = { head: null, worktreeHash: null, isDirty: false };
  let headCommitSec = 0;
  if (dryRun) return { anchor, headCommitSec };
  const git = (a) => spawnSync('git', ['-C', rootDir, ...a], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  const st = git(['status', '--porcelain']);
  if (st.status !== 0 || st.stdout.trim() !== '') fail(3, '脏树或非 git 仓库拒收退 3');
  const h = git(['rev-parse', 'HEAD']);
  const wt = git(['rev-parse', 'HEAD^{tree}']);
  const ct = git(['log', '-1', '--format=%ct']);
  if (h.status !== 0 || wt.status !== 0) fail(3, '读取 git HEAD/tree 失败');
  anchor = { head: h.stdout.trim(), worktreeHash: wt.stdout.trim(), isDirty: false };
  if (ct.status === 0) headCommitSec = Number(ct.stdout.trim()) || 0;
  return { anchor, headCommitSec };
}

function adpShBuildRawArtifact(spec, res, outDir, relPath) {
  if (res.existingReportAbs) {
    const repBuf = res.existingReportBuf || readFileSync(res.existingReportAbs);
    return {
      rawWriteTarget: null,
      rawBuf: null,
      rawArtifact: { path: relPath(res.existingReportAbs), sha256: shaBytes(repBuf), kind: res.rawKind || `${spec.tool}-raw`, bytes: repBuf.length }
    };
  }
  const rawWriteTarget = join(outDir, res.rawFileName || `raw-${spec.tool}.json`);
  const rawStr = typeof res.rawContent === 'string' ? res.rawContent : JSON.stringify(res.rawJson ?? {}, null, 2) + '\n';
  const rawBuf = Buffer.isBuffer(res.rawContent) ? res.rawContent : Buffer.from(rawStr, 'utf8');
  return {
    rawWriteTarget,
    rawBuf,
    rawArtifact: { path: relPath(rawWriteTarget), sha256: shaBytes(rawBuf), kind: res.rawKind || `${spec.tool}-raw`, bytes: rawBuf.length }
  };
}

function adpShHashExtraArtifacts(extraArtifacts, rootDir, relPath, tool) {
  return (extraArtifacts || []).map((ea) => {
    const absEa = resolve(rootDir, ea.path);
    if (!existsSync(absEa)) fail(3, `生成产物不存在：${ea.path}`);
    const eaBuf = readFileSync(absEa);
    return { path: relPath(absEa), sha256: shaBytes(eaBuf), kind: ea.kind || `${tool}-artifact`, bytes: eaBuf.length };
  });
}

function adpShParseJsonEnv(envKey, fallback) {
  const raw = process.env[envKey];
  if (!raw) return fallback;
  try { return JSON.parse(raw); } catch { return fallback; }
}

function adpShCreateSlotReader(rootDir, inSlots, arg) {
  return (slotId, fallbackFlag = '--input', defaultRel = '') => {
    const slotArr = slotId === '*' ? inSlots?._all : inSlots?.[slotId];
    const wiredPaths = Array.isArray(slotArr) && slotArr.length > 0
      ? slotArr.map((x) => x.path).filter(Boolean)
      : (Array.isArray(inSlots?._all) && inSlots._all.length > 0 && !arg(fallbackFlag) ? inSlots._all.map((x) => x.path).filter(Boolean) : []);
    const relList = wiredPaths.length > 0
      ? wiredPaths
      : String(arg(fallbackFlag, defaultRel) || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (relList.length === 0) fail(3, `输入端口(${slotId})未接收到上游产物且未提供 ${fallbackFlag}`);
    return hashInputFiles(rootDir, relList, `输入端口(${slotId})`);
  };
}

function adpShCreateReadRawOverride(rootDir, arg) {
  return (flagName = '--raw-report') => {
    const ov = arg(flagName);
    if (!ov) return null;
    const abs = resolve(rootDir, ov);
    if (!existsSync(abs)) fail(3, `${flagName.replace(/^--/, '')} 不存在：${ov}`);
    try { return readFileSync(abs, 'utf8'); } catch { fail(3, `${flagName.replace(/^--/, '')} 不可读`); }
  };
}

export function runAdapter(spec) {
  const argv = process.argv.slice(2);
  const { arg, hasFlag, rawArgAfter } = adpShCreateArgHelpers(argv);

  const dryRun = hasFlag('--dry-run');
  const rootDir = resolve(arg('--root', process.cwd()));
  const registryId = spec.requireRegistryId ? arg('--registry-id') : arg('--registry-id', spec.defaultRegistryId || `${spec.tool}@stage4`);
  if (!registryId) fail(2, '缺少必填参数 --registry-id');

  const entry = adpShLoadRegistryEntry(rootDir, spec, registryId);
  if (typeof spec.validateArgs === 'function') spec.validateArgs({ argv, arg, hasFlag, rawArgAfter, fail });

  const { runBin, toolVer } = adpShResolveRuntimeAndVersion(spec, rootDir, arg, hasFlag, entry);
  if (spec.enforceTestedRange && !semverInRange(toolVer, entry.testedToolRange)) {
    fail(3, `${spec.tool} 版本 ${toolVer} 超出 testedToolRange (${entry.testedToolRange})`);
  }

  const { anchor, headCommitSec } = adpShReadGitAnchor(rootDir, dryRun);
  const outPath = resolve(rootDir, arg('--out', `.donegate/adapters/${spec.tool}/claim.json`));
  const outDir = dirname(outPath);
  const relPath = (p) => relative(rootDir, p).replace(/\\/g, '/');
  const obsPath = join(outDir, 'observation.json');
  const anchorPath = join(outDir, 'git-anchor.json');

  const inSlots = adpShParseJsonEnv('DG_IN_ARTIFACTS', {});
  const upstreamObs = adpShParseJsonEnv('DG_UPSTREAM_OBSERVATIONS', {});
  const res = spec.collect({
    arg, hasFlag, rawArgAfter, dryRun, rootDir, repoDir: ADAPTERS_REPO,
    entry, toolVer, headCommitSec, outDir, obsRelPath: relPath(obsPath), relPath,
    inSlots, upstreamObs, readSlotFiles: adpShCreateSlotReader(rootDir, inSlots, arg),
    runBin, fail, parseJsonOrFail, withTempDir, hashInputFiles, checkFreshFileOrFail,
    readRawOverride: adpShCreateReadRawOverride(rootDir, arg)
  });

  const obsBuf = Buffer.from(JSON.stringify(res.observation, null, 2) + '\n', 'utf8');
  const anchorBuf = Buffer.from(JSON.stringify(anchor, null, 2) + '\n', 'utf8');
  const { rawArtifact, rawWriteTarget, rawBuf } = adpShBuildRawArtifact(spec, res, outDir, relPath);

  const claimObj = {
    stage: entry.stage,
    tool: entry.tool,
    version: toolVer,
    role: entry.role || spec.defaultRole || 'soft',
    inputs: (res.inputs || []).map((i) => ({ path: i.path, sha256: i.sha256 })),
    artifacts: [
      rawArtifact,
      ...adpShHashExtraArtifacts(res.extraArtifacts, rootDir, relPath, spec.tool),
      { path: relPath(obsPath), sha256: shaBytes(obsBuf), kind: res.obsKind || `${spec.tool}-observation`, bytes: obsBuf.length },
      { path: relPath(anchorPath), sha256: shaBytes(anchorBuf), kind: 'git-anchor', bytes: anchorBuf.length }
    ],
    claims: Array.isArray(res.claims) ? res.claims : [{ text: res.claimText, checkedBy: entry.checkedBy }],
    unresolved: (res.unresolved || []).map((u) => (typeof u === 'string' ? { text: u, stage: entry.stage } : u)),
    degradedTo: res.degradedTo || spec.degradedTo
  };

  if (dryRun) {
    console.log(JSON.stringify({ observation: res.observation, claim: claimObj }, null, 2));
    process.exit(0);
  }
  mkdirSync(outDir, { recursive: true });
  if (rawWriteTarget && rawBuf) writeFileSync(rawWriteTarget, rawBuf);
  writeFileSync(obsPath, obsBuf);
  writeFileSync(anchorPath, anchorBuf);
  writeFileSync(outPath, JSON.stringify(claimObj, null, 2) + '\n');
  console.log(`产出声明：${relPath(outPath)}${res.summaryLog ? `（${res.summaryLog}）` : ''}`);
  process.exit(0);
}

export { runAdapter as runMortarAdapter };
