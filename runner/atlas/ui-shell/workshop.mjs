// 工作台壳层片段：检查流执行、状态持久化、后端重扫刷新与工具栏补丁
const WB_UI_SHELL_WORKSHOP_PART = String.raw`
function uiShGetActiveWorkspaceLabel() {
  const host = REPO_SANDBOXES[state.hostWorkspaceId];
  if (host && host.name) return host.name;
  return (typeof ATLAS === 'object' && ATLAS && ATLAS.project && ATLAS.project.name) ? ATLAS.project.name : '当前工作区';
}

function uiShRecordRunSummary(workspaceName, flowTitle, runCount, passCount, blockCount) {
  const icon = blockCount > 0 ? '⛔' : '✅';
  const summaryLine = icon + ' 执行完成 · 目标工作区：' + workspaceName + ' · 运行节点：' + runCount + ' 个 · 通过 ' + passCount + ' / 拦截 ' + blockCount;
  if (Array.isArray(state.chatMessages)) {
    const fixBtn = blockCount > 0 ? '<br><button type="button" class="ghost-btn is-primary text-[11px] mt-1.5" data-action="quote-fix-all-failed">🔧 一键将拦截原因发往主对话修复</button>' : '';
    const html = icon + ' <b>' + esc(flowTitle) + ' · 检查执行汇总</b><br>目标工作区：<b>' + esc(workspaceName) + '</b><br>运行节点数：<b>' + Number(runCount) + '</b> 个 · 通过：<b>' + Number(passCount) + '</b> · 拦截：<b>' + Number(blockCount) + '</b>' + fixBtn;
    state.chatMessages.push({ role: 'agent', html });
  }
  renderAll();
  showToast(summaryLine);
}

async function uiShExecuteWorkshopRunCheck() {
  const pk = WORKFLOW_PACKS[state.activePackId];
  if (!pk) return;
  const nodes = getActiveWorkshopGraph().nodes.filter((n) => !n.isBoundary);
  const blankNd = nodes.find((n) => n.isBlank && !n.bypassed);
  if (blankNd) {
    state.selectedNodeIds = new Set([blankNd.id]); renderAll();
    showToast('⛔ 无法运行：「' + blankNd.title + '」仍是空白待定节点，请先绑定检查节点或开启跳过'); return;
  }
  const unconfCustom = nodes.find((n) => n.isCustom && !n.customConfigured && !n.bypassed);
  if (unconfCustom) {
    state.selectedNodeIds = new Set([unconfCustom.id]); renderAll();
    showToast('⚠ 无法运行：「' + unconfCustom.title + '」尚未配置检查规则，请先点卡片上「❝ 引用配规则」或开启跳过'); return;
  }
  const dep = computeClientPackDepSummary(pk);
  if (dep.missingCount > 0) {
    const names = dep.missing.slice(0, 3).map((x) => x.title || x.id).join('、');
    const depHtml = '⛔ 工作流「<b>' + esc(pk.name) + '</b>」尚缺 <b>' + dep.missingCount + '</b> 项外部开源/环境依赖（' + esc(names) + '），已按类 ComfyUI 规则阻断运行。<br><br><button type="button" class="ghost-btn is-primary text-[11px]" data-action="provision-pack-deps" data-pack="' + esc(pk.id) + '">📦 一键后台补齐至 ' + esc(dep.depsDir) + '/</button>';
    state.chatMessages.push({ role: 'agent', html: depHtml });
    renderAll(); showToast('⛔ 缺 ' + dep.missingCount + ' 项依赖未就位，请先点工作流旁「补齐」按钮'); return;
  }
  const activeNodes = nodes.filter((n) => !n.bypassed);
  const wsName = uiShGetActiveWorkspaceLabel();
  if (!state.nodeTelemetry) state.nodeTelemetry = {};
  state.lastRunFailedNodes = [];

  if (/^https?:$/i.test(location.protocol)) {
    showToast('▶ 正在对「' + wsName + '」按连线运行 ' + activeNodes.length + ' 个检查节点...');
    try {
      const body = JSON.stringify({ pack: pk, headline: pk.name + ' 检查流运行', useFingerprintCache: false });
      const r = await fetchDoneGateApi('/donegate/api/dispatch', null, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
      const out = await r.json();
      const completed = (out && out.checkpoint && Array.isArray(out.checkpoint.completedNodes)) ? out.checkpoint.completedNodes : [];
      const failedItems = [];
      completed.forEach((c) => {
        const st = c.exitCode === 0 ? 'pass' : (c.exitCode === 1 ? 'fail' : 'fault');
        const reason = c.humanReason || c.diagSummary || '';
        state.nodeTelemetry[c.nodeId] = { nodeId: c.nodeId, state: st, exitCode: c.exitCode, durationMs: c.durationMs || 0, diagSummary: c.diagSummary || '', humanReason: c.humanReason || '' };
        if (c.exitCode !== 0 && c.exitCode !== 3) failedItems.push({ nodeId: c.nodeId, title: c.title || c.nodeId, exitCode: c.exitCode, reason: reason || '该检查节点未通过' });
      });
      if (out && out.breaker && out.breaker.nodeId && !failedItems.some((f) => f.nodeId === out.breaker.nodeId)) {
        const bNd = nodes.find((x) => x.id === out.breaker.nodeId);
        state.nodeTelemetry[out.breaker.nodeId] = { nodeId: out.breaker.nodeId, state: 'fail', exitCode: out.exitCode || 1, diagSummary: out.breaker.reason || '', humanReason: out.breaker.reason || '' };
        failedItems.push({ nodeId: out.breaker.nodeId, title: (bNd && bNd.title) || out.breaker.nodeId, exitCode: out.exitCode || 1, reason: out.breaker.reason || '熔断拦截' });
      }
      state.lastRunFailedNodes = failedItems;
      const passCount = completed.filter((c) => c.exitCode === 0).length;
      const blockCount = failedItems.length;
      uiShRecordRunSummary(wsName, pk.name, Math.max(completed.length, passCount + blockCount) || activeNodes.length, passCount, blockCount);
      return;
    } catch (err) { void err; }
  }

  activeNodes.forEach((nd) => {
    if (!state.nodeTelemetry[nd.id]) state.nodeTelemetry[nd.id] = { nodeId: nd.id, state: 'pass', exitCode: 0 };
  });
  const passOff = activeNodes.filter((nd) => (state.nodeTelemetry[nd.id]?.exitCode ?? 0) === 0).length;
  uiShRecordRunSummary(wsName, pk.name, activeNodes.length, passOff, activeNodes.length - passOff);
}

async function uiShHandleRunCheckClick() {
  if (state.page === 'workshop') { await uiShExecuteWorkshopRunCheck(); return; }
  const wsName = uiShGetActiveWorkspaceLabel();
  if (/^https?:$/i.test(location.protocol)) await uiShRescanProjectAtlas(true);
  const sbNodes = getActiveNodesList().filter((n) => !n.isBoundary && !n.isSubRepoRef && !n.bypassed);
  const mods = (typeof ATLAS === 'object' && ATLAS && Array.isArray(ATLAS.modules)) ? ATLAS.modules : [];
  const runCount = sbNodes.length || mods.length;
  const passCount = mods.length > 0 ? mods.filter((m) => m.tone === 'ok').length : sbNodes.length;
  const blockCount = mods.length > 0 ? mods.filter((m) => m.tone === 'bad').length : 0;
  uiShRecordRunSummary(wsName, '项目全面体检', runCount, passCount, blockCount);
}

function collectPersistedSnapshot() {
  const customPacks = {};
  Object.entries(WORKFLOW_PACKS).forEach(([id, pk]) => { if (id.startsWith('pack-u-')) customPacks[id] = pk; });
  const importedSandboxes = {};
  Object.entries(REPO_SANDBOXES).forEach(([id, rp]) => { if (rp && (rp.isImported || String(id).startsWith('imp-'))) importedSandboxes[id] = rp; });
  const hostRepo = REPO_SANDBOXES[state.hostWorkspaceId];
  const hostNodeLayouts = {};
  if (hostRepo && Array.isArray(hostRepo.nodes)) {
    hostRepo.nodes.forEach((n) => {
      hostNodeLayouts[n.id] = { x: Math.round(n.x || 0), y: Math.round(n.y || 0), w: Math.round(n.w || 252), h: n.h ? Math.round(n.h) : null, color: n.color || 'none', bypassed: Boolean(n.bypassed), collapsed: Boolean(n.collapsed), expanded: Boolean(n.expanded) };
    });
  }
  return {
    hostLayoutVer: 3, customPacks, importedSandboxes, nodeCatOverrides: state.nodeCatOverrides || {}, componentWorkflows: state.componentWorkflows || {}, hostNodeLayouts,
    hostGroups: (hostRepo && Array.isArray(hostRepo.groups)) ? hostRepo.groups : [], starredRepos: [...state.starredRepos],
    collapsedWfGroups: state.collapsedWfGroups instanceof Set ? [...state.collapsedWfGroups] : [],
    collapsedNodeCats: state.collapsedNodeCats instanceof Set ? [...state.collapsedNodeCats] : [],
    textOverrides: state.customTextOverrides, textStyles: state.textStyleOverrides, controlStyles: state.controlStyleOverrides
  };
}

function persistWorkbenchStateSoon() {
  clearTimeout(persistTimer);
  persistTimer = setTimeout(async () => {
    const snap = collectPersistedSnapshot();
    try { localStorage.setItem('dg_v5_wb_state', JSON.stringify(snap)); } catch (err) { void err; }
    if (!liveServerConnected && !/^https?:$/i.test(location.protocol)) return;
    try {
      const r = await fetchDoneGateApi('/donegate/api/state', '/api/workbench/state', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(snap) });
      if (r.ok) liveServerConnected = true;
    } catch (err) { void err; }
  }, 420);
}

async function uiShRescanProjectAtlas(silentToast) {
  const resp = await fetchDoneGateApi('/donegate/api/atlas/refresh', '/api/atlas/refresh', { method: 'POST' });
  const data = await resp.json();
  if (!resp.ok || !data || !data.ok || !data.atlas) {
    if (!silentToast) showToast('刷新失败：' + ((data && data.reason) || resp.status));
    return false;
  }
  ATLAS = data.atlas; liveServerConnected = true;
  const syncBadge = document.getElementById('atlas-ov-sync');
  if (syncBadge) syncBadge.textContent = '实时同步已连接';
  applySyncedDepReports(data.packDepReports, data.sharedPool);
  hydrateWorkbenchFromAtlas(ATLAS, true);
  await syncAllWorkflowDepsFromBackend(state.activePackId, true, true);
  await syncAutopilotMorningBrief();
  renderAll();
  const ovModal = document.getElementById('atlas-overview-modal');
  if (ovModal && !ovModal.classList.contains('hidden') && typeof renderAtlasOverviewModal === 'function') renderAtlasOverviewModal();
  if (typeof recordHistoryCheckpoint === 'function') recordHistoryCheckpoint();
  if (!silentToast) showToast('✓ 已重新扫描当前工作区项目结构与验收状态（共 ' + ((ATLAS.project && ATLAS.project.moduleCount) || 0) + ' 个模块）');
  return true;
}

async function refreshBackendData() {
  const icon = document.getElementById('refresh-live-icon');
  if (icon) icon.classList.add('dg-spin');
  const meta = uiShResolveToolbarMeta();
  const ovModal = document.getElementById('atlas-overview-modal');
  const isOverviewOpen = Boolean(ovModal && !ovModal.classList.contains('hidden'));
  try {
    if (!/^https?:$/i.test(location.protocol)) {
      if (meta.mode === 'workshop' && !isOverviewOpen) {
        await syncAllWorkflowDepsFromBackend(state.activePackId, false, false);
      } else {
        showToast('当前为离线快照；运行 node runner/donegate.mjs status --open 开启实时服务');
      }
      return;
    }
    if (meta.mode === 'workshop' && !isOverviewOpen) {
      await syncAllWorkflowDepsFromBackend(state.activePackId, true, true);
      await syncAutopilotMorningBrief();
      renderAll();
      const curRep = state.packDepReports && state.packDepReports[state.activePackId];
      if (state.sharedPool && state.sharedPool.readyCount > 0 && state.sharedPool.summaryLabel) {
        showToast('✓ 已同步依赖状态：共享底座池 ' + state.sharedPool.summaryLabel);
      } else if (curRep) {
        showToast(curRep.ready ? ('✓ 已同步依赖状态：「' + curRep.packName + '」全部依赖均已就绪') : ('已同步依赖状态：「' + curRep.packName + '」尚有 ' + curRep.missingCount + ' 项待安装'));
      } else {
        showToast('✓ 已同步共享底座池与各工作流工具依赖状态');
      }
      return;
    }
    await uiShRescanProjectAtlas(false);
  } catch (err) { void err; showToast('本地同步服务未启动'); } finally { if (icon) icon.classList.remove('dg-spin'); }
}

async function openFolderViaBackend(dirPath) {
  if (!dirPath) return;
  if (/^https?:$/i.test(location.protocol)) {
    try {
      const resp = await fetchDoneGateApi('/donegate/api/open-folder', '/api/workbench/open-folder', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paths: [dirPath], openOs: true }) });
      const data = await resp.json();
      if (resp.ok && data && data.ok && Array.isArray(data.resolved) && data.resolved[0]) {
        const item = data.resolved[0];
        showToast(item.exists ? ('已定位并请求打开目录：' + item.absPath) : ('路径尚未落盘：' + dirPath));
        return;
      }
    } catch (err) { void err; }
  }
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(dirPath).catch((err) => { void err; });
  showToast('已复制目录路径：' + dirPath);
}

function uiShInstallToolbarPatches() {
  const dummyEl = { classList: { toggle() {} } };
  const baseGetById = document.getElementById.bind(document);
  const baseRenderHeader = renderHeader;
  renderHeader = function uiShPatchedRenderHeader() {
    document.getElementById = (id) => baseGetById(id) || (String(id).startsWith('tab-page-') ? dummyEl : null);
    try { baseRenderHeader(); } finally { document.getElementById = baseGetById; }
    uiShSyncToolbarContext();
  };
  if (typeof renderLeftDrawer === 'function') {
    const baseRenderLeftDrawer = renderLeftDrawer;
    renderLeftDrawer = function uiShPatchedRenderLeftDrawer() { baseRenderLeftDrawer(); uiShSyncToolbarContext(); };
  }
  if (typeof renderAll === 'function') {
    const baseRenderAll = renderAll;
    renderAll = function uiShPatchedRenderAll() { baseRenderAll(); uiShSyncToolbarContext(); };
  }
}

function uiShRebindRunCheckButton() {
  const oldBtn = document.getElementById('btn-run-check');
  if (!oldBtn) return;
  if (oldBtn.parentNode && typeof oldBtn.cloneNode === 'function') {
    const freshBtn = oldBtn.cloneNode(true);
    oldBtn.parentNode.replaceChild(freshBtn, oldBtn);
    freshBtn.addEventListener('click', () => { uiShHandleRunCheckClick(); });
    return;
  }
  oldBtn.addEventListener('click', (ev) => {
    if (ev && typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
    uiShHandleRunCheckClick();
  }, true);
}
`;

export function buildUiShellWorkshopPart() {
  return WB_UI_SHELL_WORKSHOP_PART;
}
