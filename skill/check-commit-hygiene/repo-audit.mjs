// 四维结构化提交门禁 — 全仓认知复杂度与 Python complexipy 审计伴生模块
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { loadHygieneBudgets } from '../commit-hygiene-metrics.mjs';

function hyFindComplexipyBin(root) {
  const isWin = process.platform === 'win32';
  const venvBins = isWin
    ? [
        join(root, '.venv', 'Scripts', 'complexipy.exe'),
        join(root, '.venv', 'Scripts', 'complexipy.cmd'),
        join(root, 'venv', 'Scripts', 'complexipy.exe'),
        join(root, 'venv', 'Scripts', 'complexipy.cmd')
      ]
    : [join(root, '.venv', 'bin', 'complexipy'), join(root, 'venv', 'bin', 'complexipy')];
  const hit = venvBins.find((p) => existsSync(p));
  if (hit) return hit;
  const w = spawnSync(isWin ? 'where.exe' : 'which', ['complexipy'], { encoding: 'utf8', windowsHide: true });
  if (w.status !== 0 || !(w.stdout || '').trim()) return null;
  const lines = w.stdout.trim().split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  return (isWin && lines.find((l) => /\.(exe|cmd|bat|com)$/i.test(l))) || lines[0] || null;
}

function hySpawnComplexipy(binCmd, args, cwd) {
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(binCmd)) {
    const q = (s) => (/[\s"&|<>^()=;,^%]/.test(s) ? `"${String(s).replace(/"/g, '""')}"` : String(s));
    const inner = [q(binCmd), ...args.map(q)].join(' ');
    return spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${inner}"`], {
      cwd, encoding: 'utf8', timeout: 60000, windowsHide: true, windowsVerbatimArguments: true
    });
  }
  return spawnSync(binCmd, args, { cwd, encoding: 'utf8', timeout: 60000, windowsHide: true });
}

function hyReadComplexipyJson(r, tmpOut) {
  let rawJsonText = (r.stdout || '').trim();
  if (!rawJsonText.startsWith('[') && !rawJsonText.startsWith('{')) {
    const jsonFile = readdirSync(tmpOut).find((n) => n.endsWith('.json'));
    if (jsonFile) rawJsonText = readFileSync(join(tmpOut, jsonFile), 'utf8').trim();
  }
  try {
    return { ok: true, parsed: JSON.parse(rawJsonText || '[]'), error: null };
  } catch (err) {
    return { ok: false, parsed: null, error: `complexipy JSON 解析失败：${err.message}` };
  }
}

function hyTryRunPythonComplexipyAudit(root, budgets) {
  const binCmd = hyFindComplexipyBin(root);
  if (!binCmd) return { ran: false, offenders: [], parseError: null };
  const tmpOut = mkdtempSync(join(tmpdir(), 'dg-cxpy-'));
  try {
    const r = hySpawnComplexipy(binCmd, [root, '--max-complexity-allowed', String(budgets.maxCognitiveComplexity), '--output-format', 'json'], tmpOut);
    if (r.error || (r.status !== 0 && r.status !== 1)) return { ran: false, offenders: [], parseError: r.error?.message || r.stderr || null };
    const decoded = hyReadComplexipyJson(r, tmpOut);
    if (!decoded.ok) return { ran: false, offenders: [], parseError: decoded.error };
    const rawList = Array.isArray(decoded.parsed) ? decoded.parsed : (decoded.parsed?.functions || []);
    const offenders = rawList.filter((fn) => Number(fn?.complexity ?? fn?.cognitive_complexity ?? 0) > budgets.maxCognitiveComplexity);
    return { ran: true, exitCode: r.status === 1 || offenders.length > 0 ? 1 : 0, offenders, parseError: null };
  } finally {
    rmSync(tmpOut, { recursive: true, force: true });
  }
}

function hyEmitPythonOnlyAuditCli(stats, pyRes, budgets, asJson) {
  if (asJson) {
    console.log(JSON.stringify({
      status: pyRes.ran ? (pyRes.exitCode === 0 ? 'PASS_PYTHON_COMPLEXIPY' : 'FAIL_PYTHON_COMPLEXIPY') : 'SKIPPED_PYTHON_UNSCANNED',
      budgets: { warnCog: budgets.warnCognitiveComplexity, maxCog: budgets.maxCognitiveComplexity },
      scannedJsFiles: 0, detectedPyFiles: stats.detectedPyFiles, pyOffenders: pyRes.offenders, hardViolationFiles: pyRes.offenders.length, items: []
    }, null, 2));
    return pyRes.ran ? pyRes.exitCode : 3;
  }
  if (!pyRes.ran) {
    console.log(`RESULT: SKIPPED 未扫描到 JS/TS 文件（scanned=0），但检测到 ${stats.detectedPyFiles} 个 .py 文件且本机/项目 .venv 未装 complexipy——拒绝假 PASS（请安装 uv tool install complexipy 或通过 Python 治理流审计）`);
    return 3;
  }
  console.log(pyRes.exitCode === 0
    ? `RESULT: PASS 已通过 complexipy 审计 ${stats.detectedPyFiles} 个 Python 文件，全部函数认知复杂度 ≤${budgets.maxCognitiveComplexity}`
    : `RESULT: FAIL complexipy 检出 ${pyRes.offenders.length} 个 Python 函数认知复杂度超过硬顶 ${budgets.maxCognitiveComplexity}`);
  return pyRes.exitCode;
}

function hyPrintSingleFileReport(r, verbose) {
  if (r.isMechanicalShard) console.log(`  ✗ [C4机械切片] ${r.file} → 禁止按字母/序号切碎代码文件`);
  for (const f of r.overMaxFns) console.log(`  ✗ [超硬顶] ${r.file} · ${f.name} (L${f.startLine}-L${f.endLine}) 认知复杂度=${f.cognitiveComplexity} (嵌套=${f.maxNesting})`);
  for (const g of r.golfingIssues) console.log(`  ✗ [C4g压行] ${r.file}:L${g.line} (${g.kind} count=${g.count}) → ${g.preview}`);
  if (!verbose) return;
  for (const f of r.warnFns) console.log(`  ⚠ [软预警] ${r.file} · ${f.name} (L${f.startLine}-L${f.endLine}) 认知复杂度=${f.cognitiveComplexity}`);
}

function hyPrintAuditReportLines(report, pyRes, verbose) {
  for (const r of report) hyPrintSingleFileReport(r, verbose);
  for (const pf of pyRes.offenders) {
    console.log(`  ✗ [Python超硬顶] ${pf.path || pf.file || ''} · ${pf.function_name || pf.name || ''} 认知复杂度=${pf.complexity ?? pf.cognitive_complexity}`);
  }
}

function hyResolveRepoAuditStatus(scannedJsFiles, totalHardViolations, pyUnscannedMixed) {
  if (scannedJsFiles === 0) return 'SKIPPED_NO_FILES';
  if (totalHardViolations > 0) return 'FAIL';
  return pyUnscannedMixed ? 'PARTIAL_PYTHON_UNSCANNED' : 'PASS';
}

function hyPrintRepoAuditText(stats, pyRes, budgets, report, totalHardViolations, pyUnscannedMixed, verbose) {
  const pyPart = stats.detectedPyFiles > 0 ? `，检出 Python ${stats.detectedPyFiles} 个文件` : '';
  console.log(`=== DoneGate 四维标准全仓扫描（已扫 JS/TS ${stats.scannedJsFiles} 个文件${pyPart}，认知复杂度预警 >${budgets.warnCognitiveComplexity} / 硬顶 >${budgets.maxCognitiveComplexity} + 反压行 C4g） ===`);
  hyPrintAuditReportLines(report, pyRes, verbose);
  if (stats.scannedJsFiles === 0) { console.log('RESULT: SKIPPED 仓库内未检出可扫描源码文件（0 files scanned）'); return 0; }
  if (pyUnscannedMixed && totalHardViolations === 0) {
    console.log(`RESULT: SKIPPED JS/TS 通过但仓库还含 ${stats.detectedPyFiles} 个 .py 文件未装 complexipy——拒绝混合仓假 PASS`);
    return 3;
  }
  console.log(totalHardViolations === 0
    ? `RESULT: PASS 全仓源码 100% 符合四维认知复杂度（≤${budgets.maxCognitiveComplexity}）与反压行标准（软预警文件 ${report.length} 个）`
    : `RESULT: FAIL 共 ${totalHardViolations} 项存在超硬顶高复杂度函数或压行违规`);
  return totalHardViolations > 0 ? 1 : (pyUnscannedMixed ? 3 : 0);
}

export function runRepoFourDimAuditCli(root, argv, auditRepository4D) {
  const budgets = loadHygieneBudgets(root);
  const stats = auditRepository4D(root, budgets);
  const report = stats.items;
  const hardFiles = report.filter((r) => r.overMaxFns.length > 0 || r.golfingIssues.length > 0 || r.isMechanicalShard);
  const pyRes = stats.detectedPyFiles > 0 ? hyTryRunPythonComplexipyAudit(root, budgets) : { ran: false, offenders: [], parseError: null };
  const asJson = argv.includes('--json');

  if (stats.scannedJsFiles === 0 && stats.detectedPyFiles > 0) {
    return hyEmitPythonOnlyAuditCli(stats, pyRes, budgets, asJson);
  }

  const pyUnscannedMixed = stats.detectedPyFiles > 0 && !pyRes.ran;
  const totalHardViolations = hardFiles.length + pyRes.offenders.length;
  const finalExit = totalHardViolations > 0 ? 1 : (pyUnscannedMixed ? 3 : 0);
  if (asJson) {
    const status = hyResolveRepoAuditStatus(stats.scannedJsFiles, totalHardViolations, pyUnscannedMixed);
    console.log(JSON.stringify({
      status, budgets: { warnCog: budgets.warnCognitiveComplexity, maxCog: budgets.maxCognitiveComplexity },
      scannedJsFiles: stats.scannedJsFiles, detectedPyFiles: stats.detectedPyFiles,
      pyAuditRan: pyRes.ran, pyOffenders: pyRes.offenders, hardViolationFiles: totalHardViolations, items: report
    }, null, 2));
    return finalExit;
  }
  return hyPrintRepoAuditText(stats, pyRes, budgets, report, totalHardViolations, pyUnscannedMixed, argv.includes('--verbose'));
}
