// DSH 壳层片段：指令派发、抽屉拖拽缩放、右键/微卡点击、宿主 postMessage 与 SSE 脉冲监听
function wbDshResolveCurrentScopeTitle() {
  if (state.page === 'workshop') return WORKFLOW_PACKS[state.activePackId].name;
  return REPO_SANDBOXES[state.viewingRepoId].name;
}

function wbDshPickPromptColor(prompt) {
  if (prompt.includes('红')) return '#dc2626';
  if (prompt.includes('绿')) return '#16a34a';
  if (prompt.includes('琥珀') || prompt.includes('黄')) return '#d97706';
  return '#3f3f46';
}

function wbDshApplyInstructionTarget(t, prompt, isAsk) {
  if (t.isBlank && !isAsk) {
    dshRuntime.dockItems.unshift({
      id: 'q-' + Date.now(),
      kind: 'question',
      targetNodeId: t.id,
      confirmBlankNodeId: t.id,
      title: '「' + t.title + '」尚为空白待定节点，要先挂载确定性门禁模块再派工吗？'
    });
    return;
  }
  if (isAsk) {
    const body = t.kind === 'wire'
      ? '此连线负责将上游产物契约化传递给下游，并在门禁未绿 (exit 1/2/3) 时按上限自动触发 fresh_ralph 干净上下文重试。'
      : '「' + t.title + '」受契约范围保护，仅允许被指派的工兵子代理在授权目录内写入并通过 0/1/2/3 退出码验真。';
    dshRuntime.anchors.set(t.key, { mode: 'explain', targetKind: t.kind, targetId: t.id, title: t.title, body });
    return;
  }
  if (t.kind === 'button' && t.controlRef && /(红|绿|蓝|黄|琥珀|紫)/.test(prompt)) {
    state.controlStyleOverrides[t.controlRef] = { color: wbDshPickPromptColor(prompt) };
    applyAllControlStyleOverrides();
    if (typeof recordHistoryCheckpoint === 'function') recordHistoryCheckpoint();
  }
  dshRuntime.anchors.set(t.key, { mode: 'pill', tone: 'run', targetKind: t.kind, targetId: t.id, badge: '改码验真中 · 1/2' });
  renderDshCanvasAnchors();
  setTimeout(() => {
    dshRuntime.anchors.set(t.key, {
      mode: 'verdict', tone: 'ok', targetKind: t.kind, targetId: t.id,
      firstFile: t.firstFile, line1: '🟢 门禁通过 · 已改好', line2: '门禁 3/3 · 1 文件 (+14/-3)'
    });
    renderDshCanvasAnchors();
  }, 380);
}

function wbDshDispatchInstruction(rawPrompt) {
  const prompt = String(rawPrompt || '').trim();
  if (!prompt && !dshRuntime.quotes.length) return;
  const targets = dshRuntime.quotes.slice();
  const quoteTagStr = targets.map((t) => t.summary.label).join(' ');
  const prefix = quoteTagStr ? quoteTagStr + ' ' : '';
  dshRuntime.chatHistory.push({
    id: 'u-' + Date.now(),
    role: 'user',
    text: prefix + (prompt || '执行改码与门禁验真')
  });
  dshRuntime.quotes = [];
  const inp = document.getElementById('dsh-sim-input');
  if (inp) inp.value = '';
  if (!targets.length) {
    const reply = '已扫描当前「' + wbDshResolveCurrentScopeTitle() + '」并对齐确定性门禁状态。';
    dshRuntime.chatHistory.push({ id: 'a-' + Date.now(), role: 'assistant', text: reply });
    window.renderDshStandaloneShell();
    return;
  }
  const isAsk = /(解释|什么意思|干什么|用途|为什么|含义|\?|？)/.test(prompt);
  targets.forEach((t) => {
    wbDshApplyInstructionTarget(t, prompt, isAsk);
  });
  const replyText = isAsk
    ? '已在对应元素上方挂出契约与职责说明。'
    : '已对 ' + targets.map((t) => '「' + t.title + '」').join('、') + ' 完成改码并通过确定性门禁验真。';
  dshRuntime.chatHistory.push({ id: 'a-' + Date.now(), role: 'assistant', text: replyText });
  renderDshCanvasAnchors();
  window.renderDshStandaloneShell();
}

function wbDshStartDockResize(e, dockEl) {
  e.preventDefault();
  e.stopPropagation();
  const startY = e.clientY;
  const startH = Number(dshRuntime.dockHeight || 280);
  dshRuntime.isResizingDock = true;
  dockEl.classList.add('is-dragging');
  const onMove = (ev) => {
    const nextH = Math.max(128, Math.min(640, Math.round(startH + (startY - ev.clientY))));
    dshRuntime.dockHeight = nextH;
    dockEl.style.height = (nextH + 28) + 'px';
  };
  const onUp = () => {
    dshRuntime.isResizingDock = false;
    dockEl.classList.remove('is-dragging');
    wbDshSaveSimPref('dg_dsh_dock_height', dshRuntime.dockHeight || 280);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
}

function wbDshBindDockEvents() {
  const dockEl = document.getElementById('dsh-input-dock');
  if (!dockEl) return;
  dockEl.addEventListener('mouseenter', () => {
    dshRuntime.dockExpanded = true;
    window.renderDshStandaloneShell();
  });
  dockEl.addEventListener('mouseleave', () => {
    if (!dshRuntime.editingAgentName && !dshRuntime.isResizingDock) {
      dshRuntime.dockExpanded = false;
      window.renderDshStandaloneShell();
    }
  });
  dockEl.addEventListener('wheel', (e) => {
    e.stopPropagation();
  }, { passive: true });
  dockEl.addEventListener('dblclick', (e) => {
    if (!e.target.closest('[data-dg-rename-agent]')) return;
    e.preventDefault();
    e.stopPropagation();
    dshRuntime.editingAgentName = true;
    window.renderDshStandaloneShell();
  });
  dockEl.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('[data-dg-sim-resize]')) return;
    wbDshStartDockResize(e, dockEl);
  });
}

function wbDshCloseExplainAnchors() {
  let closedExplain = false;
  dshRuntime.anchors.forEach((v, k) => {
    if (v.mode === 'explain') {
      dshRuntime.anchors.delete(k);
      closedExplain = true;
    }
  });
  if (closedExplain) renderDshCanvasAnchors();
}

function wbDshHandlePointerDown(e) {
  if (e.altKey && e.button === 0) {
    const q = wbDshResolveAltClickQuote(e.target);
    if (q) {
      dshRuntime._suppressAltClickUntil = Date.now() + 800;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      emitDshQuote(q);
      return;
    }
  }
  if (!e.target.closest('.dg-micro-card, .dg-micro-pill, #ctx-root-menu')) {
    wbDshCloseExplainAnchors();
  }
}

function wbDshHandleContextAction(dctx) {
  const mode = dctx.getAttribute('data-dsh-ctx');
  if (mode === 'quote-card') {
    const nd = getActiveNodesList().find((n) => n.id === dctx.getAttribute('data-node'));
    if (nd) {
      const cDom = document.getElementById('card-' + nd.id);
      emitDshQuote(wbDshBuildNodeQuote(nd, cDom));
    }
  } else if (mode === 'preview-card') {
    const nd = getActiveNodesList().find((n) => n.id === dctx.getAttribute('data-node'));
    if (nd) {
      const m = resolveNodeScopeMeta(nd);
      openRightFilePreview(m.firstFile, nd.title);
    }
  } else if (mode === 'quote-wire') {
    const lid = dctx.getAttribute('data-link');
    emitDshQuote(buildDshQuoteTarget({ kind: 'wire', id: lid, title: '连线 ' + lid, uiOwner: 'runner/atlas/wb-render-wires.mjs' }));
  }
  closeCascadingMenus();
}

function wbDshPinAnchorNote(key) {
  const a = dshRuntime.anchors.get(key);
  const nd = a ? getActiveNodesList().find((n) => n.id === a.targetId) : null;
  if (nd && a) {
    nd.tip = a.body;
    showToast('📌 已存入「' + nd.title + '」节点悬停备注');
  }
  dshRuntime.anchors.delete(key);
  renderDshCanvasAnchors();
}

function wbDshHandleAnchorClick(target) {
  const wExp = target.closest('[data-wire-ctx="explain"]');
  if (wExp) {
    const lid = wExp.getAttribute('data-link');
    dshRuntime.anchors.set('wire:' + lid, {
      mode: 'explain', targetKind: 'wire', targetId: lid, title: '连线说明',
      body: '此连线传递上游确定性契约信号，门禁未通过时按回跳上限触发干净上下文修复。'
    });
    closeCascadingMenus();
    renderDshCanvasAnchors();
    return true;
  }
  const ancClose = target.closest('[data-anc-close]');
  if (ancClose) {
    dshRuntime.anchors.delete(ancClose.getAttribute('data-anc-close'));
    renderDshCanvasAnchors();
    return true;
  }
  const ancDiff = target.closest('[data-anc-diff]');
  if (ancDiff) {
    const a = dshRuntime.anchors.get(ancDiff.getAttribute('data-anc-diff'));
    if (a) openRightFilePreview(a.firstFile, a.line1);
    return true;
  }
  const ancUndo = target.closest('[data-anc-undo]');
  if (ancUndo) {
    dshRuntime.anchors.delete(ancUndo.getAttribute('data-anc-undo'));
    if (typeof undoLastAction === 'function') undoLastAction();
    renderDshCanvasAnchors();
    return true;
  }
  const ancPin = target.closest('[data-anc-pin-note]');
  if (ancPin) {
    wbDshPinAnchorNote(ancPin.getAttribute('data-anc-pin-note'));
    return true;
  }
  return false;
}

function wbDshConfirmBlankNode(nid) {
  const nd = getActiveNodesList().find((n) => n.id === nid);
  if (nd) {
    nd.isBlank = false;
    nd.title = '确定性门禁节点';
    nd.sub = 'adapter_gate · exit 0/1/2/3';
  }
  dshRuntime.dockItems.shift();
  renderAll();
  window.renderDshStandaloneShell();
  showToast('✓ 已挂载确定性门禁模块');
}

function wbDshHandleDockActionClick(target) {
  const rmQ = target.closest('[data-rm-quote]');
  if (rmQ) {
    dshRuntime.quotes.splice(Number(rmQ.getAttribute('data-rm-quote')), 1);
    window.renderDshStandaloneShell();
    return true;
  }
  if (target.closest('[data-dock-dismiss]')) {
    dshRuntime.dockItems.shift();
    window.renderDshStandaloneShell();
    return true;
  }
  const flyBtn = target.closest('[data-dock-fly]');
  if (flyBtn) {
    flyCanvasToNode(flyBtn.getAttribute('data-dock-fly'));
    return true;
  }
  const blankBtn = target.closest('[data-dock-confirm-blank]');
  if (blankBtn) {
    wbDshConfirmBlankNode(blankBtn.getAttribute('data-dock-confirm-blank'));
    return true;
  }
  if (target.closest('[data-close-rp]')) {
    dshRuntime.rightPreview.open = false;
    window.renderDshStandaloneShell();
    return true;
  }
  if (target.closest('#dsh-sim-send')) {
    const inp = document.getElementById('dsh-sim-input');
    wbDshDispatchInstruction(inp ? inp.value : '');
    return true;
  }
  return false;
}

function wbDshHandleClick(e) {
  if (e.target.closest('[data-dg-toggle-pin]')) {
    e.preventDefault();
    e.stopPropagation();
    dshRuntime.dockPinned = !dshRuntime.dockPinned;
    wbDshSaveSimPref('dg_dsh_dock_pinned', dshRuntime.dockPinned ? '1' : '0');
    window.renderDshStandaloneShell();
    return;
  }
  if (e.target.closest('[data-dsh-quote="selection"]')) {
    emitDshQuote(collectCurrentSelectionAsQuote());
    return;
  }
  const dctx = e.target.closest('[data-dsh-ctx]');
  if (dctx) {
    wbDshHandleContextAction(dctx);
    return;
  }
  if (wbDshHandleAnchorClick(e.target)) return;
  wbDshHandleDockActionClick(e.target);
}

function wbDshHandleHostMessage(ev) {
  const d = ev && ev.data;
  if (!d || typeof d !== 'object') return;
  if (d.type === 'dg:focus-node' && d.nodeId) flyCanvasToNode(String(d.nodeId));
  if (d.type === 'dg:agent-name-sync' && d.agentName) {
    dshRuntime.agentName = String(d.agentName);
    wbDshSaveSimPref('dg_dsh_agent_name', dshRuntime.agentName);
    window.renderDshStandaloneShell();
  }
  if (d.type === 'dg:theme-sync' && (d.theme === 'dark' || d.theme === 'light') && state.theme !== d.theme) {
    state.theme = d.theme;
    applyThemeClasses(d.theme);
  }
}

function wbDshApplyPulseEvent(rawData) {
  try {
    const p = JSON.parse(rawData || '{}');
    if (!p.nodeId) return;
    if (p.status === 'passed') {
      dshRuntime.anchors.set('card:' + p.nodeId, {
        mode: 'verdict', tone: 'ok', targetKind: 'card', targetId: p.nodeId,
        firstFile: 'runner/donegate.mjs', line1: '🟢 门禁通过 · 已改好', line2: p.badgeText || '🟢 exit 0'
      });
    } else {
      const tone = p.status === 'failed' ? 'bad' : 'run';
      dshRuntime.anchors.set('card:' + p.nodeId, {
        mode: 'pill', tone, targetKind: 'card', targetId: p.nodeId, badge: p.badgeText || '⚡ 执行中'
      });
    }
    renderDshCanvasAnchors();
  } catch (err) {
    void err;
  }
}

function wbDshConnectEventStream() {
  if (!/^https?:$/i.test(location.protocol) || typeof EventSource !== 'function') return;
  try {
    const es = new EventSource('/donegate/api/events?sessionId=' + encodeURIComponent(DSH_SESSION_ID));
    es.addEventListener('pulse', (ev) => {
      wbDshApplyPulseEvent(ev.data);
    });
    es.onerror = () => {
      try {
        es.close();
      } catch (err) {
        void err;
      }
    };
  } catch (err) {
    void err;
  }
}

function wbDshSwallowAltFollowup(ev) {
  if (ev.altKey || Date.now() < (dshRuntime._suppressAltClickUntil || 0)) {
    ev.preventDefault();
    ev.stopPropagation();
    ev.stopImmediatePropagation();
  }
}

function wbDshBindEvents() {
  wbDshBindDockEvents();
  const swallowAltFollowup = wbDshSwallowAltFollowup;
  document.addEventListener('click', swallowAltFollowup, true);
  document.addEventListener('pointerup', swallowAltFollowup, true);
  document.addEventListener('pointerdown', wbDshHandlePointerDown, true);
  document.addEventListener('click', wbDshHandleClick);
  const simInp = document.getElementById('dsh-sim-input');
  if (simInp) {
    simInp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        wbDshDispatchInstruction(simInp.value);
      }
    });
  }
  window.addEventListener('message', wbDshHandleHostMessage);
}

function wbDshSyncInitialGrillMeNode() {
  if (typeof ATLAS === 'undefined' || !ATLAS || !ATLAS.workbench || !ATLAS.workbench.savedState) return;
  const savedGrill = ATLAS.workbench.savedState.grillMeNode;
  if (savedGrill && typeof syncGrillMeNodeToHostKanban === 'function') {
    syncGrillMeNodeToHostKanban(savedGrill);
  }
}

export const WB_DSH_EVENT_HANDLER_FNS = [
  wbDshResolveCurrentScopeTitle, wbDshPickPromptColor, wbDshApplyInstructionTarget, wbDshDispatchInstruction,
  wbDshStartDockResize, wbDshBindDockEvents, wbDshCloseExplainAnchors, wbDshHandlePointerDown,
  wbDshHandleContextAction, wbDshPinAnchorNote, wbDshHandleAnchorClick, wbDshConfirmBlankNode,
  wbDshHandleDockActionClick, wbDshHandleClick, wbDshHandleHostMessage, wbDshApplyPulseEvent,
  wbDshConnectEventStream, wbDshSwallowAltFollowup, wbDshBindEvents, wbDshSyncInitialGrillMeNode
];
