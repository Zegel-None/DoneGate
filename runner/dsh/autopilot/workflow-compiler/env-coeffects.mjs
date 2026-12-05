// 治理工作流环境能力探针（Coeffects）、Git 变更域感知与默认流/项目 Overlay 发现读取
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJsonStrict } from '../../../../skill/io.mjs';
import { GOVERNANCE_OVERRIDES_REL, probeTreeSitterWasmCell } from '../../../core/contract.mjs';
import { aosProbeOsSandbox } from '../autopilot-os-sandbox.mjs';
import { uleResolvePlaywrightModule } from '../ui-live-evaluator.mjs';

const DG_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
export const GOVERNANCE_DEFAULTS_REL = 'workflows/defaults';

const WFC_DIFF_CODE_RE = /\.(?:mjs|cjs|js|ts|tsx|jsx|py|go|rs)$/i;
const WFC_DIFF_TEST_RE = /(?:^|\/)(?:tests?|__tests__|spec)\/|(?:\.(?:test|spec)|[-_]fixtures?|-self-test)\.[a-z0-9]+$|(?:^|\/)test_[^/]+\.py$|_test\.(?:go|rs)$/i;
const WFC_DIFF_CONTRACT_RE = /^(?:contracts\/|INTENT\.md$|CONSTRAINTS\.md$|decisions\/)/;
const WFC_DIFF_HOOK_SCRIPT_RE = /^(?:\.githooks\/|skill\/|scripts\/)|\.(?:sh|bash|cmd|ps1)$/i;
const WFC_DIFF_DEPS_CFG_RE = /(?:^|\/)(?:package\.json|package-lock\.json|pnpm-lock\.yaml|pyproject\.toml|requirements[^/]*\.txt|Cargo\.toml|go\.mod|thresholds\.json|\.dependency-cruiser\.[a-z]+)$/i;

function wfcDirHasExtFile(dirPath, extRe) {
  if (!existsSync(dirPath)) return false;
  try {
    return readdirSync(dirPath).some((name) => extRe.test(name));
  } catch (err) {
    void err;
    return false;
  }
}

function wfcDetectPythonProject(root) {
  if (['pyproject.toml', 'requirements.txt', 'setup.py', 'Pipfile'].some((f) => existsSync(join(root, f)))) return true;
  return wfcDirHasExtFile(root, /\.py$/i) || wfcDirHasExtFile(join(root, 'src'), /\.py$/i);
}

function wfcDetectJsProject(root) {
  if (existsSync(join(root, 'package.json'))) return true;
  return ['src', 'runner', 'lib'].some((d) => wfcDirHasExtFile(join(root, d), /\.(?:mjs|cjs|js|ts|tsx|jsx)$/i));
}

function wfcDetectShellScripts(root) {
  if (existsSync(join(root, '.githooks', 'pre-commit'))) return true;
  return wfcDirHasExtFile(root, /\.(?:sh|bash)$/i) || wfcDirHasExtFile(join(root, 'scripts'), /\.(?:sh|bash)$/i);
}

function wfcHasDepcruiseConfig(root) {
  return ['.dependency-cruiser.cjs', '.dependency-cruiser.js', '.dependency-cruiser.json'].some((f) => existsSync(join(root, f)));
}

function wfcProbeBinFast(root, binName) {
  const isWin = process.platform === 'win32';
  const exts = isWin ? ['.exe', '.cmd', '.bat'] : [''];
  const sharedRoot = join(root, 'workflows', '.deps', '_shared');
  const venvDirs = [
    ...(isWin
      ? [join(root, '.venv', 'Scripts'), join(root, 'venv', 'Scripts'), join(sharedRoot, 'venv', 'Scripts')]
      : [join(root, '.venv', 'bin'), join(root, 'venv', 'bin'), join(sharedRoot, 'venv', 'bin')]),
    join(sharedRoot, '.bin'),
    join(sharedRoot, 'npm', 'node_modules', '.bin'),
    join(sharedRoot, 'npm-cells', binName, 'node_modules', '.bin')
  ];
  const pathDirs = String(process.env.PATH || '').split(delimiter).filter(Boolean);
  for (const d of [...venvDirs, ...pathDirs]) {
    for (const ext of exts) {
      if (existsSync(join(d, binName + ext))) return true;
    }
  }
  return false;
}

function wfcProbeGitDiffCoeffects(root) {
  const empty = {
    diffFileCount: 0, diffHasCode: false, diffTouchesTests: false,
    diffTouchesContracts: false, diffTouchesHooksOrScripts: false, diffTouchesDepsOrConfig: false
  };
  if (!existsSync(join(root, '.git'))) return empty;
  const st = spawnSync('git', ['-C', root, '-c', 'core.quotepath=false', 'status', '--porcelain', '-uall'], {
    encoding: 'utf8', windowsHide: true, timeout: 5000
  });
  if (st.status !== 0 || !(st.stdout || '').trim()) return empty;
  const files = [];
  for (const line of st.stdout.split(/\r?\n/)) {
    if (line.length < 4) continue;
    const raw = line.slice(3).split(' -> ').pop().trim().replace(/^"(.*)"$/, '$1').replace(/\\/g, '/');
    if (raw && !raw.startsWith('.donegate/')) files.push(raw);
  }
  return {
    diffFileCount: files.length,
    diffHasCode: files.some((f) => WFC_DIFF_CODE_RE.test(f)),
    diffTouchesTests: files.some((f) => WFC_DIFF_TEST_RE.test(f)),
    diffTouchesContracts: files.some((f) => WFC_DIFF_CONTRACT_RE.test(f)),
    diffTouchesHooksOrScripts: files.some((f) => WFC_DIFF_HOOK_SCRIPT_RE.test(f)),
    diffTouchesDepsOrConfig: files.some((f) => WFC_DIFF_DEPS_CFG_RE.test(f))
  };
}

export function wfcProbeEnvCoeffects(projectRoot) {
  const root = resolve(projectRoot);
  const pw = uleResolvePlaywrightModule(root);
  const srt = aosProbeOsSandbox(root);
  const hasPython = wfcDetectPythonProject(root);
  const hasJsOrTs = wfcDetectJsProject(root);
  const hasShellScripts = wfcDetectShellScripts(root);
  const hasPyVenv = existsSync(join(root, '.venv')) || existsSync(join(root, 'venv'));
  const tsCell = probeTreeSitterWasmCell(root);
  return {
    platform: process.platform,
    hasGit: existsSync(join(root, '.git')),
    hasContracts: existsSync(join(root, 'contracts')),
    hasThresholds: existsSync(join(root, 'thresholds.json')),
    hasDecisions: existsSync(join(root, 'decisions')),
    hasSymbolsBaseline: existsSync(join(root, 'skill', 'symbols-baseline.json')),
    hasPlaywright: pw.available,
    hasSrt: srt.readyForDefaultUse,
    hasJsOrTs,
    hasOxlint: hasJsOrTs && wfcProbeBinFast(root, 'oxlint'),
    hasDepcruiseConfig: wfcHasDepcruiseConfig(root),
    hasDepcruise: wfcProbeBinFast(root, 'depcruise'),
    hasShellScripts,
    hasShellcheck: hasShellScripts && wfcProbeBinFast(root, 'shellcheck'),
    hasZizmor: existsSync(join(root, '.github', 'workflows')) && wfcProbeBinFast(root, 'zizmor'),
    hasPython,
    hasPyVenv,
    hasRuff: hasPython && wfcProbeBinFast(root, 'ruff'),
    hasComplexipy: hasPython && wfcProbeBinFast(root, 'complexipy'),
    hasPytest: hasPython && wfcProbeBinFast(root, 'pytest'),
    hasPyTypeChecker: hasPython && (wfcProbeBinFast(root, 'ty') || wfcProbeBinFast(root, 'basedpyright') || wfcProbeBinFast(root, 'pyright')),
    hasImportLinter: hasPython && existsSync(join(root, '.importlinter')) && wfcProbeBinFast(root, 'lint-imports'),
    hasTreeSitterWasm: tsCell.available,
    ...wfcProbeGitDiffCoeffects(root)
  };
}

function wfcResolveDefaultsDir(projectRoot) {
  const localDir = join(resolve(projectRoot), GOVERNANCE_DEFAULTS_REL);
  if (existsSync(localDir)) return localDir;
  return join(DG_ROOT, GOVERNANCE_DEFAULTS_REL);
}

export function wfcListDefaultWorkflows(projectRoot) {
  const dir = wfcResolveDefaultsDir(projectRoot);
  if (!existsSync(dir)) return [];
  const items = [];
  for (const name of readdirSync(dir).sort()) {
    if (!name.endsWith('.workflow.json')) continue;
    const r = readJsonStrict(join(dir, name));
    if (r.ok && r.value && r.value.id) items.push(r.value);
  }
  return items;
}

export function wfcLoadDefaultWorkflow(projectRoot, flowId) {
  const safeId = String(flowId || '').replace(/[^a-zA-Z0-9._-]/g, '');
  if (!safeId) return null;
  const dir = wfcResolveDefaultsDir(projectRoot);
  const exact = join(dir, `${safeId}.workflow.json`);
  if (existsSync(exact)) {
    const r = readJsonStrict(exact);
    if (r.ok && r.value) return r.value;
  }
  return wfcListDefaultWorkflows(projectRoot).find((w) => w.id === safeId) || null;
}

export function wfcReadProjectOverlay(projectRoot, flowId) {
  const safeId = String(flowId || '').replace(/[^a-zA-Z0-9._-]/g, '');
  const p = join(resolve(projectRoot), GOVERNANCE_OVERRIDES_REL, `${safeId}.overlay.json`);
  if (!existsSync(p)) return null;
  const r = readJsonStrict(p);
  return r.ok && r.value ? r.value : null;
}
