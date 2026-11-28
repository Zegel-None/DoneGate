// L4 五合一防失忆透视抽屉（Why 意图与 Supersede 告警 / Contract 真实载荷 / 五阶进度与工作流装备 / 四级自愈代码帧 / 靶向派工）
const WB_XRAY_DRAWER_SCRIPT = String.raw`
const dgXrayState = { open: false, pinnedClosedForId: null, nodeId: null };

(function initDoneGateXrayDrawerStyles() {
  const STYLE_ID = 'dg-xray-drawer-styles';
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const st = document.createElement('style');
  st.id = STYLE_ID;
  st.textContent = [
    '#dg-xray-drawer { position: absolute; top: 12px; right: 12px; width: min(372px, calc(100% - 24px)); max-height: calc(100% - 64px); z-index: 34; display: flex; flex-direction: column; border-radius: 16px; background: var(--surface); color: var(--text-main); border: 1px solid var(--border-strong); box-shadow: var(--shadow-pop); overflow: hidden; }',
    '#dg-xray-drawer.hidden { display: none !important; }',
    '.dg-xr-sec { padding: 10px 12px; border-top: 1px solid var(--border-subtle); display: flex; flex-direction: column; gap: 6px; font-size: 11.5px; }',
    '.dg-xr-h { font-size: 10.5px; font-weight: 700; letter-spacing: 0.02em; color: var(--text-muted); display: flex; align-items: center; justify-content: space-between; gap: 6px; }',
    '.dg-xr-sup-warn { padding: 7px 9px; border-radius: 10px; border: 1px solid var(--warn); background: var(--warn-bg); color: var(--warn); font-size: 11px; font-weight: 600; line-height: 1.45; }',
    '.dg-xr-code { margin: 0; padding: 7px 9px; border-radius: 10px; background: var(--surface-soft); border: 1px solid var(--border-subtle); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10.5px; line-height: 1.45; overflow-x: auto; color: var(--text-main); }',
    '.dg-xr-line-hit { background: var(--primary-soft); font-weight: 600; display: block; margin: 0 -6px; padding: 0 6px; border-radius: 4px; }',
    '.dg-xr-rung-bar { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 4px; }',
    '.dg-xr-rung-step { padding: 3px 4px; border-radius: 6px; text-align: center; font-size: 9.5px; font-family: ui-monospace, monospace; border: 1px solid var(--border-subtle); background: var(--surface-soft); color: var(--text-muted); }',
    '.dg-xr-rung-step.is-reached { background: var(--ok-bg); border-color: #16a34a; color: var(--ok); font-weight: 700; }',
    '@media (max-width: 640px) { header { overflow-x: auto; } #dg-xray-drawer { top: 8px; right: 8px; width: calc(100% - 16px); max-height: calc(100% - 56px); } }'
  ].join('\n');
  document.head.appendChild(st);
})();

function dgXrFindProductNodeById(targetId) {
  if (!targetId) return null;
  const active = getActiveNodesList().find((n) => n.id === targetId);
  if (active) return active;
  const walk = (list) => {
    for (const n of (list || [])) {
      if (n.id === targetId) return n;
      const sub = n.subgraph && Array.isArray(n.subgraph.nodes) ? walk(n.subgraph.nodes) : null;
      if (sub) return sub;
    }
    return null;
  };
  return walk(REPO_SANDBOXES[state.viewingRepoId] && REPO_SANDBOXES[state.viewingRepoId].nodes);
}

function dgXrEnsureMountedDom() {
  if (typeof document === 'undefined') return null;
  const viewBar = document.getElementById('sandbox-view-bar');
  if (viewBar && !document.getElementById('btn-toggle-xray-drawer')) {
    const btn = Object.assign(document.createElement('button'), { type: 'button', id: 'btn-toggle-xray-drawer', className: 'seg-btn', textContent: '🔍 L4 透视' });
    btn.setAttribute('data-ui-owner', 'runner/atlas/wb-xray-drawer.mjs');
    btn.setAttribute('data-tip', '打开或收起右侧 L4 五合一防失忆透视抽屉');
    btn.addEventListener('click', () => window.toggleDgXrayDrawer());
    viewBar.appendChild(btn);
  }
  const stage = document.getElementById('canvas-stage');
  let drawer = document.getElementById('dg-xray-drawer');
  if (stage && !drawer) {
    drawer = Object.assign(document.createElement('aside'), { id: 'dg-xray-drawer', className: 'hidden selectable-text' });
    drawer.setAttribute('data-ui-owner', 'runner/atlas/wb-xray-drawer.mjs');
    drawer.addEventListener('pointerdown', (e) => e.stopPropagation());
    drawer.addEventListener('wheel', (e) => e.stopPropagation());
    stage.appendChild(drawer);
  }
  return drawer;
}

function dgXrFormatHealBadge(status) {
  const map = {
    exact: ['var(--ok-bg)', 'var(--ok)', '✓ 精确锚点'],
    healed_symbol: ['var(--primary-soft)', 'var(--primary)', '⟳ 符号自愈'],
    healed_context: ['var(--warn-bg)', 'var(--warn)', '⟳ 上下文自愈']
  };
  const pair = map[status] || ['var(--err-bg)', 'var(--err)', '⚠ 锚点断链'];
  return '<span class="px-1.5 py-0.2 rounded text-[10px]" style="background:' + pair[0] + ';color:' + pair[1] + ';">' + pair[2] + '</span>';
}

function dgXrRenderWhySection(node, xr) {
  const quote = xr.sourceQuote || node.sourceQuote || (xr.contracts[0] && xr.contracts[0].why) || node.tip || '';
  const decs = Array.isArray(xr.decisions) ? xr.decisions : [];
  const supBanner = decs.filter((d) => d && d.supersededBy).map((d) => '<div class="dg-xr-sup-warn">⚠ 防失忆告警：历史决策 <code>' + esc(d.id) + '</code> 已被新决策 <code>' + esc(d.supersededBy) + '</code> 取代，严禁沿用旧假设！</div>').join('');
  let decHtml = '<div class="text-[11px]" style="color:var(--text-muted);">当前节点遵循主契约意图，暂无独立分叉 ADR。</div>';
  if (decs.length) {
    decHtml = decs.map((d) => {
      const col = d.supersededBy ? 'var(--warn)' : 'var(--text-secondary)';
      const tag = d.supersededBy ? (' [已被 ' + esc(d.supersededBy) + ' 取代]') : '';
      return '<div class="text-[11px] truncate" style="color:' + col + ';">📜 ' + esc(d.title) + tag + '</div>';
    }).join('');
  }
  const quoteBox = quote ? ('<blockquote class="m-0 px-2.5 py-1.5 rounded-lg text-[11px]" style="background:var(--primary-soft);border-left:3px solid var(--primary);color:var(--text-main);">' + esc(quote) + '</blockquote>') : '';
  return '<section class="dg-xr-sec"><div class="dg-xr-h"><span>1 · WHY 业务意图与决策链</span><span>L' + esc(node.semanticLevel || 1) + '</span></div>' + supBanner + quoteBox + decHtml + '</section>';
}

function dgXrRenderContractSection(node, xr) {
  const cids = node.contractIds || (xr.contracts || []).map((c) => c.id);
  const pills = cids.length ? cids.map((cid) => '<span class="px-2 py-0.5 rounded-full font-mono text-[10.5px]" style="background:var(--surface-soft);color:var(--primary);">' + esc(cid) + '</span>').join('') : '<span class="text-[11px]" style="color:var(--text-muted);">未绑定契约</span>';
  const io = node.ioExample || xr.ioExample;
  let ioHtml = '<div class="text-[11px]" style="color:var(--text-muted);">下钻至 L2/L3 特性子流可查看端到端输入输出样本载荷。</div>';
  if (io) {
    const inVal = io.input !== undefined ? io.input : io.in;
    const outVal = io.output !== undefined ? io.output : io.out;
    ioHtml = '<pre class="dg-xr-code">IN : ' + esc(JSON.stringify(inVal)) + '\nOUT: ' + esc(JSON.stringify(outVal)) + '</pre>';
  }
  return '<section class="dg-xr-sec"><div class="dg-xr-h"><span>2 · CONTRACT 契约边界与真实载荷</span></div><div class="flex flex-wrap gap-1.5">' + pills + '</div>' + ioHtml + '</section>';
}

function dgXrRenderProgressAndCodeHtml(node, xr) {
  const pct = typeof node.mechanicalPct === 'number' ? node.mechanicalPct : 0;
  const rungsHtml = [[15, '15% 声明'], [30, '30% 接线'], [70, '70% 验真'], [85, '85% 加固'], [100, '100% 封签']]
    .map((r) => '<div class="dg-xr-rung-step ' + (pct >= r[0] ? 'is-reached' : '') + '">' + r[1] + '</div>').join('');
  const wfLabel = node.workflowSlot || '按节点自动匹配工作流';
  const frames = Array.isArray(xr.codeFrames) ? xr.codeFrames : [];
  let codeBody = '<div class="text-[11px]" style="color:var(--text-secondary);">管辖路径：' + ((node.scopePaths || []).slice(0, 3).map((p) => '<code>' + esc(p) + '</code>').join(' · ') || '待声明锚点') + '</div>';
  if (frames.length) {
    codeBody = frames.map((fr) => {
      const loc = fr.file + (fr.line ? (':L' + fr.line) : '') + (fr.symbol ? (' · ' + fr.symbol) : '');
      const lines = (fr.snippet || []).map((ln) => {
        const row = String(ln.no).padStart(3, ' ') + ' | ' + esc(ln.text);
        return ln.isTarget ? ('<span class="dg-xr-line-hit">' + row + '</span>') : row;
      }).join('\n');
      const snippetEl = lines ? ('<pre class="dg-xr-code">' + lines + '</pre>') : '<div class="text-[11px]" style="color:var(--err);">目标文件或符号缺失，请触发主控修复锚点。</div>';
      return '<div class="flex flex-col gap-1"><div class="flex items-center justify-between gap-2"><code class="text-[10.5px] truncate">' + esc(loc) + '</code>' + dgXrFormatHealBadge(fr.status) + '</div>' + snippetEl + '</div>';
    }).join('');
  }
  return '<section class="dg-xr-sec"><div class="dg-xr-h"><span>3 · PROGRESS 五阶机械进度与开源工作流装备</span><span class="font-mono" style="color:var(--ok);">' + esc(node.customProgressLabel || (pct + '%')) + '</span></div><div class="dg-xr-rung-bar">' + rungsHtml + '</div><div class="flex items-center justify-between gap-2 pt-1"><span class="text-[11px] truncate" style="color:var(--text-secondary);">反射态：<code>' + esc(node.reflexionState || 'convergent') + '</code></span><button type="button" class="ghost-btn text-[11px]" data-ui-owner="runner/atlas/wb-jit-workflow.mjs" data-jit-open="' + esc(node.id) + '">⚡ 开源工作流装备 (' + esc(wfLabel) + ')</button></div></section>' +
    '<section class="dg-xr-sec"><div class="dg-xr-h"><span>4 · CODE 四级自愈核心代码帧</span></div>' + codeBody + '</section>';
}

function renderDgXrayDrawer() {
  const drawer = dgXrEnsureMountedDom();
  const toggleBtn = document.getElementById('btn-toggle-xray-drawer');
  if (!drawer) return;
  if (state.page !== 'sandbox' || state.leftTab === 'uiboard') { drawer.classList.add('hidden'); return; }
  const selIds = state.selectedNodeIds instanceof Set ? [...state.selectedNodeIds] : [];
  const node = dgXrFindProductNodeById(selIds.length === 1 ? selIds[0] : dgXrayState.nodeId);
  if (selIds.length === 1 && node && node.semanticLevel && dgXrayState.pinnedClosedForId !== node.id) {
    dgXrayState.open = true;
    dgXrayState.nodeId = node.id;
  }
  if (toggleBtn) toggleBtn.classList.toggle('is-active', Boolean(dgXrayState.open && node));
  if (!dgXrayState.open || !node) { drawer.classList.add('hidden'); return; }
  const xr = node.xray || (ATLAS && ATLAS.reflexion && ATLAS.reflexion.xrayByNodeId && ATLAS.reflexion.xrayByNodeId[node.id]) || { contracts: [], decisions: [], codeFrames: [] };
  drawer.classList.remove('hidden');
  drawer.innerHTML =
    '<div class="px-3.5 py-2.5 flex items-center justify-between gap-2" style="background:var(--surface-soft);"><div class="min-w-0"><div class="text-[10.5px] font-mono" style="color:var(--primary);">L' + esc(node.semanticLevel || 1) + ' 防失忆透视抽屉 · ' + esc(node.id) + '</div><div class="text-[13px] font-bold truncate">' + esc(node.title) + '</div></div><button type="button" id="btn-close-xray-drawer" class="ghost-btn px-2 py-0.5 text-xs" onclick="closeDgXrayDrawer()">✕</button></div>' +
    '<div class="overflow-y-auto flex-1">' + dgXrRenderWhySection(node, xr) + dgXrRenderContractSection(node, xr) + dgXrRenderProgressAndCodeHtml(node, xr) + '<section class="dg-xr-sec"><div class="dg-xr-h"><span>5 · ACTION 零盲搜靶向派工</span></div><button type="button" id="btn-xray-quote-lead" class="ghost-btn is-primary w-full justify-center text-xs py-1.5" onclick="quoteDgXrayNodeToLead(\'' + esc(node.id) + '\')">❝ 送入主控修改此产品节点</button></section></div>';
}

window.openDgXrayDrawer = function openDgXrayDrawer(nodeId) {
  const first = getActiveNodesList()[0];
  const tid = nodeId || ([...(state.selectedNodeIds || [])][0]) || (first && first.id);
  if (!tid) return;
  Object.assign(dgXrayState, { pinnedClosedForId: null, open: true, nodeId: tid });
  state.selectedNodeIds = new Set([tid]);
  renderAll();
  renderDgXrayDrawer();
};

window.closeDgXrayDrawer = function closeDgXrayDrawer() {
  Object.assign(dgXrayState, { open: false, pinnedClosedForId: dgXrayState.nodeId });
  renderDgXrayDrawer();
};

window.toggleDgXrayDrawer = function toggleDgXrayDrawer() {
  if (dgXrayState.open) window.closeDgXrayDrawer();
  else window.openDgXrayDrawer(dgXrayState.nodeId);
};

window.quoteDgXrayNodeToLead = function quoteDgXrayNodeToLead(nodeId) {
  const nd = dgXrFindProductNodeById(nodeId);
  if (!nd || typeof buildDshQuoteTarget !== 'function') return;
  const meta = typeof resolveNodeScopeMeta === 'function' ? resolveNodeScopeMeta(nd) : { contracts: nd.contractIds || [], scopes: nd.scopePaths || [], firstFile: nd.sublinePath || 'runner/donegate.mjs' };
  const qt = buildDshQuoteTarget({
    kind: 'card', id: nd.id, title: nd.title, contracts: meta.contracts, scopes: meta.scopes,
    firstFile: meta.firstFile, uiOwner: 'runner/atlas/wb-xray-drawer.mjs',
    desc: 'L' + (nd.semanticLevel || 1) + ' 产品流节点 · ' + (nd.customProgressLabel || '')
  });
  if (typeof uiShEmitPromptQuoteToLead === 'function') {
    uiShEmitPromptQuoteToLead(qt, '请围绕产品节点「' + nd.title + '」(' + nd.id + ') 推进实现并保持契约与测试同步：', '❝ 已将产品节点上下文与源码锚点送入主控输入框');
  } else if (typeof emitDshQuote === 'function') {
    emitDshQuote(qt);
  }
};

(function hookDgXrayIntoRenderLoop() {
  const tryHook = () => {
    if (typeof renderAll !== 'function' || renderAll._dgXrayWrapped) return;
    const orig = renderAll;
    renderAll = Object.assign(function dgXrayPatchedRenderAll() { orig(); renderDgXrayDrawer(); }, { _dgXrayWrapped: true });
    renderDgXrayDrawer();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('DOMContentLoaded', tryHook);
    setTimeout(tryHook, 0);
  }
})();
`;

export function buildWbXrayDrawerScript() {
  return WB_XRAY_DRAWER_SCRIPT;
}
