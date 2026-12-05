// DSH 壳层片段：Alt+单击元素拾取与 [DG-TARGET] 引用目标构造器
function wbDshResolveButtonLabel(btn) {
  const txt = (btn.textContent || '').replace(/\s+/g, ' ').trim();
  if (txt) return txt;
  const aria = (btn.getAttribute('aria-label') || '').trim();
  if (aria) return aria;
  const tip = (btn.getAttribute('data-tip') || '').split(/[：·(]/)[0].trim();
  return tip || '控件';
}

function wbDshBuildButtonQuote(btn) {
  const lbl = wbDshResolveButtonLabel(btn);
  let ckey = btn.getAttribute('data-ctrl-id');
  if (!ckey) {
    ckey = btn.id ? ('id:' + btn.id) : ('tb:' + (btn.getAttribute('data-tb-act') || lbl));
  }
  return buildDshQuoteTarget({
    kind: 'button', id: ckey, title: lbl, controlRef: ckey, el: btn,
    uiOwner: resolveUiOwner(btn, { kind: 'button', controlRef: ckey }), desc: '界面控件「' + lbl + '」'
  });
}

function wbDshBuildWorkflowQuote(wfRow) {
  const pid = wfRow.getAttribute('data-switch-pack');
  const pk = WORKFLOW_PACKS[pid];
  const safeId = String(pid || 'default').replace(/[^a-zA-Z0-9._-]/g, '_');
  const wfTitle = (pk && pk.name) || (wfRow.textContent || '').replace(/\s+/g, ' ').trim() || pid;
  return buildDshQuoteTarget({
    kind: 'workflow', id: pid, title: wfTitle, scopes: ['workflows/.deps/' + safeId + '/'],
    el: wfRow, uiOwner: resolveUiOwner(wfRow, { kind: 'workflow' }), desc: '工作流「' + wfTitle + '」'
  });
}

function wbDshBuildRepoQuote(repoRow) {
  const rid = repoRow.getAttribute('data-view-repo');
  const rp = REPO_SANDBOXES[rid];
  const rpTitle = (rp && rp.name) || (repoRow.textContent || '').replace(/\s+/g, ' ').trim() || rid;
  let rpScopes = ['../' + rid + '/'];
  if (rp && rp.targetDir) rpScopes = [rp.targetDir];
  else if (rp && rp.isHost) rpScopes = ['./'];
  return buildDshQuoteTarget({
    kind: 'project', id: rid, title: rpTitle, scopes: rpScopes,
    el: repoRow, uiOwner: resolveUiOwner(repoRow, { kind: 'project' }), desc: '项目看板「' + rpTitle + '」'
  });
}

function wbDshBuildNodeQuote(nd, el) {
  const m = resolveNodeScopeMeta(nd);
  return buildDshQuoteTarget({
    kind: 'card', id: nd.id, title: nd.title, isBlank: Boolean(nd.isBlank),
    contracts: m.contracts, scopes: m.scopes, firstFile: m.firstFile,
    el, uiOwner: resolveUiOwner(el, { kind: 'card' })
  });
}

function wbDshPickCanvasQuoteTarget(target) {
  const wireTarget = target.closest('[data-loop-link]') || target.closest('[data-link-id], [data-sb-link]');
  if (wireTarget) {
    const lid = wireTarget.getAttribute('data-loop-link') || wireTarget.getAttribute('data-link-id') || wireTarget.getAttribute('data-sb-link');
    return buildDshQuoteTarget({
      kind: 'wire', id: lid, title: '连线 ' + lid, el: wireTarget,
      uiOwner: resolveUiOwner(wireTarget, { kind: 'wire' }), desc: '画布上下游连线'
    });
  }
  const cardEl = target.closest('[data-card-id]');
  if (cardEl) {
    const nd = getActiveNodesList().find((n) => n.id === cardEl.getAttribute('data-card-id'));
    return nd ? wbDshBuildNodeQuote(nd, cardEl) : null;
  }
  const grpEl = target.closest('[data-drag-group], [data-group-id]');
  if (grpEl) {
    const gid = grpEl.getAttribute('data-drag-group') || grpEl.getAttribute('data-group-id');
    const g = getActiveGroupsList().find((x) => x.id === gid);
    return g ? buildDshQuoteTarget({ kind: 'group', id: g.id, title: g.title, el: grpEl, uiOwner: resolveUiOwner(grpEl, { kind: 'group' }) }) : null;
  }
  const txt = target.closest('[data-sel-text]');
  if (txt) {
    const k = txt.getAttribute('data-sel-text');
    return buildDshQuoteTarget({ kind: 'text', id: k, title: (txt.textContent || '').trim(), textKey: k, el: txt, uiOwner: resolveUiOwner(txt, { kind: 'text' }) });
  }
  return null;
}

function wbDshResolveAltClickQuote(target) {
  const btn = target.closest('button, select');
  if (btn) {
    if (!btn.hasAttribute('data-dsh-quote')) return wbDshBuildButtonQuote(btn);
    return wbDshPickCanvasQuoteTarget(target);
  }
  const wfRow = target.closest('[data-switch-pack]');
  if (wfRow) return wbDshBuildWorkflowQuote(wfRow);
  const repoRow = target.closest('[data-view-repo]');
  if (repoRow) return wbDshBuildRepoQuote(repoRow);
  return wbDshPickCanvasQuoteTarget(target);
}

export const WB_DSH_QUOTE_BUILDER_FNS = [
  wbDshResolveButtonLabel, wbDshBuildButtonQuote, wbDshBuildWorkflowQuote, wbDshBuildRepoQuote,
  wbDshBuildNodeQuote, wbDshPickCanvasQuoteTarget, wbDshResolveAltClickQuote
];
