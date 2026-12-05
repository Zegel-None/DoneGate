// DSH 壳层片段：工作台元素 UI 归属解析器（[data-ui-owner] 与控件/动作映射表）
export const WB_UI_OWNER_RESOLVER_SCRIPT = String.raw`
const DG_UI_ACTION_OWNER_MAP = {
  "export-workflow-json": "runner/atlas/ui-shell.mjs",
  "import-workflow-json": "runner/atlas/ui-shell.mjs",
  "approve-autopilot-gate": "runner/atlas/ui-shell.mjs",
  "close-import-project-modal": "runner/atlas/ui-shell.mjs",
  "confirm-import-project": "runner/atlas/ui-shell.mjs",
  "toggle-wf-grp": "runner/atlas/wb-layout-tidy.mjs",
  "toggle-node-cat": "runner/atlas/wb-layout-tidy.mjs",
  "provision-pack-deps": "runner/atlas/wb-layout-tidy.mjs",
  "focus-wf-group": "runner/atlas/wb-layout-tidy.mjs",
  "create-host-project": "runner/atlas/wb-layout-tidy.mjs",
  "open-import-project-modal": "runner/atlas/wb-layout-tidy.mjs",
  "toggle-proj-import-dd": "runner/atlas/wb-layout-tidy.mjs",
  "import-repo-as-node": "runner/atlas/wb-layout-tidy.mjs",
  "enter-subgraph": "runner/atlas/wb-render-cards.mjs",
  "toggle-gh-star": "runner/atlas/wb-render-cards.mjs",
  "inspect-version": "runner/atlas/wb-render-cards.mjs",
  "provision-node-dep": "runner/atlas/wb-render-cards.mjs",
  "preview-node-obs": "runner/atlas/wb-render-cards.mjs",
  "toggle-slot": "runner/atlas/wb-render-cards.mjs",
  "restore-card-height": "runner/atlas/wb-render-cards.mjs",
  "drill-subrepo": "runner/atlas/wb-render-cards.mjs",
  "toggle-sb-expand": "runner/atlas/wb-render-cards.mjs",
  "group-to-subgraph": "runner/atlas/wb-render-cards.mjs",
  "start-edit-group-title": "runner/atlas/wb-render-cards.mjs",
  "loop-dec": "runner/atlas/wb-render-wires.mjs",
  "loop-inc": "runner/atlas/wb-render-wires.mjs",
  "select-link": "runner/atlas/wb-render-wires.mjs"
};
const DG_UI_CTRL_OWNER_MAP = {
  "id:btn-undo": "runner/atlas/wb-history.mjs",
  "id:btn-redo": "runner/atlas/wb-history.mjs",
  "id:btn-auto-tidy": "runner/atlas/wb-layout-tidy.mjs",
  "id:btn-tidy-mode-cycle": "runner/atlas/wb-layout-tidy.mjs",
  "id:btn-atlas-overview": "runner/atlas/ui-views.mjs",
  "id:btn-zoom-in": "runner/atlas/wb-menus-viewport.mjs",
  "id:btn-zoom-out": "runner/atlas/wb-menus-viewport.mjs",
  "id:btn-zoom-pct": "runner/atlas/wb-menus-viewport.mjs",
  "id:btn-fit": "runner/atlas/wb-menus-viewport.mjs"
};
function resolveUiOwner(el, meta) {
  if (el && typeof el.closest === "function") {
    const owned = el.closest("[data-ui-owner]");
    const direct = owned && owned.getAttribute ? owned.getAttribute("data-ui-owner") : "";
    if (direct) return String(direct).replace(/\\/g, "/");
  }
  let cur = el;
  while (cur && (typeof document === "undefined" || cur !== document.body)) {
    const attr = cur.getAttribute ? cur.getAttribute("data-ui-owner") : "";
    if (attr) return String(attr).replace(/\\/g, "/");
    cur = cur.parentElement;
  }
  const getAttr = (k) => (el && el.getAttribute ? (el.getAttribute(k) || "") : "");
  if (getAttr("data-jit-open") || getAttr("data-jit-add-tpl") || getAttr("data-jit-rm-tpl") || getAttr("data-jit-promote-btn") || getAttr("data-jit-approve-floor") || getAttr("data-jit-quick-promote")) return "runner/atlas/wb-jit-workflow.mjs";
  const ctrlId = (meta && meta.controlRef) || getAttr("data-ctrl-id") || (el && el.id ? ("id:" + el.id) : "");
  if (ctrlId && DG_UI_CTRL_OWNER_MAP[ctrlId]) return DG_UI_CTRL_OWNER_MAP[ctrlId];
  if (ctrlId.startsWith("star:") || ctrlId.startsWith("tb:")) return "runner/atlas/wb-render-cards.mjs";
  const act = getAttr("data-action");
  if (act && DG_UI_ACTION_OWNER_MAP[act]) return DG_UI_ACTION_OWNER_MAP[act];
  if (el && typeof el.closest === "function") {
    if (el.closest("#dg-jit-modal-root, .dg-jit-modal, .dg-sb-wf-bar")) return "runner/atlas/wb-jit-workflow.mjs";
    if (el.closest("#atlas-overview-modal")) return "runner/atlas/ui-views.mjs";
    if (el.closest(".node-card, .group-frame, .selection-toolbox")) return "runner/atlas/wb-render-cards.mjs";
    if (el.closest("#ctx-root-menu, #ctx-sub-menu, #folder-modal, #drilldown-bar")) return "runner/atlas/wb-menus-viewport.mjs";
    if (el.closest("#left-drawer")) return "runner/atlas/wb-layout-tidy.mjs";
    if (el.closest("#dsh-composer-shell, #dsh-input-dock, #dsh-right-preview")) return "runner/atlas/wb-dsh-shell.mjs";
  }
  const kind = meta && meta.kind;
  if (kind === "card" || kind === "multi" || kind === "group") return "runner/atlas/wb-render-cards.mjs";
  if (kind === "wire") return "runner/atlas/wb-render-wires.mjs";
  if (kind === "workflow" || kind === "project") return "runner/atlas/wb-layout-tidy.mjs";
  return "runner/atlas/ui-shell.mjs";
}
if (typeof window !== "undefined") window.resolveUiOwner = resolveUiOwner;
`;
