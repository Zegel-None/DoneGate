// CodeTour 式 30 秒故事线走读播放器与变更波及图层前端控制器（同步驱动视口巡航、卡片聚光灯与右侧 L4 透视抽屉）
const WB_STORY_PLAYER_SCRIPT = String.raw`
const dgStoryState = {
  active: false,
  index: 0,
  timer: null,
  impactOverlay: false
};

(function initDoneGateStoryPlayerStyles() {
  const STYLE_ID = 'dg-story-player-styles';
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const st = document.createElement('style');
  st.id = STYLE_ID;
  st.textContent = [
    '#dg-story-player { position: absolute; bottom: 52px; left: 50%; transform: translateX(-50%); width: min(560px, calc(100% - 20px)); z-index: 35; border-radius: 16px; background: var(--surface); color: var(--text-main); border: 1.5px solid var(--primary); box-shadow: var(--shadow-pop); padding: 10px 14px; display: flex; flex-direction: column; gap: 7px; }',
    '#dg-story-player.hidden, #dg-impact-banner.hidden { display: none !important; }',
    '#dg-impact-banner { position: absolute; top: 12px; left: 50%; transform: translateX(-50%); max-width: calc(100% - 24px); z-index: 33; border-radius: 999px; background: var(--surface); color: var(--text-main); border: 1px solid var(--warn); box-shadow: var(--shadow-sm); padding: 5px 12px; font-size: 11px; display: flex; align-items: center; gap: 8px; }',
    '.node-card.dg-story-spotlight { outline: 2.5px solid var(--primary) !important; outline-offset: 3px; z-index: 24 !important; }',
    '.node-card.dg-impact-seed { outline: 2.5px solid #d97706 !important; outline-offset: 2px; }',
    '.node-card.dg-impact-wave { outline: 2px dashed var(--primary) !important; outline-offset: 2px; }',
    '.node-card.dg-impact-dim { opacity: 0.38; transition: opacity 0.16s ease; }',
    '.dg-impact-pill { position: absolute; top: -11px; right: 10px; padding: 1px 7px; border-radius: 999px; font-size: 9.5px; font-weight: 700; pointer-events: none; z-index: 25; }'
  ].join('\n');
  document.head.appendChild(st);
})();

function dgStGetOrderedTourNodes() {
  const nodes = getActiveNodesList().filter((n) => n && !n.isBoundary && !n.isSubRepoRef);
  return [...nodes].sort((a, b) => (a.archOrder || 999) - (b.archOrder || 999) || (a.x || 0) - (b.x || 0));
}

function dgStEnsureDomMounted() {
  if (typeof document === 'undefined') return null;
  const viewBar = document.getElementById('sandbox-view-bar');
  if (viewBar && !document.getElementById('btn-story-tour')) {
    const tourBtn = Object.assign(document.createElement('button'), { type: 'button', id: 'btn-story-tour', className: 'seg-btn', textContent: '▶ 故事走读' });
    tourBtn.setAttribute('data-ui-owner', 'runner/atlas/wb-story-player.mjs');
    tourBtn.setAttribute('data-tip', '30 秒交互式产品故事线走读：沿主干顺序逐站聚光并同步展开右侧 L4 意图与代码切片');
    tourBtn.addEventListener('click', () => window.toggleDgStoryTour());
    viewBar.appendChild(tourBtn);
  }
  if (viewBar && !document.getElementById('btn-impact-overlay')) {
    const impBtn = Object.assign(document.createElement('button'), { type: 'button', id: 'btn-impact-overlay', className: 'seg-btn', textContent: '🌊 变更波及' });
    impBtn.setAttribute('data-ui-owner', 'runner/atlas/wb-story-player.mjs');
    impBtn.setAttribute('data-tip', '在三层产品图上高亮当前改动或所选卡片向下游传导的波及范围');
    impBtn.addEventListener('click', () => window.toggleDgImpactOverlay());
    viewBar.appendChild(impBtn);
  }
  const stage = document.getElementById('canvas-stage');
  if (stage && !document.getElementById('dg-story-player')) {
    const bar = Object.assign(document.createElement('div'), { id: 'dg-story-player', className: 'hidden selectable-text' });
    bar.setAttribute('data-ui-owner', 'runner/atlas/wb-story-player.mjs');
    bar.addEventListener('pointerdown', (e) => e.stopPropagation());
    stage.appendChild(bar);
  }
  if (stage && !document.getElementById('dg-impact-banner')) {
    const imp = Object.assign(document.createElement('div'), { id: 'dg-impact-banner', className: 'hidden selectable-text' });
    imp.setAttribute('data-ui-owner', 'runner/atlas/wb-story-player.mjs');
    imp.addEventListener('pointerdown', (e) => e.stopPropagation());
    stage.appendChild(imp);
  }
  return document.getElementById('dg-story-player');
}

function dgStComputeImpactWaves(nodes) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const seeds = new Set();
  nodes.forEach((n) => {
    const brs = n.xray && Array.isArray(n.xray.impactedBranches) ? n.xray.impactedBranches : [];
    if (brs.length > 0 || (n.reflexionState && n.reflexionState !== 'convergent')) seeds.add(n.id);
  });
  if (seeds.size === 0 && state.selectedNodeIds instanceof Set) {
    state.selectedNodeIds.forEach((id) => { if (byId.has(id)) seeds.add(id); });
  }
  if (seeds.size === 0 && nodes[0]) seeds.add(nodes[0].id);

  const dist = new Map();
  const queue = [...seeds];
  queue.forEach((id) => dist.set(id, 0));
  while (queue.length > 0) {
    const cur = queue.shift();
    const curDist = dist.get(cur) || 0;
    const nd = byId.get(cur);
    for (const nxt of (nd && nd.nextIds ? nd.nextIds : [])) {
      if (byId.has(nxt) && !dist.has(nxt)) {
        dist.set(nxt, curDist + 1);
        queue.push(nxt);
      }
    }
  }
  return { seeds, dist };
}

function dgStApplyCardDecorations(nodes, spotlightId) {
  document.querySelectorAll('#cards-layer .dg-impact-pill').forEach((el) => el.remove());
  document.querySelectorAll('#cards-layer .node-card').forEach((el) => {
    el.classList.remove('dg-story-spotlight', 'dg-impact-seed', 'dg-impact-wave', 'dg-impact-dim');
  });
  if (spotlightId) {
    document.getElementById('card-' + spotlightId)?.classList.add('dg-story-spotlight');
  }
  const impBanner = document.getElementById('dg-impact-banner');
  const impBtn = document.getElementById('btn-impact-overlay');
  if (impBtn) impBtn.classList.toggle('is-active', Boolean(dgStoryState.impactOverlay));
  if (!dgStoryState.impactOverlay || state.page !== 'sandbox' || state.leftTab === 'uiboard') {
    impBanner?.classList.add('hidden');
    return;
  }
  const { seeds, dist } = dgStComputeImpactWaves(nodes);
  let downstreamCount = 0;
  nodes.forEach((n) => {
    const card = document.getElementById('card-' + n.id);
    if (!card) return;
    if (!dist.has(n.id)) { card.classList.add('dg-impact-dim'); return; }
    const hop = dist.get(n.id) || 0;
    const pill = document.createElement('span');
    pill.className = 'dg-impact-pill';
    if (hop === 0) {
      card.classList.add('dg-impact-seed');
      pill.style.cssText = 'background:#fef3c7;color:#b45309;border:1px solid #f59e0b;';
      pill.textContent = '🎯 变更源';
    } else {
      downstreamCount += 1;
      card.classList.add('dg-impact-wave');
      pill.style.cssText = 'background:var(--primary-soft);color:var(--primary);border:1px solid var(--primary);';
      pill.textContent = '🌊 波及 +' + hop + ' 跳';
    }
    card.appendChild(pill);
  });
  if (impBanner) {
    impBanner.classList.remove('hidden');
    impBanner.innerHTML = '<span>🌊 <b>变更波及图层已开启</b>：变更源 ' + seeds.size + ' 处 → 下游受波及节点 ' + downstreamCount + ' 处（点选任意卡片可实时切换推演源）</span>' +
      '<button type="button" class="ghost-btn px-2 py-0.5 text-[10.5px]" onclick="toggleDgImpactOverlay()">关闭图层</button>';
  }
}

function renderDgStoryAndImpactHud() {
  const player = dgStEnsureDomMounted();
  const tourBtn = document.getElementById('btn-story-tour');
  if (!player) return;
  const inSandbox = state.page === 'sandbox' && state.leftTab !== 'uiboard';
  const nodes = inSandbox ? dgStGetOrderedTourNodes() : [];
  if (tourBtn) tourBtn.classList.toggle('is-active', Boolean(dgStoryState.active && inSandbox));
  if (!inSandbox || !dgStoryState.active || !nodes.length) {
    player.classList.add('hidden');
    dgStApplyCardDecorations(nodes, null);
    return;
  }
  const idx = Math.max(0, Math.min(dgStoryState.index, nodes.length - 1));
  dgStoryState.index = idx;
  const cur = nodes[idx];
  const xr = cur.xray || (ATLAS && ATLAS.reflexion && ATLAS.reflexion.xrayByNodeId && ATLAS.reflexion.xrayByNodeId[cur.id]) || {};
  const storyLine = cur.sourceQuote || xr.sourceQuote || cur.tip || '沿产品价值流核验当前节点输入输出与机械进度。';
  const drillBtn = cur.isSubgraph
    ? '<button type="button" id="btn-story-drill" class="ghost-btn text-[11px]" onclick="drillDgStoryCurrentSubgraph()">↳ 深入子流</button>'
    : '';
  player.classList.remove('hidden');
  player.innerHTML =
    '<div class="flex items-center justify-between gap-2 text-xs">' +
      '<div class="flex items-center gap-2 min-w-0">' +
        '<span class="px-2 py-0.5 rounded-full font-mono text-[10.5px] font-bold shrink-0" style="background:var(--primary-soft);color:var(--primary);">走读 ' + (idx + 1) + ' / ' + nodes.length + '</span>' +
        '<span class="font-bold truncate">' + esc(cur.title) + '</span>' +
        '<span class="font-mono text-[10.5px] shrink-0" style="color:var(--ok);">' + esc(cur.customProgressLabel || '') + '</span>' +
      '</div>' +
      '<button type="button" id="btn-story-close" class="ghost-btn px-2 py-0.5 text-[11px]" onclick="stopDgStoryTour()">✕ 退出</button>' +
    '</div>' +
    '<div class="text-[11.5px] leading-relaxed" style="color:var(--text-secondary);">' + esc(storyLine) + '</div>' +
    '<div class="flex items-center justify-between gap-2 pt-0.5">' +
      '<div class="flex items-center gap-1.5">' +
        '<button type="button" id="btn-story-prev" class="ghost-btn text-[11px]" onclick="stepDgStoryTour(-1)">◀ 上一站</button>' +
        '<button type="button" id="btn-story-auto" class="ghost-btn text-[11px]" onclick="toggleDgStoryAutoplay()">' + (dgStoryState.timer ? '⏸ 暂停巡航' : '⏯ 自动巡航') + '</button>' +
        '<button type="button" id="btn-story-next" class="ghost-btn is-primary text-[11px]" onclick="stepDgStoryTour(1)">下一站 ▶</button>' +
      '</div>' +
      drillBtn +
    '</div>';
  dgStApplyCardDecorations(nodes, cur.id);
}

function dgStFocusCurrentStep() {
  const nodes = dgStGetOrderedTourNodes();
  const cur = nodes[dgStoryState.index];
  if (!cur) return;
  state.selectedNodeIds = new Set([cur.id]);
  if (typeof window.openDgXrayDrawer === 'function') window.openDgXrayDrawer(cur.id);
  else renderAll();
  if (typeof flyCanvasToNode === 'function') flyCanvasToNode(cur.id);
  renderDgStoryAndImpactHud();
}

window.startDgStoryTour = function startDgStoryTour(startIndex) {
  if (state.page !== 'sandbox') { state.page = 'sandbox'; state.leftTab = 'assets'; }
  dgStoryState.active = true;
  dgStoryState.index = typeof startIndex === 'number' ? startIndex : 0;
  dgStFocusCurrentStep();
};

window.stopDgStoryTour = function stopDgStoryTour() {
  if (dgStoryState.timer) { clearInterval(dgStoryState.timer); dgStoryState.timer = null; }
  dgStoryState.active = false;
  renderDgStoryAndImpactHud();
};

window.toggleDgStoryTour = function toggleDgStoryTour() {
  if (dgStoryState.active) window.stopDgStoryTour();
  else window.startDgStoryTour(0);
};

window.stepDgStoryTour = function stepDgStoryTour(delta) {
  const nodes = dgStGetOrderedTourNodes();
  if (!nodes.length) return;
  dgStoryState.index = (dgStoryState.index + delta + nodes.length) % nodes.length;
  dgStFocusCurrentStep();
};

window.drillDgStoryCurrentSubgraph = function drillDgStoryCurrentSubgraph() {
  const cur = dgStGetOrderedTourNodes()[dgStoryState.index];
  if (!cur || !cur.isSubgraph) return;
  enterSubgraphNode(cur.id);
  dgStoryState.index = 0;
  dgStFocusCurrentStep();
};

window.toggleDgStoryAutoplay = function toggleDgStoryAutoplay() {
  if (dgStoryState.timer) {
    clearInterval(dgStoryState.timer);
    dgStoryState.timer = null;
  } else {
    dgStoryState.timer = setInterval(() => window.stepDgStoryTour(1), 4500);
  }
  renderDgStoryAndImpactHud();
};

window.toggleDgImpactOverlay = function toggleDgImpactOverlay() {
  dgStoryState.impactOverlay = !dgStoryState.impactOverlay;
  renderDgStoryAndImpactHud();
};

(function hookDgStoryIntoRenderLoop() {
  const tryHook = () => {
    if (typeof renderAll !== 'function' || renderAll._dgStoryWrapped) return;
    const orig = renderAll;
    renderAll = Object.assign(function dgStoryPatchedRenderAll() { orig(); renderDgStoryAndImpactHud(); }, { _dgStoryWrapped: true });
    renderDgStoryAndImpactHud();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('DOMContentLoaded', tryHook);
    setTimeout(tryHook, 0);
  }
})();
`;

export function buildWbStoryPlayerScript() {
  return WB_STORY_PLAYER_SCRIPT;
}
