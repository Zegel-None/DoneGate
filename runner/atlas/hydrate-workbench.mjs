// 工作台活体数据注水门面：组装项目看板拓扑、相邻工作区、适配器目录、依赖状态与治理摘要
import { inspectAllKnownWorkflowPacks } from '../dsh/deps/index.mjs';
import { buildGovernanceSummaryPayload } from '../dsh/autopilot/index.mjs';
import { readSavedWorkbenchState } from '../shared/workbench-state.mjs';
import { buildHostSandboxFromAtlas } from './hydrate-workbench/topology.mjs';
import { loadRegisteredAdapterTemplates } from './hydrate-workbench/catalog.mjs';
import { loadDeclarativeWorkflowPacks, scanSiblingWorkspaces } from './hydrate-workbench/workspaces.mjs';

export { readSavedWorkbenchState };

export function hydrateWorkbenchData(projectRoot, baseAtlas) {
  const savedState = readSavedWorkbenchState(projectRoot);
  savedState.customPacks = { ...loadDeclarativeWorkflowPacks(projectRoot), ...savedState.customPacks };
  const hostSandbox = buildHostSandboxFromAtlas(baseAtlas, savedState, projectRoot);
  const siblingSandboxes = scanSiblingWorkspaces(projectRoot);
  const registeredTemplates = loadRegisteredAdapterTemplates(projectRoot);
  const depsBundle = inspectAllKnownWorkflowPacks(projectRoot, savedState.customPacks);
  const governance = buildGovernanceSummaryPayload(projectRoot);
  return {
    hostId: hostSandbox.id,
    hostSandbox,
    siblingSandboxes,
    registeredTemplates,
    savedState,
    packDepReports: depsBundle.reports,
    sharedPool: depsBundle.sharedPool,
    depsRefreshStamp: depsBundle.refreshStamp,
    governance
  };
}
