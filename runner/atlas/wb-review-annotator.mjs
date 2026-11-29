// 工作台「🎯 点选批注提意见」交互评审模块：任意控件悬停高亮、点选落单与一键导出 [DG-UI-FEEDBACK] 修改单
const WB_REVIEW_ANNOTATOR_SCRIPT = String.raw`
(function initDoneGateReviewAnnotator() {
  if (typeof Document !== 'undefined' && !Document.prototype.closest) Document.prototype.closest = function () { return null; };
  if (typeof Text !== 'undefined' && !Text.prototype.closest) Text.prototype.closest = function (s) { return this.parentElement ? this.parentElement.closest(s) : null; };
  const STYLE_ID = 'dg-review-annotator-styles';
  if (typeof document !== 'undefined' && !document.getElementById(STYLE_ID)) {
    const st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = [
      'body.is-dg-review-mode * { cursor: crosshair !important; }',
      'body.is-dg-review-mode [data-dg-review-hover="1"] { outline: 2px solid #2563eb !important; outline-offset: 2px !important; }',
      '#btn-review-annotate.is-active { background: #2563eb !important; color: #ffffff !important; border-color: #2563eb !important; font-weight: 600; }',
      '.dg-rev-pop { position: fixed; z-index: 340; width: 320px; border-radius: 14px; background: var(--surface); color: var(--text-main); border: 1px solid var(--border-strong); box-shadow: var(--shadow-pop); padding: 12px 14px; display: flex; flex-direction: column; gap: 8px; font-size: 12px; }',
      '.dg-rev-tray { position: fixed; left: 64px; bottom: 16px; z-index: 260; width: 308px; max-height: 300px; border-radius: 14px; background: var(--surface); color: var(--text-main); border: 1px solid var(--border-strong); box-shadow: var(--shadow-md); padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; font-size: 11.5px; }',
      '.dg-rev-cat { padding: 3px 8px; border-radius: 999px; border: 1px solid var(--border-subtle); background: var(--surface-soft); color: var(--text-secondary); font-size: 11px; cursor: pointer !important; }',
      '.dg-rev-cat.is-active { background: #dbeafe; color: #1d4ed8; border-color: #93c5fd; font-weight: 600; }'
    ].join('\n');
    document.head.appendChild(st);
  }
})();

const dgReviewState = {
  active: false,
  category: '交互体验',
  pendingTarget: null,
  items: [],
  exportOpen: false
};

function dgRevEsc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function dgRevEnsureDom() {
  if (typeof document === 'undefined') return;
  if (!document.getElementById('btn-review-annotate')) {
    const themeBtn = document.getElementById('btn-theme');
    if (themeBtn && themeBtn.parentElement) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'btn-review-annotate';
      btn.className = 'ghost-btn';
      btn.setAttribute('data-ui-owner', 'runner/atlas/wb-review-annotator.mjs');
      btn.setAttribute('data-tip', '开启交互批注模式：点选页面任意按钮、卡片或区域直接写修改意见，一键生成结构化修改单发给 AI');
      btn.textContent = '🎯 点选批注';
      themeBtn.parentElement.insertBefore(btn, themeBtn);
    }
  }
  if (!document.getElementById('dg-review-popover')) {
    const pop = document.createElement('div');
    pop.id = 'dg-review-popover';
    pop.className = 'dg-rev-pop hidden selectable-text';
    pop.setAttribute('data-ui-owner', 'runner/atlas/wb-review-annotator.mjs');
    document.body.appendChild(pop);
  }
  if (!document.getElementById('dg-review-tray')) {
    const tray = document.createElement('div');
    tray.id = 'dg-review-tray';
    tray.className = 'dg-rev-tray hidden selectable-text';
    tray.setAttribute('data-ui-owner', 'runner/atlas/wb-review-annotator.mjs');
    document.body.appendChild(tray);
  }
}

function dgRevDescribeElement(rawEl) {
  const el = rawEl.closest('button, [data-card-id], [data-rail-tab], [data-forge-card], header, aside, input, select') || rawEl;
  const targetId = el.id || el.getAttribute('data-card-id') || el.getAttribute('data-rail-tab') || el.getAttribute('data-action') || el.tagName.toLowerCase();
  const rawText = (el.getAttribute('aria-label') || el.textContent || el.getAttribute('placeholder') || targetId).replace(/\s+/g, ' ').trim().slice(0, 48);
  const ownerEl = el.closest('[data-ui-owner]');
  const uiOwner = ownerEl ? ownerEl.getAttribute('data-ui-owner') : 'runner/atlas/wb-dom.mjs';
  return { targetId, label: rawText || targetId, tag: el.tagName.toLowerCase(), uiOwner };
}

window.buildDgReviewMarkdownReport = function buildDgReviewMarkdownReport() {
  if (!dgReviewState.items.length) return '';
  const lines = ['### [DG-UI-FEEDBACK] 界面试用批注修改单（共 ' + dgReviewState.items.length + ' 项）', ''];
  dgReviewState.items.forEach((it, idx) => {
    const bt = String.fromCharCode(96);
    lines.push((idx + 1) + '. **[' + it.category + '] ' + bt + it.targetId + bt + '**（控件：「' + it.label + '」 · 归属源码：' + bt + it.uiOwner + bt + '）');
    lines.push('   - 修改意见：' + it.note);
  });
  return lines.join('\n');
};

function dgRevRenderPopover(x, y) {
  const pop = document.getElementById('dg-review-popover');
  if (!pop) return;
  const t = dgReviewState.pendingTarget;
  if (!t) { pop.classList.add('hidden'); return; }
  const cats = ['视觉排版', '交互体验', '文案命名', '增删功能'].map((c) => (
    '<button type="button" class="dg-rev-cat ' + (dgReviewState.category === c ? 'is-active' : '') + '" data-dg-rev-cat="' + c + '">' + c + '</button>'
  )).join('');
  pop.innerHTML = [
    '<div class="flex items-center justify-between gap-2">',
    '  <span class="font-bold truncate">🎯 批注控件：' + dgRevEsc(t.label) + '</span>',
    '  <span class="font-mono text-[10px] px-1.5 py-0.5 rounded" style="background:var(--surface-soft);color:var(--text-muted);">' + dgRevEsc(t.targetId) + '</span>',
    '</div>',
    '<div class="text-[10.5px] font-mono truncate" style="color:var(--text-muted);">源码定位：' + dgRevEsc(t.uiOwner) + '</div>',
    '<div class="flex flex-wrap gap-1">' + cats + '</div>',
    '<textarea id="dg-review-note-input" rows="3" placeholder="直接写下你想怎么改（如：改成绿色主按钮 / 移到左侧 / 精简文案）..." class="w-full p-2 rounded-lg border text-xs outline-none" style="background:var(--surface-soft);border-color:var(--border-subtle);color:var(--text-main);cursor:text !important;"></textarea>',
    '<div class="flex justify-end gap-1.5">',
    '  <button type="button" id="btn-dg-review-cancel" class="ghost-btn text-[11px]" style="cursor:pointer !important;">取消</button>',
    '  <button type="button" id="btn-dg-review-save" class="ghost-btn is-primary text-[11px]" style="cursor:pointer !important;">记入修改单</button>',
    '</div>'
  ].join('\n');
  const left = Math.max(12, Math.min((window.innerWidth || 1280) - 336, x + 12));
  const top = Math.max(52, Math.min((window.innerHeight || 800) - 240, y + 12));
  pop.style.left = left + 'px';
  pop.style.top = top + 'px';
  pop.classList.remove('hidden');
  const inp = document.getElementById('dg-review-note-input');
  if (inp) setTimeout(() => inp.focus(), 10);
}

function dgRevRenderTray() {
  const tray = document.getElementById('dg-review-tray');
  const btn = document.getElementById('btn-review-annotate');
  if (btn) {
    btn.classList.toggle('is-active', dgReviewState.active);
    btn.textContent = dgReviewState.active ? '🎯 退出批注' : ('🎯 点选批注' + (dgReviewState.items.length ? ' (' + dgReviewState.items.length + ')' : ''));
  }
  if (!tray) return;
  if (!dgReviewState.active && dgReviewState.items.length === 0) {
    tray.classList.add('hidden');
    return;
  }
  tray.classList.remove('hidden');
  const rows = dgReviewState.items.map((it, i) => (
    '<div class="px-2 py-1.5 rounded-lg flex items-start justify-between gap-2" style="background:var(--surface-soft);">'
    + '<div class="min-w-0"><div class="font-semibold truncate">[' + dgRevEsc(it.category) + '] ' + dgRevEsc(it.label) + '</div><div class="text-[11px] break-words" style="color:var(--text-secondary);">' + dgRevEsc(it.note) + '</div></div>'
    + '<button type="button" class="text-xs opacity-60 hover:opacity-100 shrink-0" data-dg-rev-del="' + i + '" style="cursor:pointer !important;">✕</button></div>'
  )).join('');
  const mdPreview = dgReviewState.exportOpen
    ? '<textarea readonly rows="4" class="w-full p-1.5 rounded border font-mono text-[10.5px]" style="background:var(--surface-soft);border-color:var(--border-subtle);cursor:text !important;" onclick="this.select()">' + dgRevEsc(window.buildDgReviewMarkdownReport()) + '</textarea>'
    : '';
  tray.innerHTML = [
    '<div class="flex items-center justify-between gap-2">',
    '  <span class="font-bold">📝 待发修改意见 (' + dgReviewState.items.length + ')</span>',
    '  <span class="text-[10.5px]" style="color:var(--text-muted);">' + (dgReviewState.active ? '单击任意元素添加' : '已暂停点选') + '</span>',
    '</div>',
    '<div class="flex flex-col gap-1 overflow-y-auto" style="max-height:140px;">' + (rows || '<div class="text-[11px] py-1" style="color:var(--text-muted);">把鼠标移到任意按钮或卡片上单击，即可记录你的修改要求。</div>') + '</div>',
    mdPreview,
    (dgReviewState.items.length ? '<button type="button" id="btn-dg-review-copy" class="ghost-btn is-primary w-full justify-center text-xs" style="cursor:pointer !important;">📋 一键复制修改单发给 AI</button>' : '')
  ].join('\n');
}

window.toggleDgReviewMode = function toggleDgReviewMode(forceVal) {
  dgRevEnsureDom();
  dgReviewState.active = typeof forceVal === 'boolean' ? forceVal : !dgReviewState.active;
  if (!dgReviewState.active) {
    dgReviewState.pendingTarget = null;
    document.querySelectorAll('[data-dg-review-hover]').forEach((el) => el.removeAttribute('data-dg-review-hover'));
    dgRevRenderPopover(0, 0);
  }
  document.body.classList.toggle('is-dg-review-mode', dgReviewState.active);
  dgRevRenderTray();
};

(function bindDgReviewEvents() {
  if (typeof document === 'undefined') return;
  const mount = () => { dgRevEnsureDom(); dgRevRenderTray(); };
  window.addEventListener('DOMContentLoaded', mount);
  setTimeout(mount, 0);

  let lastHover = null;
  document.addEventListener('mouseover', (e) => {
    const tEl = e.target && e.target.nodeType === 1 ? e.target : (e.target && e.target.parentElement);
    if (!dgReviewState.active || !tEl) return;
    if (tEl.closest('#dg-review-popover, #dg-review-tray, #btn-review-annotate')) return;
    const hit = tEl.closest('button, [data-card-id], [data-rail-tab], [data-forge-card], input, select') || tEl;
    if (lastHover && lastHover !== hit) lastHover.removeAttribute('data-dg-review-hover');
    if (hit && hit.setAttribute) { hit.setAttribute('data-dg-review-hover', '1'); lastHover = hit; }
  }, true);

  document.addEventListener('click', (e) => {
    const tEl = e.target && e.target.nodeType === 1 ? e.target : (e.target && e.target.parentElement);
    if (!tEl) return;
    if (tEl.closest('#btn-review-annotate')) {
      e.preventDefault(); e.stopPropagation();
      window.toggleDgReviewMode();
      return;
    }
    const inPop = tEl.closest('#dg-review-popover');
    const inTray = tEl.closest('#dg-review-tray');
    if (inPop || inTray) {
      const catBtn = tEl.closest('[data-dg-rev-cat]');
      if (catBtn) {
        const curVal = document.getElementById('dg-review-note-input')?.value || '';
        dgReviewState.category = catBtn.getAttribute('data-dg-rev-cat') || '交互体验';
        const r = inPop.getBoundingClientRect();
        dgRevRenderPopover(r.left - 12, r.top - 12);
        const nextInp = document.getElementById('dg-review-note-input');
        if (nextInp) nextInp.value = curVal;
        return;
      }
      if (tEl.closest('#btn-dg-review-cancel')) {
        dgReviewState.pendingTarget = null;
        dgRevRenderPopover(0, 0);
        return;
      }
      if (tEl.closest('#btn-dg-review-save')) {
        const note = (document.getElementById('dg-review-note-input')?.value || '').trim();
        if (note && dgReviewState.pendingTarget) {
          dgReviewState.items.push({ ...dgReviewState.pendingTarget, category: dgReviewState.category, note });
          dgReviewState.pendingTarget = null;
          dgRevRenderPopover(0, 0);
          dgRevRenderTray();
          if (typeof showToast === 'function') showToast('✓ 已记入修改单');
        }
        return;
      }
      const delBtn = tEl.closest('[data-dg-rev-del]');
      if (delBtn) {
        dgReviewState.items.splice(Number(delBtn.getAttribute('data-dg-rev-del')), 1);
        dgRevRenderTray();
        return;
      }
      if (tEl.closest('#btn-dg-review-copy')) {
        const md = window.buildDgReviewMarkdownReport();
        dgReviewState.exportOpen = true;
        dgRevRenderTray();
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(md).catch(() => undefined);
        }
        if (typeof showToast === 'function') showToast('📋 已复制结构化修改单，可直接粘贴发回聊天');
      }
      return;
    }
    if (!dgReviewState.active) return;
    e.preventDefault();
    e.stopPropagation();
    dgReviewState.pendingTarget = dgRevDescribeElement(tEl);
    dgRevRenderPopover(e.clientX, e.clientY);
  }, true);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && dgReviewState.active) {
      if (dgReviewState.pendingTarget) { dgReviewState.pendingTarget = null; dgRevRenderPopover(0, 0); }
      else window.toggleDgReviewMode(false);
    }
  });
})();
`;

export function buildWbReviewAnnotatorScript() {
  return WB_REVIEW_ANNOTATOR_SCRIPT;
}
