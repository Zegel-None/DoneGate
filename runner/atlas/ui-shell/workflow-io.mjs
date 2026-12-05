// 工作台壳层片段：安全观测预览、门 5 盲审打包与工作流 JSON 导入导出
const WB_UI_SHELL_WORKFLOW_IO_PART = String.raw`
function uiShIsRealWorkspacePreviewFile(j) {
  if (!j || !j.ok || j.exists === false || j.virtual === true) return false;
  const sp = String(j.sourcePath || '').trim();
  if (!sp || !/^[A-Za-z0-9._/-]+$/.test(sp) || sp.startsWith('.donegate/runs/telemetry/')) return false;
  return !String(j.content || '').trim().startsWith('// 该节点当前尚无');
}

function uiShShowSafeInlineObservation(nd, tool, detailText, toastText) {
  const title = (nd.title || tool || '检查节点') + ' · 检查记录说明';
  if ((typeof IS_DSH_EMBED === 'undefined' || !IS_DSH_EMBED) && typeof dshRuntime !== 'undefined') {
    dshRuntime.rightPreview = { open: true, title, path: '内置检查说明（尚未生成盘上文件）', diffText: detailText };
    if (typeof renderDshStandaloneShell === 'function') renderDshStandaloneShell();
  }
  if (Array.isArray(state.chatMessages)) {
    const preHtml = '<pre class="mt-1 p-2 rounded text-[11px] overflow-auto font-mono" style="background: var(--surface-soft); white-space: pre-wrap;">' + esc(detailText) + '</pre>';
    state.chatMessages.push({ role: 'agent', html: '📊 <b>' + esc(title) + '</b><br>' + preHtml });
    state.rightOpen = true;
    if (typeof renderRightSidebar === 'function') renderRightSidebar();
  }
  showToast(toastText);
}

async function previewNodeObservation(nodeId) {
  const nd = getActiveNodesList().find((n) => n.id === nodeId);
  if (!nd) return;
  const slug = nd.repoSlug || (BLOCK_TEMPLATES[nd.tplId] && BLOCK_TEMPLATES[nd.tplId].repoSlug) || '';
  const tool = slug ? slug.split('/').pop().toLowerCase() : String(nd.tplId || '').replace(/^tpl-adp-/, '');
  const tel = state.nodeTelemetry && state.nodeTelemetry[nodeId];
  if (/^https?:$/i.test(location.protocol)) {
    try {
      const r = await fetchDoneGateApi('/donegate/api/observation-preview?tool=' + encodeURIComponent(tool) + '&nodeId=' + encodeURIComponent(nodeId));
      const j = await r.json();
      if (r.ok && uiShIsRealWorkspacePreviewFile(j)) {
        openRightFilePreview(j.sourcePath, nd.title + ' · 观测与门禁输出', j.content);
        return;
      }
      if (r.ok && j && j.ok && j.content) {
        uiShShowSafeInlineObservation(nd, tool, j.content, '📊 已在内置面板展示「' + nd.title + '」检查说明');
        return;
      }
    } catch (err) { void err; }
  }
  const reasonLine = tel && (tel.humanReason || tel.diagSummary) ? ('拦截原因：' + (tel.humanReason || tel.diagSummary) + '\n\n') : '';
  const fallbackTxt = tel ? (reasonLine + JSON.stringify(tel, null, 2)) : ('节点「' + nd.title + '」尚未生成检查记录。\n请点击顶栏「▶ 运行检查流」执行后查看。');
  uiShShowSafeInlineObservation(nd, tool, fallbackTxt, '📊 已在内置面板展示检查说明');
}

async function triggerJudgePackForCard(nodeId) {
  const nd = getActiveNodesList().find((n) => n.id === nodeId);
  if (!nd) return;
  const cid = nd.primaryContractId || (Array.isArray(nd.contractIds) && nd.contractIds[0]) || (Array.isArray(nd.contracts) && nd.contracts[0]) || '';
  if (!cid) { showToast('该模块尚未关联契约，请先通过「❝ 引用」让 Agent 建立 contract.json'); return; }
  if (!/^https?:$/i.test(location.protocol)) { showToast('连接本地服务后可一键打包契约「' + cid + '」的门 5 复核包'); return; }
  showToast('⚖️ 正在打包契约「' + cid + '」门 5 独立复核包...');
  try {
    const r = await fetchDoneGateApi('/donegate/api/judge/pack', null, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ contractId: cid }) });
    const out = await r.json();
    if (out && out.ok && out.relPackDir) {
      if (typeof IS_DSH_EMBED !== 'undefined' && IS_DSH_EMBED && window.parent && window.parent !== window) {
        const summary = { label: '[复核包] ' + cid, title: out.relPackDir, detail: 'SHA-256: ' + String(out.packageHash || '').slice(0, 12), body: out.judgePrompt };
        const targetOrigin = (location && location.origin && location.origin !== 'null') ? location.origin : (location && location.protocol === 'http:' ? 'http://127.0.0.1' : '');
        if (targetOrigin) window.parent.postMessage({ source: 'donegate-canvas', sessionId: DSH_SESSION_ID, type: 'dg:insert-quote', text: out.judgePrompt, summary }, targetOrigin);
      }
      const msgHtml = '⚖️ 契约「<b>' + esc(cid) + '</b>」门 5 复核包已落盘：<code>' + esc(out.relPackDir) + '</code><br><code>' + esc(out.judgePrompt) + '</code>';
      state.chatMessages.push({ role: 'agent', html: msgHtml });
      renderAll(); showToast('⚖️ 复核包已生成：' + out.relPackDir);
    } else {
      showToast('⚖️ 暂无法打包：' + String((out && out.stderr) || '需先跑通 check 生成干净运行证据').split('\n')[0]);
    }
  } catch (err) { void err; showToast('盲审打包请求失败'); }
}

function exportActiveWorkflowJson(packId) {
  const pk = WORKFLOW_PACKS[packId || state.activePackId];
  if (!pk) return;
  const safeId = String(pk.id || 'workflow').replace(/[^a-zA-Z0-9._-]/g, '-');
  const payload = {
    schemaVersion: '1.0', id: safeId, name: pk.name || safeId, group: pk.group || '项目声明式工作流', tip: pk.tip || '',
    exportedAt: new Date().toISOString(), deps: Array.isArray(pk.deps) ? pk.deps : [], nodes: pk.nodes || [], links: pk.links || [], groups: pk.groups || []
  };
  const blob = new Blob([JSON.stringify(payload, null, 2) + '\n'], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = safeId + '.workflow.json';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  showToast('⬇ 已导出工作流文件：' + safeId + '.workflow.json');
}

async function importWorkflowJsonText(rawText, sourceName) {
  let parsed = null;
  try { parsed = JSON.parse(rawText); } catch (err) { void err; showToast('导入失败：JSON 语法格式无效'); return; }
  if (!parsed || !Array.isArray(parsed.nodes) || parsed.nodes.length === 0) {
    showToast('导入失败：不是有效的 .workflow.json（缺少 nodes 节点列表）'); return;
  }
  const baseId = String(parsed.id || String(sourceName || 'imported').replace(/\.workflow\.json$|\.json$/i, '')).replace(/[^a-zA-Z0-9._-]/g, '-');
  const packId = baseId || ('pack-u-' + Date.now());
  const normalized = {
    schemaVersion: parsed.schemaVersion || '1.0', id: packId, name: parsed.name || packId, group: parsed.group || '项目声明式工作流',
    tip: parsed.tip || ('自 ' + (sourceName || '.workflow.json') + ' 导入的工作流'), deps: Array.isArray(parsed.deps) ? parsed.deps : [],
    nodes: parsed.nodes, links: Array.isArray(parsed.links) ? parsed.links : [], groups: Array.isArray(parsed.groups) ? parsed.groups : []
  };
  if (!WORKFLOW_GROUPS.includes(normalized.group)) WORKFLOW_GROUPS.push(normalized.group);
  WORKFLOW_PACKS[packId] = normalized;
  state.page = 'workshop'; state.leftTab = 'workflows'; state.activePackId = packId; state.wsSubgraphStack = [];
  state.selectedNodeIds = normalized.nodes[0] ? new Set([normalized.nodes[0].id]) : new Set();
  if (/^https?:$/i.test(location.protocol)) {
    try {
      await fetchDoneGateApi('/donegate/api/workflow-pack/save', null, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pack: normalized }) });
      await syncAllWorkflowDepsFromBackend(packId);
    } catch (err) { void err; }
  }
  renderAll(); requestAnimationFrame(fitCanvas);
  showToast('⬆ 已导入工作流「' + normalized.name + '」（如缺外部依赖可点「补齐」）');
}

function triggerWorkflowJsonFilePicker() {
  let inp = document.getElementById('wf-file-import-input');
  if (!inp) {
    inp = document.createElement('input');
    inp.id = 'wf-file-import-input'; inp.type = 'file'; inp.accept = '.json,.workflow.json'; inp.className = 'hidden';
    inp.addEventListener('change', () => {
      const f = inp.files && inp.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => importWorkflowJsonText(String(reader.result || ''), f.name);
      reader.readAsText(f, 'utf-8');
      inp.value = '';
    });
    document.body.appendChild(inp);
  }
  inp.click();
}
`;

export function buildUiShellWorkflowIoPart() {
  return WB_UI_SHELL_WORKFLOW_IO_PART;
}
