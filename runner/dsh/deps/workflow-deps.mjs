#!/usr/bin/env node
// 工作流类 ComfyUI 依赖探针、跨工作流共享底座池 (workflows/.deps/_shared/)、免 401 CLI 刷新与补齐工单生成器
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_RANGE_CHUNK_BYTES, buildWinHardenedGitArgs, cleanStaleGitIndexLock,
  downloadWithRangeResume, provisionCleanRepoSnapshot, repairGitRepoCleanIndex
} from './shared-pool-net.mjs';
import {
  assertPureAsciiBatch, buildSharedPoolLauncherScripts, ensureSharedPoolSkeleton,
  installSharedPoolBinaryDep, isWritableDir, parseFlexibleDepsManifest, readSharedRefreshStamp,
  reconcileSharedPoolOnRefresh, recordSharedPoolDepReady, refreshWorkflowDepsStamp,
  resolvePoolGradleUserHome, scanSharedPoolDiskInventory, verifyInstalledNpmPackage,
  verifySharedPoolLauncher, writeJsonAtomic, writeSharedPoolLaunchers, writeStandaloneDepsCli
} from './shared-pool-installer.mjs';
import {
  BUILTIN_CATALOG_PACK_SPECS, buildProvisionAgentPrompt, findExecutableInDirs,
  getSharedWorkflowDepsPaths, getWorkflowDepsPaths, resolveWorkflowDepItems
} from './workflow-deps/items.mjs';
import {
  inspectAllKnownWorkflowPacks, inspectWorkflowDeps, readWorkflowDepsStatus, summarizeSharedPoolStatus
} from './workflow-deps/inspect.mjs';
import {
  buildWorkflowDepEnv, provisionWorkflowDeps, runNpmPrefixInstall
} from './workflow-deps/provision.mjs';
import { runWorkflowDepsCli, runWorkflowDepsMain } from './workflow-deps/cli.mjs';

export {
  BUILTIN_CATALOG_PACK_SPECS, DEFAULT_RANGE_CHUNK_BYTES, assertPureAsciiBatch,
  buildProvisionAgentPrompt, buildSharedPoolLauncherScripts, buildWinHardenedGitArgs,
  buildWorkflowDepEnv, cleanStaleGitIndexLock, downloadWithRangeResume,
  ensureSharedPoolSkeleton, findExecutableInDirs, getSharedWorkflowDepsPaths,
  getWorkflowDepsPaths, inspectAllKnownWorkflowPacks, inspectWorkflowDeps,
  installSharedPoolBinaryDep, isWritableDir, parseFlexibleDepsManifest,
  provisionCleanRepoSnapshot, provisionWorkflowDeps, readSharedRefreshStamp,
  readWorkflowDepsStatus, reconcileSharedPoolOnRefresh, recordSharedPoolDepReady,
  refreshWorkflowDepsStamp, repairGitRepoCleanIndex, resolvePoolGradleUserHome,
  resolveWorkflowDepItems, runNpmPrefixInstall, runWorkflowDepsCli,
  scanSharedPoolDiskInventory, summarizeSharedPoolStatus, verifyInstalledNpmPackage,
  verifySharedPoolLauncher, writeJsonAtomic, writeSharedPoolLaunchers, writeStandaloneDepsCli
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runWorkflowDepsMain(process.argv.slice(2));
}
