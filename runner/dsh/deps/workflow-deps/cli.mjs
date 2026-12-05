// 工作流共享底座免 401 CLI 子命令调度器
import { resolve } from 'node:path';
import { downloadWithRangeResume, repairGitRepoCleanIndex } from '../shared-pool-net.mjs';
import {
  reconcileSharedPoolOnRefresh, recordSharedPoolDepReady, verifyInstalledNpmPackage,
  verifySharedPoolLauncher, writeSharedPoolLaunchers
} from '../shared-pool-installer.mjs';
import { normalizeDepVer } from './items.mjs';
import { readWorkflowDepsStatus } from './inspect.mjs';

function wfdPullCliArg(argv, flag, fb = null) {
  const i = argv.indexOf(flag);
  if (i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--')) return argv[i + 1];
  return fb;
}

function wfdCliMarkReady(argv, root, workflowId) {
  const pull = (flag, fb = null) => wfdPullCliArg(argv, flag, fb);
  const id = pull('--id', null);
  if (!id) return { exitCode: 3, payload: { ok: false, error: 'mark-ready requires --id <depId>' } };
  const binName = pull('--bin-name', id);
  const kind = pull('--kind', '');
  const baseSpec = {
    id, label: pull('--label', ''), workflowLabel: pull('--workflow-label', ''), kind, pkg: pull('--pkg', ''),
    binName, workflowId, version: pull('--version', ''), detectedVersion: pull('--detected-version', undefined),
    pending: argv.includes('--pending'), tag: pull('--tag', ''), commit: pull('--commit', ''),
    repo: pull('--repo', ''), bin: pull('--bin', ''), distSubdir: pull('--dist', ''), trigger: 'cli-mark-ready'
  };
  if (argv.includes('--run-verify') && kind !== 'npm-lib') {
    const ver = verifySharedPoolLauncher(root, { id, binName });
    if (!ver.ok) return { exitCode: 1, payload: { ok: false, stage: 'verify', verification: ver } };
    const out = recordSharedPoolDepReady(root, {
      ...baseSpec,
      verified: { command: ver.command, output: ver.output, status: 'pass' }
    });
    return { exitCode: 0, payload: out };
  }
  const out = recordSharedPoolDepReady(root, {
    ...baseSpec,
    verifyCommand: pull('--verify-cmd', ''),
    verifyOutput: pull('--verify-output', 'pass')
  });
  return { exitCode: 0, payload: out };
}

function wfdCliWriteLaunchers(argv, root) {
  const pull = (flag, fb = null) => wfdPullCliArg(argv, flag, fb);
  const binName = pull('--bin', pull('--id', ''));
  const distSubdir = pull('--dist', '');
  const npmBin = argv.includes('--npm-bin') || pull('--kind', '') === 'npm-cli';
  if (!binName || (!distSubdir && !npmBin)) {
    return { exitCode: 3, payload: { ok: false, error: 'write-launchers requires --bin and (--dist or --npm-bin)' } };
  }
  const out = writeSharedPoolLaunchers(root, {
    binName, distSubdir, npmBin,
    posixEntryRel: pull('--posix-entry', null),
    winEntryRel: pull('--win-entry', null),
    comment: pull('--comment', '')
  });
  return { exitCode: 0, payload: out };
}

export function runWorkflowDepsCli(argv = process.argv.slice(2), defaultRoot = process.cwd()) {
  const cmd = String(argv[0] || 'status').trim();
  const pull = (flag, fb = null) => wfdPullCliArg(argv, flag, fb);
  const root = resolve(pull('--project', pull('--root', defaultRoot)));
  const workflowId = pull('--workflow', pull('--pack', null));

  if (cmd === 'mark-ready') return wfdCliMarkReady(argv, root, workflowId);
  if (cmd === 'verify-npm') {
    const pkg = pull('--pkg', pull('--id', ''));
    if (!pkg) return { exitCode: 3, payload: { ok: false, error: 'verify-npm requires --pkg' } };
    const res = verifyInstalledNpmPackage(root, pkg, workflowId);
    const want = normalizeDepVer(pull('--version', ''));
    const ok = res.ok && (!want || res.version === want);
    return { exitCode: ok ? 0 : 1, payload: { ...res, ok } };
  }
  if (cmd === 'refresh') {
    const rec = reconcileSharedPoolOnRefresh(root, workflowId, { trigger: 'cli-refresh' });
    const status = readWorkflowDepsStatus(root, workflowId);
    return { exitCode: 0, payload: { ok: true, refreshStamp: rec.refreshStamp, status } };
  }
  if (cmd === 'write-launchers') return wfdCliWriteLaunchers(argv, root);
  if (cmd === 'repair-git') {
    const repoArg = pull('--repo', '');
    if (!repoArg) return { exitCode: 3, payload: { ok: false, error: 'repair-git requires --repo' } };
    const out = repairGitRepoCleanIndex(resolve(root, repoArg));
    return { exitCode: out.ok ? 0 : 1, payload: out };
  }
  if (cmd === 'status') {
    const status = readWorkflowDepsStatus(root, workflowId);
    return { exitCode: 0, payload: { ok: true, status, refreshStamp: status.refreshStamp } };
  }
  return { exitCode: 3, payload: { ok: false, error: `Unknown subcommand: ${cmd}` } };
}

export function runWorkflowDepsMain(argv = process.argv.slice(2)) {
  try {
    if (argv[0] === 'download') {
      const root = resolve(wfdPullCliArg(argv, '--project', wfdPullCliArg(argv, '--root', process.cwd())));
      const url = wfdPullCliArg(argv, '--url', '');
      const dest = wfdPullCliArg(argv, '--dest', wfdPullCliArg(argv, '--out', ''));
      if (!url || !dest) {
        console.error(JSON.stringify({ ok: false, error: 'download requires --url and --dest' }));
        process.exit(3);
      }
      downloadWithRangeResume(url, resolve(root, dest), { expectedSha256: wfdPullCliArg(argv, '--sha256', '') }).then((out) => {
        console.log(JSON.stringify(out, null, 2));
        process.exit(0);
      }).catch((err) => {
        console.error(JSON.stringify({ ok: false, error: String(err.message || err) }));
        process.exit(1);
      });
      return;
    }
    const { exitCode, payload } = runWorkflowDepsCli(argv);
    console.log(JSON.stringify(payload, null, 2));
    process.exit(exitCode);
  } catch (err) {
    console.error(JSON.stringify({ ok: false, error: String(err.message || err) }));
    process.exit(1);
  }
}
