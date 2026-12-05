// 工作流运行期 Git diff 统计、写范围越界守卫、洁净工作区前置核验与隔离 Worktree 沙箱准备
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { normalizeLf, normalizeSlashes } from '../../deps/index.mjs';
import { AUTOPILOT_BREAKER_CODES, saveAutopilotCheckpoint, tripAutopilotBreaker } from '../autopilot-state.mjs';
import { cleanGitEnv, prepareAutopilotWorktree } from '../autopilot-worktree.mjs';

function wfrIsInternalRuntimePath(normPath) {
  return normPath.startsWith('.donegate/') || normPath.startsWith('workflows/.deps/');
}

function wfrAccumulateNumstatStdout(stdout, files) {
  let added = 0;
  let removed = 0;
  for (const line of normalizeLf(stdout).split('\n').filter(Boolean)) {
    const [a, d, f] = line.split('\t');
    if (!f) continue;
    const norm = normalizeSlashes(f.trim());
    if (wfrIsInternalRuntimePath(norm)) continue;
    files.add(norm);
    if (/^\d+$/.test(a)) added += Number(a);
    if (/^\d+$/.test(d)) removed += Number(d);
  }
  return { added, removed };
}

function wfrCollectUntrackedFiles(stdout, files) {
  for (const u of normalizeLf(stdout).split('\n').map((s) => s.trim()).filter(Boolean)) {
    const norm = normalizeSlashes(u);
    if (!wfrIsInternalRuntimePath(norm)) files.add(norm);
  }
}

export function collectGitDiffStats(cwd) {
  const gitOpts = { encoding: 'utf8', env: cleanGitEnv(), windowsHide: true };
  const r = spawnSync('git', ['-C', cwd, '-c', 'core.quotepath=false', 'diff', '--numstat', 'HEAD'], gitOpts);
  const rFallback = r.status === 0 ? r : spawnSync('git', ['-C', cwd, '-c', 'core.quotepath=false', 'diff', '--numstat'], gitOpts);
  const files = new Set();
  const counts = rFallback.status === 0
    ? wfrAccumulateNumstatStdout(rFallback.stdout, files)
    : { added: 0, removed: 0 };
  const untracked = spawnSync('git', ['-C', cwd, '-c', 'core.quotepath=false', 'ls-files', '--others', '--exclude-standard'], gitOpts);
  if (untracked.status === 0) {
    wfrCollectUntrackedFiles(untracked.stdout, files);
  }
  return { files: [...files], added: counts.added, removed: counts.removed };
}

export function checkWriteScopeMandate(files, allowedScopes, platform = process.platform) {
  if (!Array.isArray(allowedScopes) || allowedScopes.length === 0) return { ok: true, violated: [] };
  const fold = (s) => (platform === 'win32' ? s.toLowerCase() : s);
  const cleanScopes = allowedScopes.map((s) => fold(normalizeSlashes(s).replace(/^\.\//, '')));
  if (cleanScopes.includes('') || cleanScopes.includes('./')) return { ok: true, violated: [] };
  const violated = files.filter((rawFile) => {
    const f = fold(normalizeSlashes(rawFile).replace(/^\.\//, ''));
    return !cleanScopes.some((s) => (s.endsWith('/') ? f.startsWith(s) : (f === s || f.startsWith(s + '/'))));
  });
  return { ok: violated.length === 0, violated };
}

export function wfrCheckCleanGitPrecondition(root, cp, runId, logEvent) {
  const st = spawnSync('git', ['-C', root, 'status', '--porcelain'], { encoding: 'utf8', env: cleanGitEnv(), windowsHide: true });
  if (st.status === 0 && st.stdout.trim() === '') return null;
  tripAutopilotBreaker(root, cp, {
    code: AUTOPILOT_BREAKER_CODES.DIRTY_WORKTREE_FAULT,
    nodeId: cp.cursorNodeId,
    reason: '挂机前检测到脏工作区或未提交文件，已触发安全隔离熔断'
  });
  logEvent({ type: 'dock_item', item: { id: runId, kind: 'blocked', tone: 'bad', title: cp.morningSummaryLine } });
  return { ok: false, exitCode: 3, code: AUTOPILOT_BREAKER_CODES.DIRTY_WORKTREE_FAULT, state: cp.state, reason: cp.breaker.reason, runId, checkpoint: cp };
}

export function wfrSetupWorktreeSandbox(root, runId, ticket, existingCp, cp, hooks) {
  const wantSandbox = hooks.useWorktreeSandbox === true || Boolean(existingCp?.sandboxWorktree?.active);
  const wtInfo = wantSandbox ? prepareAutopilotWorktree(root, runId) : { ok: false };
  const fallbackCwd = ticket?.worktreePath ? resolve(root, ticket.worktreePath) : root;
  const workCwd = wtInfo.ok ? wtInfo.worktreePath : fallbackCwd;
  if (wtInfo.ok) {
    cp.sandboxWorktree = { active: true, status: 'running', worktreePath: wtInfo.relWorktreePath, branchName: wtInfo.branchName };
    saveAutopilotCheckpoint(root, cp);
  }
  return { wtInfo, workCwd };
}
