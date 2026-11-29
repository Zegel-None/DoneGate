// 工作台「开源适配工坊 (Forge)」可视化面板：本地自包含插件总览、六形态脚手架生成、端口断言审阅与真机验真
const WB_FORGE_PANEL_SCRIPT = String.raw`
(function initDoneGateForgeStyles() {
  const STYLE_ID = 'dg-forge-panel-styles';
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const st = document.createElement('style');
  st.id = STYLE_ID;
  st.textContent = [
    '.dg-forge-wrap { max-width: 1120px; width: 100%; margin: 0 auto; padding: 20px 24px 104px; display: flex; flex-direction: column; gap: 18px; }',
    '.dg-forge-hero { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; padding: 16px 20px; border-radius: 16px; background: var(--surface); border: 1px solid var(--border-subtle); box-shadow: var(--shadow-sm); }',
    '.dg-forge-kpi-row { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }',
    '.dg-forge-kpi { padding: 12px 14px; border-radius: 12px; background: var(--surface); border: 1px solid var(--border-subtle); display: flex; flex-direction: column; gap: 3px; }',
    '.dg-forge-card { padding: 14px 16px; border-radius: 14px; background: var(--surface); border: 1px solid var(--border-subtle); box-shadow: var(--shadow-sm); display: flex; flex-direction: column; gap: 10px; }',
    '.dg-forge-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(310px, 1fr)); gap: 12px; }',
    '.dg-forge-arch-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }',
    '.dg-forge-arch-btn { text-align: left; padding: 8px 10px; border-radius: 10px; border: 1px solid var(--border-subtle); background: var(--surface-soft); color: var(--text-main); cursor: pointer; transition: all 0.14s ease; }',
    '.dg-forge-arch-btn.is-active { border-color: var(--primary); background: var(--primary-soft); box-shadow: 0 0 0 1px var(--primary); }',
    '.dg-forge-pill { display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px; border-radius: 999px; font-size: 10.5px; font-weight: 600; background: var(--surface-soft); color: var(--text-secondary); border: 1px solid var(--border-subtle); }',
    '.dg-forge-pill.is-local { background: var(--ok-bg); color: var(--ok); border-color: transparent; }',
    '.dg-forge-pill.is-port { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10px; }',
    '.dg-forge-verify-log { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10.5px; padding: 8px 10px; border-radius: 8px; background: var(--surface-soft); border: 1px solid var(--border-subtle); white-space: pre-wrap; word-break: break-word; max-height: 120px; overflow-y: auto; }'
  ].join('\n');
  document.head.appendChild(st);
})();

const DG_FORGE_ARCHETYPES = [
  { id: 'scanner', label: '静态扫描 · scanner', desc: '如 Biome / Semgrep / Gitleaks，吐结构化问题列表' },
  { id: 'generator', label: '代码/产物生成 · generator', desc: '如脚手架 / 编译器 / 打包器，校验落盘文件字节' },
  { id: 'ui-extract', label: '带 UI 核抽取 · ui-extract', desc: '开源项目去壳取核，经 Playwright 或 DOM 断言验真' },
  { id: 'runtime-service', label: '常驻服务 · runtime-service', desc: '带本地 HTTP/MCP/LSP 端口的开源守护服务' },
  { id: 'knowledge-skill', label: '纯规则/知识 · knowledge-skill', desc: '无二进制入口，按规则清单直接读取与校验源码' },
  { id: 'aggregator', label: '下游汇总器 · aggregator', desc: '承接上游端口产物，做跨工具交叉聚合与总判定' }
];

const dgForgeState = {
  filter: 'all',
  archetype: 'scanner',
  toolId: '',
  title: '',
  repoSlug: '',
  plugins: [],
  loaded: false,
  busy: false,
  statusMsg: '',
  verifyResults: {}
};

function dgForgeEsc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function dgForgeCollectStaticFallbackPlugins() {
  const out = [];
  if (typeof BLOCK_TEMPLATES !== 'object' || !BLOCK_TEMPLATES) return out;
  Object.values(BLOCK_TEMPLATES).forEach((t) => {
    if (!t || t.isBlank) return;
    const isLocal = Boolean(t.localPlugin || t.pluginDir);
    out.push({
      id: String(t.tplId || t.id || '').trim(),
      scope: isLocal ? 'local' : 'builtin',
      title: String(t.title || t.tplId || '').trim(),
      summary: String(t.tip || '').trim(),
      archetype: String(t.archetype || 'cli-json'),
      repoSlug: String(t.repoSlug || '').trim(),
      inputs: Array.isArray(t.inPorts) ? t.inPorts.map((p) => ({ name: p, label: p })) : [],
      outputs: Array.isArray(t.outPorts) ? t.outPorts.map((p) => ({ name: p, label: p })) : [],
      observables: Array.isArray(t.observables) ? t.observables : [],
      pluginDir: isLocal ? String(t.pluginDir || ('workflows/bricks/' + t.tplId)) : ('bricks/' + (t.tplId || '')),
      hasVerifyScript: isLocal
    });
  });
  return out;
}

async function dgForgeRefreshPlugins() {
  if (typeof fetchDoneGateApi === 'function') {
    try {
      const r = await fetchDoneGateApi('/donegate/api/forge/plugins');
      if (r && r.ok) {
        const data = await r.json();
        if (data && Array.isArray(data.plugins)) {
          dgForgeState.plugins = data.plugins;
          dgForgeState.loaded = true;
          renderForgeStage();
          if (state.leftTab === 'forge') renderLeftDrawer();
          return;
        }
      }
    } catch (err) {
      void err;
    }
  }
  dgForgeState.plugins = dgForgeCollectStaticFallbackPlugins();
  dgForgeState.loaded = true;
  renderForgeStage();
  if (state.leftTab === 'forge') renderLeftDrawer();
}

function dgForgeRenderPluginCard(p) {
  const vr = dgForgeState.verifyResults[p.id];
  const inPills = (p.inputs || []).slice(0, 3).map((x) => '<span class="dg-forge-pill is-port">IN: ' + dgForgeEsc(x.label || x.name) + '</span>').join('');
  const outPills = (p.outputs || []).slice(0, 3).map((x) => '<span class="dg-forge-pill is-port">OUT: ' + dgForgeEsc(x.label || x.name) + '</span>').join('');
  const assertPills = (p.observables || []).filter((o) => o && o.assert).slice(0, 3).map((o) => {
    const rule = typeof o.assert === 'string' ? o.assert : JSON.stringify(o.assert);
    return '<span class="dg-forge-pill" style="color:var(--primary);">✓ ' + dgForgeEsc(o.name) + ' ' + dgForgeEsc(rule) + '</span>';
  }).join('');
  const vrHtml = vr ? (
    '<div class="dg-forge-verify-log" style="border-color:' + (vr.ok ? 'var(--ok)' : 'var(--err)') + ';color:' + (vr.ok ? 'var(--ok)' : 'var(--err)') + ';">'
    + dgForgeEsc((vr.ok ? 'PASS' : 'FAIL') + ' (exit ' + vr.exitCode + ', ' + vr.durationMs + 'ms)\n' + (vr.stdout || vr.stderr || ''))
    + '</div>'
  ) : '';
  return [
    '<article class="dg-forge-card" data-forge-card="' + dgForgeEsc(p.id) + '">',
    '  <div class="flex items-start justify-between gap-2">',
    '    <div class="min-w-0">',
    '      <div class="flex items-center gap-1.5 flex-wrap">',
    '        <span class="dg-forge-pill ' + (p.scope === 'local' ? 'is-local' : '') + '">' + (p.scope === 'local' ? '项目本地插件' : '内置标准砖') + '</span>',
    '        <span class="dg-forge-pill">' + dgForgeEsc(p.archetype || 'cli-json') + '</span>',
    '      </div>',
    '      <div class="text-sm font-bold mt-1.5 truncate">' + dgForgeEsc(p.title || p.id) + '</div>',
    '      <div class="text-[11px] font-mono truncate" style="color:var(--text-muted);">' + dgForgeEsc(p.repoSlug || p.pluginDir || p.id) + '</div>',
    '    </div>',
    '  </div>',
    (p.summary ? ('  <p class="text-xs leading-snug" style="color:var(--text-secondary);">' + dgForgeEsc(p.summary) + '</p>') : ''),
    '  <div class="flex flex-wrap gap-1">' + (inPills || '<span class="dg-forge-pill is-port">IN: repo</span>') + (outPills || '<span class="dg-forge-pill is-port">OUT: observation</span>') + '</div>',
    (assertPills ? ('  <div class="flex flex-wrap gap-1">' + assertPills + '</div>') : ''),
    vrHtml,
    '  <div class="flex items-center gap-2 pt-1 border-t" style="border-color:var(--border-subtle);">',
    (p.hasVerifyScript ? ('    <button type="button" class="ghost-btn text-[11px]" data-forge-act="verify-plugin" data-forge-id="' + dgForgeEsc(p.id) + '">▶ 真机验真</button>') : ''),
    '    <button type="button" class="ghost-btn is-primary text-[11px]" data-forge-act="summon-plugin" data-forge-id="' + dgForgeEsc(p.id) + '">+ 加入当前工作流</button>',
    '  </div>',
    '</article>'
  ].join('\n');
}

function renderForgeStage() {
  const stage = document.getElementById('forge-stage');
  if (!stage) return;
  const list = dgForgeState.plugins.filter((p) => {
    if (dgForgeState.filter === 'local') return p.scope === 'local';
    if (dgForgeState.filter === 'builtin') return p.scope === 'builtin';
    return true;
  });
  const localCnt = dgForgeState.plugins.filter((p) => p.scope === 'local').length;
  const builtinCnt = dgForgeState.plugins.filter((p) => p.scope === 'builtin').length;
  const archHtml = DG_FORGE_ARCHETYPES.map((a) => (
    '<button type="button" class="dg-forge-arch-btn ' + (dgForgeState.archetype === a.id ? 'is-active' : '') + '" data-forge-arch="' + dgForgeEsc(a.id) + '">'
    + '<div class="text-xs font-semibold">' + dgForgeEsc(a.label) + '</div>'
    + '<div class="text-[10.5px] mt-0.5" style="color:var(--text-muted);">' + dgForgeEsc(a.desc) + '</div>'
    + '</button>'
  )).join('');

  stage.innerHTML = [
    '<div class="dg-forge-wrap selectable-text">',
    '  <section class="dg-forge-hero">',
    '    <div>',
    '      <div class="flex items-center gap-2">',
    '        <h2 class="text-sm font-bold">开源适配工坊 · OSS Plugin Forge</h2>',
    '        <span class="dg-forge-pill is-local">Port Spec v1.2 · 免改内核</span>',
    '      </div>',
    '      <p class="text-xs mt-1 leading-relaxed" style="color:var(--text-secondary);">把任意 GitHub 开源项目封装为项目本地自包含插件（<code>workflows/bricks/&lt;tool&gt;/</code>），自动携带输入输出端口总线与声明式红绿断言，即插即用挂入工作流画布。</p>',
    '    </div>',
    '    <div class="flex items-center gap-2 shrink-0">',
    '      <button type="button" class="ghost-btn text-xs" data-forge-act="refresh">↻ 重扫插件目录</button>',
    '      <button type="button" class="ghost-btn text-xs" data-forge-act="back-workflow">返回工作流画布</button>',
    '    </div>',
    '  </section>',
    '  <section class="dg-forge-kpi-row">',
    '    <div class="dg-forge-kpi"><span class="text-[11px]" style="color:var(--text-muted);">项目本地自包含插件</span><span class="text-sm font-bold">' + localCnt + ' 个</span></div>',
    '    <div class="dg-forge-kpi"><span class="text-[11px]" style="color:var(--text-muted);">已登记内置标准砖</span><span class="text-sm font-bold">' + builtinCnt + ' 个</span></div>',
    '    <div class="dg-forge-kpi"><span class="text-[11px]" style="color:var(--text-muted);">支持开源适配形态</span><span class="text-sm font-bold">6 大形态 · 端口数据流全通</span></div>',
    '  </section>',
    '  <section class="dg-forge-card">',
    '    <div class="flex items-center justify-between gap-2">',
    '      <span class="text-xs font-bold">1. 一键生成本地开源工具插件脚手架</span>',
    '      <span class="text-[11px] font-mono" style="color:var(--text-muted);">输出目录：workflows/bricks/&lt;tool&gt;/</span>',
    '    </div>',
    '    <div class="grid grid-cols-2 gap-2.5" style="grid-template-columns: repeat(3, minmax(0, 1fr));">',
    '      <label class="flex flex-col gap-1 text-xs"><span style="color:var(--text-secondary);">工具 ID（小写短横线）</span><input id="dg-forge-tool-id" type="text" value="' + dgForgeEsc(dgForgeState.toolId) + '" placeholder="如 semgrep-lite" class="px-2.5 py-1.5 rounded-lg border text-xs font-mono outline-none" style="background:var(--surface-soft);border-color:var(--border-subtle);color:var(--text-main);"></label>',
    '      <label class="flex flex-col gap-1 text-xs"><span style="color:var(--text-secondary);">中文功能名称（选填）</span><input id="dg-forge-title" type="text" value="' + dgForgeEsc(dgForgeState.title) + '" placeholder="如 安全规则静态扫描" class="px-2.5 py-1.5 rounded-lg border text-xs outline-none" style="background:var(--surface-soft);border-color:var(--border-subtle);color:var(--text-main);"></label>',
    '      <label class="flex flex-col gap-1 text-xs"><span style="color:var(--text-secondary);">GitHub 仓库（选填）</span><input id="dg-forge-repo" type="text" value="' + dgForgeEsc(dgForgeState.repoSlug) + '" placeholder="如 semgrep/semgrep" class="px-2.5 py-1.5 rounded-lg border text-xs font-mono outline-none" style="background:var(--surface-soft);border-color:var(--border-subtle);color:var(--text-main);"></label>',
    '    </div>',
    '    <div class="dg-forge-arch-grid">' + archHtml + '</div>',
    '    <div class="flex items-center justify-between gap-2 pt-1">',
    '      <span class="text-[11px]" style="color:var(--text-muted);">' + dgForgeEsc(dgForgeState.statusMsg || '生成后自动产出 capabilities.json、adapter.mjs 与 verify-plugin.mjs 三件套。') + '</span>',
    '      <button type="button" id="btn-forge-scaffold" class="ghost-btn is-primary text-xs" data-forge-act="scaffold"' + (dgForgeState.busy ? ' disabled' : '') + '>⚡ 生成本地插件脚手架</button>',
    '    </div>',
    '  </section>',
    '  <section class="flex flex-col gap-2.5">',
    '    <div class="flex items-center justify-between gap-2">',
    '      <span class="text-xs font-bold">2. 已接入插件与端口契约（' + list.length + '）</span>',
    '      <div class="seg-bar">',
    '        <button type="button" class="seg-btn ' + (dgForgeState.filter === 'all' ? 'is-active' : '') + '" data-forge-filter="all">全部 (' + dgForgeState.plugins.length + ')</button>',
    '        <button type="button" class="seg-btn ' + (dgForgeState.filter === 'local' ? 'is-active' : '') + '" data-forge-filter="local">项目本地 (' + localCnt + ')</button>',
    '        <button type="button" class="seg-btn ' + (dgForgeState.filter === 'builtin' ? 'is-active' : '') + '" data-forge-filter="builtin">内置标准砖 (' + builtinCnt + ')</button>',
    '      </div>',
    '    </div>',
    '    <div class="dg-forge-grid">' + (list.slice(0, 24).map(dgForgeRenderPluginCard).join('') || '<div class="dg-forge-card text-xs" style="color:var(--text-muted);">当前筛选下暂无插件，可直接在上方生成第一个项目本地插件。</div>') + '</div>',
    '  </section>',
    '</div>'
  ].join('\n');
}

function renderForgeStageVisibility() {
  const stage = document.getElementById('forge-stage');
  if (!stage) return;
  const active = Boolean(state.leftOpen && state.leftTab === 'forge');
  stage.classList.toggle('hidden', !active);
  stage.classList.toggle('flex', active);
  if (active) {
    if (typeof closeDgXrayDrawer === 'function') closeDgXrayDrawer();
    if (!dgForgeState.loaded) dgForgeRefreshPlugins();
    else renderForgeStage();
  }
}

function renderForgeDrawer(headEl, bodyEl, footEl) {
  if (headEl) headEl.innerHTML = '<span class="text-xs font-semibold" style="color:var(--text-secondary);">开源适配工坊</span><span class="text-[10.5px] font-mono" style="color:var(--ok);">v1.2</span>';
  const localItems = dgForgeState.plugins.filter((p) => p.scope === 'local');
  const rows = localItems.length
    ? localItems.map((p) => '<button type="button" class="w-full text-left rounded-lg px-2.5 py-1.5 text-xs hover:opacity-85 border" style="background:var(--surface-soft);border-color:var(--border-subtle);" data-forge-act="verify-plugin" data-forge-id="' + dgForgeEsc(p.id) + '"><div class="font-semibold truncate">' + dgForgeEsc(p.title || p.id) + '</div><div class="text-[10.5px] font-mono truncate" style="color:var(--text-muted);">' + dgForgeEsc(p.archetype) + ' · 点击真机验真</div></button>').join('')
    : '<div class="rounded-xl p-3 border border-dashed text-xs leading-relaxed" style="background:var(--surface-soft);border-color:var(--border-strong);color:var(--text-secondary);">尚未在本项目创建自定义插件。<br>在右侧选择开源工具形态，一键生成 <code>workflows/bricks/&lt;tool&gt;/</code> 即可即插即用。</div>';
  if (bodyEl) {
    bodyEl.innerHTML = '<div class="text-[11px] font-semibold px-1" style="color:var(--text-muted);">本地自包含插件 (' + localItems.length + ')</div>' + rows;
  }
  if (footEl) {
    footEl.classList.remove('hidden');
    footEl.innerHTML = '<button type="button" class="ghost-btn is-primary w-full justify-center text-xs" data-forge-act="refresh">↻ 刷新工坊清单</button>';
  }
  renderForgeStageVisibility();
}

async function dgForgeHandleAction(act, target) {
  if (act === 'refresh') { await dgForgeRefreshPlugins(); if (typeof showToast === 'function') showToast('已刷新工坊插件清单'); return; }
  if (act === 'back-workflow') {
    state.leftTab = 'workflows';
    state.page = 'workshop';
    renderAll();
    if (typeof fitCanvas === 'function') requestAnimationFrame(fitCanvas);
    return;
  }
  if (act === 'summon-plugin') {
    const id = target.getAttribute('data-forge-id') || '';
    state.leftTab = 'workflows';
    state.page = 'workshop';
    renderAll();
    if (id && typeof wbActSummonNodeTemplate === 'function' && BLOCK_TEMPLATES[id]) wbActSummonNodeTemplate(id);
    else if (typeof showToast === 'function') showToast('已切换回工作流画布，可从左侧节点库拖入「' + id + '」');
    return;
  }
  if (act === 'scaffold') {
    const idInp = document.getElementById('dg-forge-tool-id');
    const titleInp = document.getElementById('dg-forge-title');
    const repoInp = document.getElementById('dg-forge-repo');
    dgForgeState.toolId = idInp ? idInp.value.trim() : '';
    dgForgeState.title = titleInp ? titleInp.value.trim() : '';
    dgForgeState.repoSlug = repoInp ? repoInp.value.trim() : '';
    if (!dgForgeState.toolId) { dgForgeState.statusMsg = '请先输入工具 ID（如 semgrep-lite）'; renderForgeStage(); return; }
    if (typeof fetchDoneGateApi !== 'function') { dgForgeState.statusMsg = '离线快照模式不支持写盘，请通过 donegate atlas 实时服务打开。'; renderForgeStage(); return; }
    dgForgeState.busy = true;
    renderForgeStage();
    try {
      const r = await fetchDoneGateApi('/donegate/api/forge/scaffold', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ toolId: dgForgeState.toolId, archetype: dgForgeState.archetype, title: dgForgeState.title, repoSlug: dgForgeState.repoSlug })
      });
      const data = await r.json();
      dgForgeState.statusMsg = data.ok ? ('✓ 已生成 ' + data.pluginDir + '，可立即点击「▶ 真机验真」') : ('✕ ' + (data.error || '生成失败'));
      if (data.ok && data.inventory && Array.isArray(data.inventory.plugins)) {
        dgForgeState.plugins = data.inventory.plugins;
        dgForgeState.toolId = '';
        dgForgeState.title = '';
        dgForgeState.repoSlug = '';
      }
    } catch (err) {
      dgForgeState.statusMsg = '✕ 请求失败：' + String(err && err.message || err);
    } finally {
      dgForgeState.busy = false;
      renderForgeStage();
      if (state.leftTab === 'forge') renderLeftDrawer();
    }
    return;
  }
  if (act === 'verify-plugin') {
    const id = target.getAttribute('data-forge-id') || '';
    if (!id || typeof fetchDoneGateApi !== 'function') return;
    try {
      const r = await fetchDoneGateApi('/donegate/api/forge/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ toolId: id })
      });
      const data = await r.json();
      dgForgeState.verifyResults[id] = data;
      renderForgeStage();
    } catch (err) {
      dgForgeState.verifyResults[id] = { ok: false, exitCode: 1, durationMs: 0, stderr: String(err && err.message || err) };
      renderForgeStage();
    }
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    const archBtn = e.target.closest('[data-forge-arch]');
    if (archBtn) {
      dgForgeState.archetype = archBtn.getAttribute('data-forge-arch') || 'cli-json';
      renderForgeStage();
      return;
    }
    const fltBtn = e.target.closest('[data-forge-filter]');
    if (fltBtn) {
      dgForgeState.filter = fltBtn.getAttribute('data-forge-filter') || 'all';
      renderForgeStage();
      return;
    }
    const actBtn = e.target.closest('[data-forge-act]');
    if (actBtn) {
      void dgForgeHandleAction(actBtn.getAttribute('data-forge-act'), actBtn);
    }
  });
}
`;

export function buildWbForgePanelScript() {
  return WB_FORGE_PANEL_SCRIPT;
}
