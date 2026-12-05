// 工作台壳层片段：共享底座池依赖对账、轮询补齐与过夜挂机调度
const WB_UI_SHELL_DEPS_AUTOPILOT_PART = String.raw`
async function syncAllWorkflowDepsFromBackend(focusPackId, silent, forceReconcile) {
  if (!/^https?:$/i.test(location.protocol)) {
    if (!silent && focusPackId && WORKFLOW_PACKS[focusPackId]) {
      const s = computeClientPackDepSummary(WORKFLOW_PACKS[focusPackId]);
      showToast(s.missingCount > 0 ? ('离线核对：尚缺 ' + s.missingCount + ' 项工具依赖') : '离线核对：所需工具依赖均已就绪');
    }
    return null;
  }
  try {
    const endpoint = forceReconcile ? '/donegate/api/workflow-deps/refresh' : '/donegate/api/workflow-deps/inspect';
    const body = JSON.stringify({ workflowId: focusPackId || state.activePackId || null, packs: WORKFLOW_PACKS });
    const r = await fetchDoneGateApi(endpoint, null, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
    const j = await r.json();
    if (r.ok && j && (j.reports || j.report)) {
      const repMap = j.reports || { [j.report.packId]: j.report };
      applySyncedDepReports(repMap, j.sharedPool);
      renderHeader(); renderLeftDrawer(); renderCanvas();
      if (!silent && focusPackId && state.packDepReports[focusPackId]) {
        const rep = state.packDepReports[focusPackId];
        showToast(rep.ready ? ('✓「' + rep.packName + '」全部 ' + rep.total + ' 项依赖已就位') : ('「' + rep.packName + '」尚缺 ' + rep.missingCount + ' 项依赖待补齐'));
      }
      return state.packDepReports;
    }
  } catch (err) { void err; }
  return null;
}

function uiShIsAutopilotServerActive(rec) {
  return Boolean(rec && typeof rec === 'object' && ['PREFLIGHT', 'RUNNING', 'SUSPENDED_HUMAN_GATE'].includes(rec.state));
}

function uiShIsAutopilotServerHalted(rec) {
  return Boolean(rec && typeof rec === 'object' && ['TRIPPED_CIRCUIT_BREAKER', 'ABORTED_BREAKER', 'IDLE', 'STOPPED', 'ABORTED'].includes(rec.state));
}

async function syncAutopilotMorningBrief() {
  if (!/^https?:$/i.test(location.protocol)) { uiShRenderAutopilotButton(); return; }
  try {
    const r = await fetchDoneGateApi('/donegate/api/autopilot/status');
    const j = await r.json();
    const ap = j && j.autopilot;
    const camp = j && j.campaign;
    const srvActive = uiShIsAutopilotServerActive(ap) || uiShIsAutopilotServerActive(camp);
    const srvHalted = uiShIsAutopilotServerHalted(ap) || uiShIsAutopilotServerHalted(camp);
    if (srvActive) state.autopilotActive = true;
    else if (srvHalted || !uiShAutopilotPinned) {
      state.autopilotActive = false;
      if (srvHalted) uiShAutopilotPinned = false;
    }
    uiShRenderAutopilotButton();
    if (!ap || ap.state === 'COMPLETED') return;
    if (typeof dshRuntime !== 'undefined') {
      const dockId = 'ap-' + ap.runId;
      const isGate = ap.state === 'SUSPENDED_HUMAN_GATE';
      dshRuntime.dockItems = dshRuntime.dockItems.filter((x) => x.id !== dockId);
      dshRuntime.dockItems.unshift({
        id: dockId, kind: isGate ? 'question' : 'blocked', tone: isGate ? 'warn' : 'bad',
        title: ap.morningSummaryLine || ('挂机单 ' + ap.runId + ' 状态：' + ap.state),
        targetNodeId: ap.cursorNodeId || null, approveRunId: isGate ? ap.runId : null, approveNodeId: ap.pendingHumanGate ? ap.pendingHumanGate.nodeId : null
      });
      if (typeof renderDshStandaloneShell === 'function') renderDshStandaloneShell();
    }
  } catch (err) { void err; }
}

function uiShStopAutopilotMode() {
  uiShAutopilotToken += 1; uiShAutopilotPinned = false; state.autopilotActive = false; renderAll();
  if (/^https?:$/i.test(location.protocol)) {
    fetchDoneGateApi('/donegate/api/autopilot/stop', null, { method: 'POST', body: '{}' }).catch((err) => { void err; });
  }
  showToast('⏹ 已停止挂机长跑（已完成节点的断点记录已安全保留）');
}

async function triggerStartAutopilot() {
  if (state.autopilotActive) { uiShStopAutopilotMode(); return; }
  if (state.page === 'sandbox') {
    const cont = getActiveSandboxContainer();
    const nodes = getActiveNodesList().filter((n) => !n.isBoundary && !n.isSubRepoRef && !n.bypassed);
    if (!nodes.length) { showToast('当前项目看板无可挂机组件节点'); return; }
    const myToken = ++uiShAutopilotToken;
    uiShAutopilotPinned = true; state.autopilotActive = true; renderAll();
    if (!/^https?:$/i.test(location.protocol)) { showToast('🟢 挂机运行中（再次点击可停止；连接本地服务后自动执行后台拓扑挂机）'); return; }
    showToast('🟢 挂机运行中：已启动全看板 ' + nodes.length + ' 个组件拓扑级自动推进...');
    try {
      const reqBody = JSON.stringify({ nodes, links: cont.links || [], componentWorkflows: state.componentWorkflows || {}, useWorktreeSandbox: true, useFingerprintCache: true });
      const r = await fetchDoneGateApi('/donegate/api/autopilot/start-project', null, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: reqBody });
      const out = await r.json();
      if (myToken !== uiShAutopilotToken || !state.autopilotActive) return;
      if (out && out.suspended && out.pendingHumanGate) {
        const gateHtml = '⏸ 项目拓扑挂机在组件「<b>' + esc(out.suspendedComponentId || '') + '</b>」人工闸门「<b>' + esc(out.pendingHumanGate.title) + '</b>」安全挂起。<br><br><button type="button" class="ghost-btn is-primary text-[11px]" data-action="approve-autopilot-gate" data-campaign="' + esc(out.campaignId) + '" data-run="' + esc(out.suspendedSubRunId || '') + '" data-node="' + esc(out.pendingHumanGate.nodeId) + '">✓ 批准闸门并续跑剩余拓扑组件</button>';
        state.chatMessages.push({ role: 'agent', html: gateHtml });
        renderAll(); showToast('⏸ 项目挂机已停在人工闸门待拍板');
      } else if (out && !out.ok) {
        uiShAutopilotPinned = false; state.autopilotActive = false; renderAll();
        showToast('🛑 组件挂机拦截（主工作区已隔离零污染）：' + (out.reason || out.code || '未通过'));
      } else {
        renderAll(); showToast('🌅 全项目 ' + (out.completedCount || nodes.length) + ' 个组件拓扑挂机通关（缓存命中 ' + (out.cacheHits || 0) + ' 项）');
      }
    } catch (err) { void err; uiShAutopilotPinned = false; state.autopilotActive = false; renderAll(); showToast('项目拓扑挂机请求异常'); }
    return;
  }
  const pk = WORKFLOW_PACKS[state.activePackId];
  if (!pk) return;
  const myToken = ++uiShAutopilotToken;
  uiShAutopilotPinned = true; state.autopilotActive = true; renderAll();
  if (!/^https?:$/i.test(location.protocol)) { showToast('🟢 挂机运行中（再次点击可停止；连接本地服务后自动执行后台断点续跑）'); return; }
  showToast('🟢 挂机运行中：已在独立沙箱启动后台无人值守长跑...');
  try {
    const reqBody = JSON.stringify({ pack: pk, useWorktreeSandbox: true, useFingerprintCache: true });
    const r = await fetchDoneGateApi('/donegate/api/autopilot/start', null, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: reqBody });
    const out = await r.json();
    if (myToken !== uiShAutopilotToken || !state.autopilotActive) return;
    if (out && out.suspended && out.pendingHumanGate) {
      const gateHtml = '⏸ 过夜挂机已运行至人工闸门「<b>' + esc(out.pendingHumanGate.title) + '</b>」安全挂起（断点 <code>' + esc(out.runId) + '</code>）。<br><br><button type="button" class="ghost-btn is-primary text-[11px]" data-action="approve-autopilot-gate" data-run="' + esc(out.runId) + '" data-node="' + esc(out.pendingHumanGate.nodeId) + '">✓ 批准闸门并从断点续跑</button>';
      state.chatMessages.push({ role: 'agent', html: gateHtml });
      await syncAutopilotMorningBrief(); renderAll(); showToast('⏸ 已停在人工闸门待你拍板');
    } else if (out && !out.ok) {
      uiShAutopilotPinned = false; state.autopilotActive = false; renderAll();
      showToast('🛑 挂机拦截（主工作区已隔离保护）：' + (out.reason || out.code || '未通过'));
    } else {
      renderAll(); showToast('🌅 挂机长跑全部完成（免跑缓存命中 ' + ((out && out.cacheHits) || 0) + ' 项）');
    }
  } catch (err) { void err; uiShAutopilotPinned = false; state.autopilotActive = false; renderAll(); showToast('挂机服务请求异常'); }
}

async function approveAndResumeAutopilot(runId, nodeId, campaignId) {
  const pk = WORKFLOW_PACKS[state.activePackId];
  if (!/^https?:$/i.test(location.protocol)) return;
  try {
    const body = JSON.stringify({ runId, nodeId, campaignId: campaignId || null, pack: campaignId ? null : pk, by: '业主' });
    const r = await fetchDoneGateApi('/donegate/api/autopilot/approve', null, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
    const out = await r.json();
    if (typeof dshRuntime !== 'undefined') {
      dshRuntime.dockItems = dshRuntime.dockItems.filter((x) => x.approveRunId !== runId);
      if (typeof renderDshStandaloneShell === 'function') renderDshStandaloneShell();
    }
    const doneOk = Boolean(out && out.ok && !out.suspended);
    state.chatMessages.push({ role: 'agent', html: doneOk ? '🌅 已批准人工闸门并从断点续跑收工！' : ('⚡ 已批准当前闸门，当前状态：' + esc((out && out.state) || '运行中')) });
    renderAll(); showToast(doneOk ? '🌅 断点续跑已全部通关！' : '✓ 闸门已放行并继续执行');
  } catch (err) { void err; }
}

function startWorkflowDepsPoll(packId, onlyNodeId) {
  const pollKey = packId + ':' + (onlyNodeId || '*');
  if (dgDepPollTimers.has(pollKey)) clearInterval(dgDepPollTimers.get(pollKey));
  let attempts = 0;
  const timer = setInterval(async () => {
    attempts += 1;
    const reports = await syncAllWorkflowDepsFromBackend(packId, true, true);
    const rep = reports && reports[packId];
    const nodeReady = Boolean(onlyNodeId && rep && Array.isArray(rep.missing) && !rep.missing.some((m) => (Array.isArray(m.nodeIds) && m.nodeIds.includes(onlyNodeId)) || m.nodeId === onlyNodeId));
    if ((rep && rep.ready) || nodeReady || attempts >= 24) {
      clearInterval(timer); dgDepPollTimers.delete(pollKey);
      if (state.provisioningPacks && (!rep || rep.ready || attempts >= 24)) delete state.provisioningPacks[packId];
      if (onlyNodeId && state.provisioningNodes) delete state.provisioningNodes[onlyNodeId];
      renderAll();
      if ((rep && rep.ready) || nodeReady) showToast('✅「' + ((WORKFLOW_PACKS[packId] && WORKFLOW_PACKS[packId].name) || packId) + '」依赖已安装就位');
    }
  }, 2500);
  dgDepPollTimers.set(pollKey, timer);
}

async function triggerProvisionWorkflowDeps(packId, opts = {}) {
  const pk = WORKFLOW_PACKS[packId || state.activePackId];
  if (!pk) return;
  const onlyNodeId = (opts && opts.onlyNodeId) || null;
  if (!state.provisioningPacks) state.provisioningPacks = {};
  state.provisioningPacks[pk.id] = true;
  if (onlyNodeId) { if (!state.provisioningNodes) state.provisioningNodes = {}; state.provisioningNodes[onlyNodeId] = true; }
  renderAll();
  const clearProvisioning = () => {
    if (state.provisioningPacks) delete state.provisioningPacks[pk.id];
    if (onlyNodeId && state.provisioningNodes) delete state.provisioningNodes[onlyNodeId];
  };

  if (/^https?:$/i.test(location.protocol)) {
    try {
      const sessId = typeof DSH_SESSION_ID !== 'undefined' ? DSH_SESSION_ID : 'default';
      const body = JSON.stringify({ pack: pk, onlyNodeId, sessionId: sessId, spawnSubagent: true });
      const r = await fetchDoneGateApi('/donegate/api/workflow-deps/provision', null, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
      const rep = await r.json();
      if (r.ok && rep && rep.ok) {
        applySyncedDepReports({ [pk.id]: rep }, null, null);
        if (rep.ready === true) {
          clearProvisioning(); renderAll();
          showToast('✅「' + pk.name + '」依赖已全部就位（' + rep.depsDir + '/）');
          return;
        }
        if (rep.missingCount > 0) {
          if (rep.subagentDispatched) {
            renderAll(); showToast('🚀 已在编队派发子代理（' + (rep.subagentName || 'worker') + '）后台安装依赖');
            startWorkflowDepsPoll(pk.id, onlyNodeId); return;
          }
          if (rep.fallbackAutoSubmit && typeof IS_DSH_EMBED !== 'undefined' && IS_DSH_EMBED && window.parent && window.parent !== window) {
            const targetOrigin = (location && location.origin && location.origin !== 'null') ? location.origin : (location && location.protocol === 'http:' ? 'http://127.0.0.1' : '');
            if (targetOrigin) window.parent.postMessage({ source: 'donegate-canvas', sessionId: DSH_SESSION_ID, type: 'dg:dispatch-subagent', prompt: rep.agentPrompt }, targetOrigin);
            renderAll(); showToast('🚀 已自动触发主对话拉起编队子代理后台安装依赖');
            startWorkflowDepsPoll(pk.id, onlyNodeId); return;
          }
          clearProvisioning(); renderAll();
          showToast('当前为离线静态快照，请在 DSH Web 中打开以派发编队子代理安装依赖'); return;
        }
      }
    } catch (err) { void err; }
  }
  clearProvisioning(); renderAll();
  showToast('当前为离线静态快照，请在 DSH Web 中打开以派发编队子代理安装依赖');
}
`;

export function buildUiShellDepsAutopilotPart() {
  return WB_UI_SHELL_DEPS_AUTOPILOT_PART;
}
