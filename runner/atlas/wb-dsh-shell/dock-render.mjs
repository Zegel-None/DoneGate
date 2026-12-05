// DSH 壳层片段：独立对话抽屉、底部输入底座、明暗主题同步与源码预览面板渲染
function wbDshSaveSimPref(k, v) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(k, String(v));
  } catch (err) {
    void err;
  }
}

function wbDshShouldSuppressStandaloneDock() {
  if (IS_DSH_EMBED) return true;
  return DSH_URL_PARAMS.get('subagent') === '1';
}

function wbDshInitThemeAndViewport() {
  const suppressDock = wbDshShouldSuppressStandaloneDock();
  document.body.classList.add(suppressDock ? 'is-dsh-embed' : 'has-dsh-dock');
  state.rightOpen = false;
  const hostTheme = DSH_URL_PARAMS.get('theme');
  if (suppressDock && (hostTheme === 'dark' || hostTheme === 'light')) {
    state.theme = hostTheme;
    applyThemeClasses(hostTheme);
  }
  if (suppressDock && window.innerWidth < 820) state.leftOpen = false;
  window.addEventListener('resize', () => {
    if (suppressDock && window.innerWidth < 780 && state.leftOpen) {
      state.leftOpen = false;
      renderLeftDrawer();
      requestAnimationFrame(fitCanvas);
    }
  });
}

function wbDshMountShellDom() {
  const hint = document.getElementById('subtle-canvas-hint');
  if (hint) hint.textContent = 'Alt+单击任意卡片/连线/按钮累加引用 · 双击文字改名';
  const world = document.getElementById('canvas-world');
  if (world && !document.getElementById('dsh-anchors-layer')) {
    const ancLayer = document.createElement('div');
    ancLayer.id = 'dsh-anchors-layer';
    ancLayer.setAttribute('data-ui-owner', 'runner/atlas/wb-dsh-bridge.mjs');
    world.appendChild(ancLayer);
  }
  if (wbDshShouldSuppressStandaloneDock()) return;
  const stageEl = document.getElementById('canvas-stage');
  const mainRow = stageEl ? stageEl.parentElement : null;
  if (mainRow && !document.getElementById('dsh-right-preview')) {
    const rp = document.createElement('aside');
    rp.id = 'dsh-right-preview';
    rp.setAttribute('data-ui-owner', 'runner/atlas/wb-dsh-shell.mjs');
    rp.className = 'selectable-text';
    mainRow.appendChild(rp);
  }
  if (!document.getElementById('dsh-composer-shell') && !document.getElementById('dg-dsh-standalone-dock')) {
    const shell = document.createElement('footer');
    shell.id = 'dsh-composer-shell';
    shell.setAttribute('data-ui-owner', 'runner/atlas/wb-dsh-shell.mjs');
    shell.innerHTML = [
      '<div id="dg-dsh-standalone-dock" style="display:contents;" data-ui-owner="runner/atlas/wb-dsh-shell.mjs">',
      '  <div id="dsh-input-dock" data-ui-owner="runner/atlas/wb-dsh-shell.mjs"></div>',
      '  <div id="dsh-standalone-card" data-ui-owner="runner/atlas/wb-dsh-shell.mjs">',
      '    <div id="dsh-quote-row" class="flex flex-wrap items-center gap-1.5"></div>',
      '    <div class="flex items-center gap-2.5">',
      '      <input id="dsh-sim-input" type="text" placeholder="发消息或创建任务，/ 调用指令，@ 文件或对话" class="flex-1 min-w-0 bg-transparent text-[13.5px] outline-none" style="color:var(--text-main);">',
      '      <button type="button" id="dsh-sim-send" class="w-7 h-7 rounded-full inline-flex items-center justify-center shrink-0" style="background:var(--btn-primary-bg);color:var(--btn-primary-fg);" aria-label="发送">',
      '        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M8.31 0.98c.36.07.67.22.95.45.22.18.47.43.72.68l4.73 4.72-1.42 1.42L9 3.96v11.08H7V3.96L2.71 8.25 1.29 6.83l4.73-4.72c.25-.25.49-.5.72-.68.24-.19.54-.39.95-.45.21-.03.41-.02.62 0Z"/></svg>',
      '      </button>',
      '    </div>',
      '  </div>',
      '</div>'
    ].join('');
    document.body.appendChild(shell);
  }
}

function wbDshFindLatestAgentText(top) {
  for (let i = dshRuntime.chatHistory.length - 1; i >= 0; i--) {
    const msg = dshRuntime.chatHistory[i];
    if (msg && msg.role === 'assistant' && msg.text) {
      return String(msg.text).replace(/\s+/g, ' ').trim();
    }
  }
  if (top && top.title) return String(top.title).trim();
  return '';
}

function wbDshBuildAgentPrefixHtml(agName) {
  if (dshRuntime.editingAgentName) {
    return '<input id="dg-sim-agent-name-inp" type="text" value="' + esc(agName) +
      '" class="px-1.5 py-0.5 rounded text-xs font-semibold outline-none" style="width:88px;background:var(--bg);color:var(--text-main);border:0.5px solid var(--border-strong);">';
  }
  return '<span data-dg-rename-agent="1" title="双击可给 Agent 改名（如：小小张）" class="font-semibold shrink-0 select-none cursor-text" style="color:var(--text-main);">' + esc(agName) + '：</span>';
}

function wbDshBuildChatTurnsHtml(prefixHtml) {
  if (!dshRuntime.chatHistory.length) {
    return '<div class="text-xs py-1" style="color:var(--text-muted);">暂无历史对话，直接在下方输入框发送消息即可开始协作。</div>';
  }
  return dshRuntime.chatHistory.map((m) => {
    if (m.role === 'user') return '<div class="dsh-chat-bubble is-user">' + esc(m.text) + '</div>';
    return '<div class="dsh-chat-bubble is-agent"><div class="mb-0.5">' + prefixHtml +
      '</div><div style="white-space:pre-wrap;">' + esc(m.text) + '</div></div>';
  }).join('');
}

function wbDshBuildExpandedDockHtml(prefixHtml, top) {
  const pinned = Boolean(dshRuntime.dockPinned);
  const pinBg = pinned ? 'var(--btn-primary-bg)' : 'var(--surface-soft)';
  const pinFg = pinned ? 'var(--btn-primary-fg)' : 'var(--text-secondary)';
  const pinTxt = pinned ? '已固定' : '固定';
  const pinBtn = '<button type="button" data-dg-toggle-pin="1" style="position:absolute;top:8px;right:12px;z-index:8;height:24px;padding:0 9px;border-radius:8px;font-size:11.5px;font-weight:500;cursor:pointer;border:0.5px solid var(--border-strong);background:' +
    pinBg + ';color:' + pinFg + ';">📌 ' + pinTxt + '</button>';
  const resizeGrip = '<div data-dg-sim-resize="1" title="上下拖动调整窗口高度（自动记忆）" style="position:absolute;top:0;left:0;right:0;height:10px;cursor:ns-resize;z-index:7;display:flex;align-items:center;justify-content:center;"><span style="width:32px;height:3px;border-radius:999px;background:var(--text-muted);opacity:0.35;"></span></div>';
  let targetBar = '';
  if (top && top.targetNodeId) {
    targetBar = '<div class="flex items-center justify-between gap-2 text-xs px-2.5 py-1.5 rounded-lg" style="background:var(--surface-soft);color:var(--text-secondary);"><span class="truncate">' +
      esc(top.title) + '</span><button type="button" class="dg-micro-btn shrink-0" data-dock-fly="' + esc(top.targetNodeId) + '">定位节点</button></div>';
  }
  return resizeGrip + pinBtn +
    '<div id="dg-sim-chat-scroll" class="flex-1 min-h-0 overflow-y-auto px-4 pt-4 pb-3 flex flex-col gap-3">' +
    wbDshBuildChatTurnsHtml(prefixHtml) + targetBar + '</div>';
}

function wbDshBuildCollapsedDockHtml(prefixHtml, latestAgentTxt) {
  const colorVar = latestAgentTxt ? 'var(--text-secondary)' : 'var(--text-muted)';
  const cls = latestAgentTxt.length > 40 ? 'dg-sim-marquee' : '';
  return '<div style="height:34px;padding:0 16px;display:flex;align-items:center;gap:4px;font-size:13px;overflow:hidden;">' +
    prefixHtml +
    '<div class="dg-sim-pop flex-1 min-w-0 overflow-hidden whitespace-nowrap" style="color:' + colorVar + ';">' +
    '<span class="' + cls + '">' + esc(latestAgentTxt || '等待新消息…') + '</span></div></div>';
}

function wbDshComputeDockClassName(exp, isQ) {
  const parts = [];
  if (exp) parts.push('is-expanded ');
  if (dshRuntime.isResizingDock) parts.push('is-dragging ');
  if (isQ) parts.push('is-question');
  return parts.join('');
}

function wbDshBindAgentNameInput() {
  if (!dshRuntime.editingAgentName) return;
  const ni = document.getElementById('dg-sim-agent-name-inp');
  if (!ni) return;
  ni.focus();
  ni.select();
  const commit = () => {
    const nv = String(ni.value || '').trim().slice(0, 24) || 'Agent';
    dshRuntime.agentName = nv;
    dshRuntime.editingAgentName = false;
    wbDshSaveSimPref('dg_dsh_agent_name', nv);
    window.renderDshStandaloneShell();
  };
  ni.onblur = commit;
  ni.onkeydown = (ke) => {
    ke.stopPropagation();
    if (ke.key === 'Enter') {
      commit();
    } else if (ke.key === 'Escape') {
      dshRuntime.editingAgentName = false;
      window.renderDshStandaloneShell();
    }
  };
}

function wbDshRenderInputDock() {
  const dock = document.getElementById('dsh-input-dock');
  if (!dock) return;
  const top = dshRuntime.dockItems[0] || null;
  const isQ = Boolean(top && (top.kind === 'question' || top.kind === 'blocked'));
  const exp = Boolean(dshRuntime.dockPinned || dshRuntime.dockExpanded || dshRuntime.isResizingDock || isQ);
  const hPx = Math.max(128, Math.min(640, Number(dshRuntime.dockHeight || 280)));
  const agName = String(dshRuntime.agentName || 'Agent');
  const innerH = exp ? hPx : 34;
  dock.style.height = (innerH + 28) + 'px';
  dock.className = wbDshComputeDockClassName(exp, isQ);
  const prefixHtml = wbDshBuildAgentPrefixHtml(agName);
  if (exp) {
    dock.innerHTML = wbDshBuildExpandedDockHtml(prefixHtml, top);
    const sc = document.getElementById('dg-sim-chat-scroll');
    if (sc) sc.scrollTop = sc.scrollHeight;
  } else {
    dock.innerHTML = wbDshBuildCollapsedDockHtml(prefixHtml, wbDshFindLatestAgentText(top));
  }
  wbDshBindAgentNameInput();
}

function wbDshSyncEmbedDock() {
  if (!window.parent || window.parent === window) return;
  const origin = location && location.origin && location.origin !== 'null' ? location.origin : '';
  const targetOrigin = origin || (location && location.protocol === 'http:' ? 'http://127.0.0.1' : '');
  if (!targetOrigin) return;
  window.parent.postMessage({
    source: 'donegate-canvas',
    sessionId: DSH_SESSION_ID,
    type: 'dg:dock-sync',
    items: dshRuntime.dockItems,
    messages: dshRuntime.chatHistory
  }, targetOrigin);
}

function wbDshRenderRightPreview() {
  const rp = document.getElementById('dsh-right-preview');
  if (!rp) return;
  rp.classList.toggle('is-open', Boolean(dshRuntime.rightPreview.open));
  if (!dshRuntime.rightPreview.open) return;
  rp.innerHTML = '<div class="px-3 py-2 border-b flex items-center justify-between text-xs" style="border-color:var(--border-subtle);">' +
    '<span class="font-semibold truncate">源码与改动预览 · ' + esc(dshRuntime.rightPreview.title) + '</span>' +
    '<button type="button" class="dg-micro-btn" data-close-rp="1">关闭</button></div>' +
    '<div class="px-3 py-1.5 text-[11px] font-mono border-b truncate" style="color:var(--text-secondary);border-color:var(--border-subtle);">' + esc(dshRuntime.rightPreview.path) + '</div>' +
    '<pre class="flex-1 overflow-auto p-3 m-0 text-[11px] font-mono leading-relaxed" style="background:var(--surface-soft);color:var(--text-main);">' + esc(dshRuntime.rightPreview.diffText) + '</pre>';
}

function wbDshRenderShell() {
  if (DSH_URL_PARAMS.get('subagent') === '1') return;
  if (IS_DSH_EMBED) {
    wbDshSyncEmbedDock();
    return;
  }
  const qRow = document.getElementById('dsh-quote-row');
  if (qRow) {
    qRow.innerHTML = dshRuntime.quotes.map((q, idx) => (
      '<span class="dsh-quote-chip" data-tip="' + esc(q.summary.title + ' · ' + q.summary.detail) + '">' +
      '<span>' + esc(q.summary.label) + '</span>' +
      '<button type="button" data-rm-quote="' + idx + '" aria-label="移除引用">×</button></span>'
    )).join('');
  }
  wbDshRenderInputDock();
  wbDshRenderRightPreview();
}

export const WB_DSH_DOCK_RENDER_FNS = [
  wbDshSaveSimPref, wbDshShouldSuppressStandaloneDock, wbDshInitThemeAndViewport, wbDshMountShellDom,
  wbDshFindLatestAgentText, wbDshBuildAgentPrefixHtml, wbDshBuildChatTurnsHtml, wbDshBuildExpandedDockHtml,
  wbDshBuildCollapsedDockHtml, wbDshComputeDockClassName, wbDshBindAgentNameInput, wbDshRenderInputDock,
  wbDshSyncEmbedDock, wbDshRenderRightPreview, wbDshRenderShell
];
