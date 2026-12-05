// 工作台壳层片段：实时会话请求、顶栏上下文感知、主题切换与 ATLAS 注水
const WB_UI_SHELL_HYDRATION_PART = String.raw`
let liveServerConnected = false;
let persistTimer = null;
let dgEventSource = null;
let lastAutoDepSyncTs = 0;
let uiShAutopilotToken = 0;
let uiShAutopilotPinned = false;
const dgDepPollTimers = new Map();

const UI_SH_RUN_CHECK_TIP = '输入：当前工作区项目源码 → 执行：按画布连线依次真实运行各检查节点工具 → 输出：点亮每张卡片过关/拦截状态并生成可查看的检查记录';
const UI_SH_AUTOPILOT_IDLE_TIP = '启动过夜无人值守长跑：每步落盘断点检查点，遇三重防烧钱熔断或人工闸门自动安全停机并生成早间简报';
const UI_SH_AUTOPILOT_ACTIVE_TIP = '挂机正在后台自动推进（每步自动落盘断点检查点）· 再次点击可立即停止挂机';

function withDshSessionUrl(rawUrl) {
  const sid = (typeof DSH_SESSION_ID !== 'undefined' && DSH_SESSION_ID) ? String(DSH_SESSION_ID) : '';
  if (!sid || sid === 'default' || !String(rawUrl || '').startsWith('/donegate/api/')) return rawUrl;
  return rawUrl + (rawUrl.includes('?') ? '&' : '?') + 'sessionId=' + encodeURIComponent(sid);
}

async function fetchDoneGateApi(primaryUrl, fallbackUrl, init) {
  const sid = (typeof DSH_SESSION_ID !== 'undefined' && DSH_SESSION_ID && DSH_SESSION_ID !== 'default') ? String(DSH_SESSION_ID) : '';
  const mergedInit = sid ? { ...(init || {}), headers: { ...((init && init.headers) || {}), 'x-dsh-session-id': sid } } : init;
  const r = await fetch(withDshSessionUrl(primaryUrl), mergedInit);
  return (r.status === 404 && fallbackUrl) ? fetch(fallbackUrl, init) : r;
}

function uiShResolveToolbarMeta() {
  const isWS = state.page === 'workshop';
  const runLabel = isWS ? '▶ 运行检查流' : '▶ 全面体检项目';
  if (!isWS) {
    return { mode: 'sandbox', runLabel, refreshShort: '重扫项目代码', refreshFull: '↻ 重扫项目代码', refreshTip: '重新扫描当前工作区项目的文件结构、模块连线与验收状态' };
  }
  return { mode: 'workshop', runLabel, refreshShort: '同步依赖状态', refreshFull: '↻ 同步依赖状态', refreshTip: '重新核对共享底座池与各工作流所需工具的安装就绪状态' };
}

function uiShRenderAutopilotButton() {
  const btn = document.getElementById('btn-autopilot');
  if (!btn) return;
  const active = Boolean(state.autopilotActive);
  const dot = document.getElementById('autopilot-pulse-dot');
  const labelEl = document.getElementById('autopilot-btn-label') || btn.querySelector('span');
  btn.setAttribute('data-autopilot-active', active ? '1' : '0');
  btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  btn.setAttribute('data-tip', active ? UI_SH_AUTOPILOT_ACTIVE_TIP : UI_SH_AUTOPILOT_IDLE_TIP);
  if (dot) dot.classList.toggle('hidden', !active);
  if (labelEl) labelEl.textContent = active ? '🟢 挂机运行中' : '🌙 挂机长跑';
  Object.assign(btn.style, active
    ? { background: 'rgba(22, 163, 74, 0.16)', borderColor: '#16a34a', color: 'var(--ok)', fontWeight: '600' }
    : { background: '', borderColor: '', color: '', fontWeight: '' });
}

function uiShSyncToolbarContext() {
  const meta = uiShResolveToolbarMeta();
  const runBtn = document.getElementById('btn-run-check');
  const runLabelEl = document.getElementById('run-btn-label');
  if (runLabelEl) runLabelEl.textContent = meta.runLabel;
  if (runBtn) {
    runBtn.setAttribute('aria-label', meta.runLabel);
    runBtn.setAttribute('data-tip', UI_SH_RUN_CHECK_TIP);
  }
  const refBtn = document.getElementById('btn-refresh-live');
  const refLabelEl = document.getElementById('refresh-live-label');
  if (refLabelEl) refLabelEl.textContent = meta.refreshShort;
  if (refBtn) {
    refBtn.setAttribute('aria-label', meta.refreshFull);
    refBtn.setAttribute('data-refresh-mode', meta.mode);
    refBtn.setAttribute('data-tip', meta.refreshTip);
  }
  uiShRenderAutopilotButton();
  if (typeof uiShRenderCheckFailBanner === 'function') uiShRenderCheckFailBanner();
}

function applySyncedDepReports(reports, sharedPool) {
  if (!state.packDepReports) state.packDepReports = {};
  if (sharedPool && typeof sharedPool === 'object') state.sharedPool = sharedPool;
  if (reports && typeof reports === 'object') {
    state.packDepReports = { ...state.packDepReports, ...reports };
    Object.entries(reports).forEach(([pid, rep]) => {
      if (!rep || typeof rep !== 'object') return;
      if (rep.ready && state.provisioningPacks) delete state.provisioningPacks[pid];
      if (Array.isArray(rep.items)) {
        rep.items.filter((it) => it && it.ready).forEach((it) => {
          (it.nodeIds || []).forEach((nid) => {
            if (state.provisioningNodes) delete state.provisioningNodes[nid];
            if (state.nodeTelemetry && state.nodeTelemetry[nid] && state.nodeTelemetry[nid].exitCode === 3) delete state.nodeTelemetry[nid];
          });
        });
      }
    });
  }
}

function applyThemeClasses(theme) {
  const isDark = theme === 'dark';
  document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
  document.body.classList.toggle('dark-mode', isDark);
}

function toggleTheme() {
  state.theme = state.theme === 'light' ? 'dark' : 'light';
  applyThemeClasses(state.theme);
  try { localStorage.setItem('dg_v5_theme', state.theme); } catch (err) { void err; }
  renderHeader();
  renderWires();
}

function hydrateWorkbenchFromAtlas(atlasData, preservePositions) {
  if (!atlasData || typeof atlasData !== 'object') return;
  const wb = atlasData.workbench || {};
  if (!state.packDepReports) state.packDepReports = {};
  if (!state.provisioningPacks) state.provisioningPacks = {};
  if (!state.provisioningNodes) state.provisioningNodes = {};
  if (!state.nodeTelemetry) state.nodeTelemetry = {};
  if (!state.componentWorkflows) state.componentWorkflows = {};
  if (typeof state.autopilotActive !== 'boolean') state.autopilotActive = false;
  if (!(state.collapsedWfGroups instanceof Set)) state.collapsedWfGroups = new Set();
  if (!(state.collapsedNodeCats instanceof Set)) state.collapsedNodeCats = new Set();
  applySyncedDepReports(wb.packDepReports, wb.sharedPool);

  if (Array.isArray(wb.registeredTemplates)) {
    wb.registeredTemplates.forEach((tpl) => {
      if (tpl && tpl.tplId && !BLOCK_TEMPLATES[tpl.tplId]) {
        BLOCK_TEMPLATES[tpl.tplId] = tpl;
        if (tpl.category && !CATEGORY_LIST.includes(tpl.category)) CATEGORY_LIST.push(tpl.category);
      }
    });
  }

  if (wb.hostSandbox && Array.isArray(wb.hostSandbox.nodes) && wb.hostSandbox.nodes.length > 0) {
    const prevHost = REPO_SANDBOXES[wb.hostSandbox.id];
    const nextHost = JSON.parse(JSON.stringify(wb.hostSandbox));
    if (preservePositions && prevHost && Array.isArray(prevHost.nodes)) {
      const prevMap = new Map(prevHost.nodes.map((n) => [n.id, n]));
      nextHost.nodes.forEach((n) => {
        const old = prevMap.get(n.id);
        if (old) Object.assign(n, { x: old.x, y: old.y, w: old.w, h: old.h, color: old.color, bypassed: old.bypassed, collapsed: old.collapsed });
      });
      if (Array.isArray(prevHost.groups)) nextHost.groups = prevHost.groups;
    }
    REPO_SANDBOXES[nextHost.id] = nextHost;
    if (!preservePositions) { state.hostWorkspaceId = nextHost.id; state.viewingRepoId = nextHost.id; }
  }

  if (Array.isArray(wb.siblingSandboxes)) {
    wb.siblingSandboxes.forEach((sib) => { if (sib && sib.id && !REPO_SANDBOXES[sib.id]) REPO_SANDBOXES[sib.id] = sib; });
  }

  const sv = wb.savedState;
  if (sv && typeof sv === 'object' && sv.importedSandboxes) {
    const impList = Array.isArray(sv.importedSandboxes) ? sv.importedSandboxes : Object.values(sv.importedSandboxes);
    impList.forEach((sb) => { if (sb && sb.id) REPO_SANDBOXES[sb.id] = { ...sb, isImported: true }; });
  }
  if (!preservePositions && sv && typeof sv === 'object') {
    if (sv.customPacks && typeof sv.customPacks === 'object') {
      Object.entries(sv.customPacks).forEach(([k, v]) => {
        if (v && v.id) { WORKFLOW_PACKS[k] = v; if (v.group && !WORKFLOW_GROUPS.includes(v.group)) WORKFLOW_GROUPS.push(v.group); }
      });
    }
    if (sv.nodeCatOverrides && typeof sv.nodeCatOverrides === 'object') {
      state.nodeCatOverrides = { ...(state.nodeCatOverrides || {}), ...sv.nodeCatOverrides };
      Object.entries(state.nodeCatOverrides).forEach(([tid, cat]) => {
        if (cat && BLOCK_TEMPLATES[tid]) { BLOCK_TEMPLATES[tid].category = cat; if (!CATEGORY_LIST.includes(cat)) CATEGORY_LIST.push(cat); }
      });
    }
    if (sv.componentWorkflows && typeof sv.componentWorkflows === 'object') state.componentWorkflows = { ...state.componentWorkflows, ...sv.componentWorkflows };
    if (Array.isArray(sv.starredRepos) && sv.starredRepos.length > 0) state.starredRepos = new Set(sv.starredRepos);
    if (Array.isArray(sv.collapsedWfGroups)) state.collapsedWfGroups = new Set(sv.collapsedWfGroups);
    if (Array.isArray(sv.collapsedNodeCats)) state.collapsedNodeCats = new Set(sv.collapsedNodeCats);
    if (sv.textOverrides && typeof sv.textOverrides === 'object') state.customTextOverrides = { ...state.customTextOverrides, ...sv.textOverrides };
    if (sv.textStyles && typeof sv.textStyles === 'object') state.textStyleOverrides = { ...state.textStyleOverrides, ...sv.textStyles };
    if (sv.controlStyles && typeof sv.controlStyles === 'object') state.controlStyleOverrides = { ...state.controlStyleOverrides, ...sv.controlStyles };
  }
}
`;

export function buildUiShellHydrationPart() {
  return WB_UI_SHELL_HYDRATION_PART;
}
