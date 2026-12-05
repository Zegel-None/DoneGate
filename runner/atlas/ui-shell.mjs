// 工作台实时后端桥接外壳门面：拼接水合、SSE 实时事件、工作流导入导出、依赖挂机与工坊运行片段
import { buildUiShellHydrationPart } from './ui-shell/hydration.mjs';
import { buildUiShellWorkflowIoPart } from './ui-shell/workflow-io.mjs';
import { buildUiShellDepsAutopilotPart } from './ui-shell/deps-autopilot.mjs';
import { buildUiShellWorkshopPart } from './ui-shell/workshop.mjs';

const WB_UI_SHELL_EVENTS_PART = String.raw`
function connectDoneGateLiveEvents() {
  if (!/^https?:$/i.test(location.protocol) || typeof EventSource === 'undefined' || dgEventSource) return;
  try {
    dgEventSource = new EventSource(withDshSessionUrl('/donegate/api/events'));
    dgEventSource.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data || '{}');
        if (!state.nodeTelemetry) state.nodeTelemetry = {};
        if (msg.type === 'connected' && msg.nodeTelemetry) {
          state.nodeTelemetry = { ...state.nodeTelemetry, ...msg.nodeTelemetry };
          renderCanvas();
        } else if (msg.type === 'node_enter' && msg.nodeId) {
          state.nodeTelemetry[msg.nodeId] = { nodeId: msg.nodeId, state: 'running', updatedAt: Date.now() };
          renderCanvas();
        } else if (msg.type === 'gate_settled' && msg.nodeId) {
          const nextSt = msg.cacheHit ? 'cached' : (msg.exitCode === 0 ? 'pass' : (msg.exitCode === 1 ? 'fail' : 'fault'));
          state.nodeTelemetry[msg.nodeId] = { nodeId: msg.nodeId, state: nextSt, exitCode: msg.exitCode, durationMs: msg.durationMs || 0, cacheHit: Boolean(msg.cacheHit), diagSummary: msg.diagSummary || '', humanReason: msg.humanReason || '' };
          renderCanvas();
        } else if (msg.type === 'jit_workflow_updated' && msg.nodeId && msg.binding) {
          state.componentWorkflows = { ...(state.componentWorkflows || {}), [msg.nodeId]: msg.binding };
          renderCanvas();
        } else if (msg.type === 'jit_workflows_batch_assigned' && msg.bindings) {
          state.componentWorkflows = { ...(state.componentWorkflows || {}), ...msg.bindings };
          renderCanvas();
        } else if (msg.type === 'workflow_pack_saved' && msg.packId && msg.pack) {
          WORKFLOW_PACKS[msg.packId] = msg.pack;
          if (msg.pack.group && !WORKFLOW_GROUPS.includes(msg.pack.group)) WORKFLOW_GROUPS.push(msg.pack.group);
          renderLeftDrawer();
        } else if (msg.type === 'workflow_deps_updated') {
          if (msg.reports || msg.report || msg.sharedPool) {
            const repMap = { ...(msg.reports || {}), ...(msg.packId && msg.report ? { [msg.packId]: msg.report } : {}) };
            applySyncedDepReports(repMap, msg.sharedPool);
            renderAll();
          } else {
            syncAllWorkflowDepsFromBackend(state.activePackId, true);
          }
        } else if (msg.type === 'governance_updated' || msg.type === 'governance_proposal_ready') {
          if (typeof window.dgGovRefreshSummary === 'function') window.dgGovRefreshSummary();
          if (msg.type === 'governance_proposal_ready' && typeof showToast === 'function') {
            showToast('📝 收到新的治理规则提案，请点右下角治理按钮审阅确认');
          }
        }
      } catch (err) { void err; }
    };
  } catch (err) { void err; }
}
`;

const WB_UI_SHELL_BOOT_PART = String.raw`
(function bootDoneGateWorkbench() {
  try {
    const urlTheme = new URLSearchParams(window.location.search || '').get('theme');
    const savedTheme = (urlTheme === 'dark' || urlTheme === 'light') ? urlTheme : localStorage.getItem('dg_v5_theme');
    if (savedTheme === 'dark' || savedTheme === 'light') state.theme = savedTheme;
  } catch (err) { void err; }
  uiShInstallToolbarPatches();
  applyThemeClasses(state.theme);
  hydrateWorkbenchFromAtlas(ATLAS, false);
  setupAllEvents();
  uiShRebindRunCheckButton();
  renderAll();
  uiShSyncToolbarContext();
  if (typeof initHistoryBaseline === 'function') initHistoryBaseline();
  requestAnimationFrame(fitCanvas);
  const checkHistoryAndPersist = () => { requestAnimationFrame(() => { if (typeof recordHistoryCheckpoint === 'function') recordHistoryCheckpoint(); persistWorkbenchStateSoon(); }); };
  window.addEventListener('pointerup', checkHistoryAndPersist);
  document.addEventListener('click', (e) => { if (e.target && e.target.closest && e.target.closest('#btn-undo, #btn-redo')) return; checkHistoryAndPersist(); });
  document.addEventListener('drop', checkHistoryAndPersist);
  document.addEventListener('focusout', checkHistoryAndPersist);
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'z' || e.key.toLowerCase() === 'y')) return;
    if (['Enter', 'Delete', 'Backspace'].includes(e.key) || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) checkHistoryAndPersist();
  });
  const triggerFocusAutoSync = () => {
    if (!/^https?:$/i.test(location.protocol) || Date.now() - lastAutoDepSyncTs < 1200) return;
    lastAutoDepSyncTs = Date.now();
    syncAllWorkflowDepsFromBackend(state.activePackId, true, true);
    syncAutopilotMorningBrief();
  };
  window.addEventListener('focus', triggerFocusAutoSync);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) triggerFocusAutoSync(); });
  if (/^https?:$/i.test(location.protocol)) {
    fetchDoneGateApi('/donegate/api/ping', '/api/ping').then((r) => r.json()).then((j) => {
      if (j && j.ok) {
        liveServerConnected = true;
        const syncBadge = document.getElementById('atlas-ov-sync');
        if (syncBadge) syncBadge.textContent = '实时同步已连接';
      }
      syncAllWorkflowDepsFromBackend(state.activePackId, true, true);
      syncAutopilotMorningBrief();
      connectDoneGateLiveEvents();
    }).catch(() => { syncAllWorkflowDepsFromBackend(state.activePackId, true, false); });
  }
})();
`;

export function buildShellScript() {
  return [
    buildUiShellHydrationPart(),
    WB_UI_SHELL_EVENTS_PART,
    buildUiShellWorkflowIoPart(),
    buildUiShellDepsAutopilotPart(),
    buildUiShellWorkshopPart(),
    WB_UI_SHELL_BOOT_PART
  ].join('\n');
}
