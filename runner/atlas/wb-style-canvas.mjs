// 工作台无限画布卡片、端口、组合框、右键菜单与弹窗样式模块
const WB_STYLE_CANVAS_CSS = `
  .tb-color-trigger { display: inline-flex; align-items: center; gap: 4px; padding: 3px 6px; border-radius: 6px; border: none; background: transparent; cursor: pointer; transition: background 0.12s ease; }
  .tb-color-trigger:hover { background: var(--surface-hover); }
  .tb-color-dot { width: 12px; height: 12px; border-radius: 999px; border: 1.5px solid var(--border-strong); flex-shrink: 0; }
  .tb-color-popover { position: absolute; left: 0; bottom: calc(100% + 6px); padding: 8px; border-radius: 11px; background: var(--surface); border: 1px solid var(--border-strong); box-shadow: var(--shadow-pop); display: grid; grid-template-columns: repeat(5, 22px); gap: 6px; z-index: 45; pointer-events: auto; }
  .color-cell { width: 22px; height: 22px; border-radius: 6px; border: 1.5px solid rgba(15, 23, 42, 0.16); cursor: pointer; padding: 0; position: relative; transition: transform 0.12s ease, box-shadow 0.12s ease; }
  [data-theme="dark"] .color-cell { border-color: rgba(255, 255, 255, 0.22); } .color-cell:hover { transform: scale(1.14); }
  .color-cell.is-picked { box-shadow: 0 0 0 2px var(--surface), 0 0 0 4px var(--primary); }
  .color-cell-none { background: linear-gradient(135deg, var(--surface) 44%, #ef4444 45%, #ef4444 55%, var(--surface-soft) 56%); }
  .tidy-split-wrap { display: inline-flex; align-items: stretch; border-radius: 8px; border: 1px solid var(--border-subtle); background: var(--surface); overflow: hidden; height: 28px; }
  .tidy-split-main { display: inline-flex; align-items: center; gap: 5px; padding: 0 9px; font-size: 12px; font-weight: 500; color: var(--text-main); background: transparent; border: none; cursor: pointer; transition: background 0.12s ease; }
  .tidy-split-main:hover { background: var(--surface-hover); }
  .tidy-split-mode { width: 28px; display: inline-flex; align-items: center; justify-content: center; border: none; border-left: 1px solid var(--border-subtle); background: var(--surface-soft); color: var(--primary); cursor: pointer; padding: 0; transition: background 0.12s ease, color 0.12s ease; }
  .tidy-split-mode:hover { background: var(--primary-soft); }
  .rail-btn { width: 40px; padding: 6px 2px; border-radius: 9px; border: none; background: transparent; color: var(--text-secondary); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; cursor: pointer; position: relative; transition: background 0.12s ease, color 0.12s ease; }
  .rail-btn:hover { background: var(--surface-hover); color: var(--text-main); }
  .rail-btn.is-active { background: var(--primary-soft); color: var(--primary-text); font-weight: 600; } .rail-label { font-size: 10px; line-height: 1.1; letter-spacing: -0.01em; }
  .group-frame { position: absolute; border-radius: 16px; border: 1.5px dashed var(--border-strong); background: rgba(128, 128, 128, 0.045); box-sizing: border-box; pointer-events: auto; transition: border-color 0.14s ease, box-shadow 0.14s ease; }
  .group-frame:hover { border-style: solid; } .group-frame.is-selected { border-style: solid; border-width: 2px; box-shadow: 0 0 0 2px var(--border-strong); }
  .group-header-bar { height: 32px; padding: 0 10px; display: flex; align-items: center; justify-content: space-between; gap: 8px; border-top-left-radius: 14px; border-top-right-radius: 14px; border-bottom: 1px solid rgba(148, 163, 184, 0.22); cursor: grab; user-select: none; }
  .group-header-bar:active { cursor: grabbing; }
  .group-title-input { font-size: 12px; font-weight: 600; padding: 1px 6px; border-radius: 5px; border: 1px solid var(--primary); background: var(--surface); color: var(--text-main); outline: none; min-width: 110px; max-width: 220px; }
  .focus-pill { display: inline-flex; align-items: center; gap: 4px; max-width: 100%; padding: 3px 8px; border-radius: 999px; font-size: 11px; border: 1px solid var(--border-subtle); background: var(--surface); color: var(--text-secondary); cursor: pointer; transition: all 0.12s ease; }
  .focus-pill:hover { border-color: var(--border-strong); color: var(--text-main); }
  .focus-pill.is-active { border-color: var(--primary); background: var(--primary-soft); color: var(--primary-text); font-weight: 600; }
  .sel-text-span { border-radius: 5px; padding: 1px 4px; margin: -1px -4px; cursor: pointer; transition: background 0.12s ease, box-shadow 0.12s ease, color 0.12s ease; }
  .sel-text-span:hover { background: rgba(128, 128, 128, 0.08); } [data-theme="dark"] .sel-text-span:hover { background: rgba(96, 165, 250, 0.14); }
  .sel-text-span.is-text-selected { background: var(--surface-hover) !important; color: var(--text-main) !important; box-shadow: 0 0 0 1px var(--border-strong); font-weight: 600; }
  [data-theme="dark"] .sel-text-span.is-text-selected { background: var(--surface-hover) !important; color: var(--text-main) !important; box-shadow: 0 0 0 1px var(--border-strong); font-weight: 600; }
  .inline-text-rename { font-size: inherit; font-weight: 600; line-height: 1.25; padding: 1px 5px; border-radius: 5px; border: 1.5px solid var(--primary); background: var(--surface); color: var(--text-main); outline: none; min-width: 64px; max-width: 180px; box-shadow: var(--shadow-sm); }
  .loop-pill.is-selected { border-color: #f97316 !important; background: #fff7ed !important; color: #c2410c !important; box-shadow: 0 0 0 2.5px rgba(249, 115, 22, 0.28), var(--shadow-sm); }
  [data-theme="dark"] .loop-pill.is-selected { border-color: #facc15 !important; background: rgba(250, 204, 21, 0.18) !important; color: #fef08a !important; box-shadow: 0 0 0 2.5px rgba(250, 204, 21, 0.32), var(--shadow-sm); }
  .wire-hit:hover { stroke: rgba(249, 115, 22, 0.22) !important; } [data-theme="dark"] .wire-hit:hover { stroke: rgba(250, 204, 21, 0.25) !important; }
  .port-pin { width: 11px; height: 11px; border-radius: 999px; border: 2px solid var(--surface); cursor: crosshair; transition: transform 0.12s ease, box-shadow 0.12s ease; flex-shrink: 0; }
  .port-pin:hover, .port-pin.is-snap-target { transform: scale(1.45); box-shadow: 0 0 0 4px rgba(128, 128, 128, 0.24); }
  .port-pin.is-disabled { background: var(--muted-wire) !important; opacity: 0.5; } .pin-SIGNAL { background: #16a34a; } .pin-TEXT { background: #71717a; }
  .pin-PROMPT { background: #a1a1aa; } .pin-SPEC { background: #ea580c; } .pin-ARTIFACT { background: #ca8a04; } .pin-FLOW { background: var(--flow-wire); }
  .pin-ANY { background: #64748b; } .wire-hit { pointer-events: stroke; cursor: pointer; } .wire-vis { pointer-events: none; transition: stroke 0.15s ease, opacity 0.15s ease; }
  .loop-pill { position: absolute; transform: translate(-50%, -50%); background: var(--surface); border: 1px solid var(--border-strong); border-radius: 999px; padding: 2px 7px; font-size: 11px; font-weight: 600; color: var(--text-main); box-shadow: var(--shadow-sm); display: inline-flex; align-items: center; gap: 4px; z-index: 16; }
  .loop-pill.is-selected { border-color: var(--primary); color: var(--primary); }
  .panel-glass { background: var(--glass); backdrop-filter: blur(28px) saturate(140%); -webkit-backdrop-filter: blur(28px) saturate(140%); border: 1px solid var(--border-subtle); }
  .ctx-row { padding: 6px 11px; display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 12px; color: var(--text-main); cursor: pointer; border-radius: 6px; margin: 0 4px; transition: background 0.1s ease; }
  .ctx-row:hover, .ctx-row.is-open { background: var(--surface-hover); }
  .ctx-row.is-drop-target { background: var(--primary-soft) !important; color: var(--primary-text) !important; outline: 1.5px dashed var(--primary); }
  #menu-drag-ghost { position: fixed; z-index: 95; padding: 5px 10px; border-radius: 8px; background: var(--primary); color: #ffffff; font-size: 11.5px; font-weight: 600; pointer-events: none; box-shadow: var(--shadow-pop); display: none; }
  #hover-tooltip { position: fixed; z-index: 90; max-width: 268px; padding: 7px 10px; border-radius: 9px; background: var(--text-main); color: var(--bg-app); font-size: 11.5px; line-height: 1.45; box-shadow: var(--shadow-pop); pointer-events: none; opacity: 0; transition: opacity 0.12s ease; }
  #hover-tooltip.is-visible { opacity: 1; }
  #marquee-box { position: fixed; z-index: 45; border: 1.5px dashed var(--primary); background: rgba(128, 128, 128, 0.08); pointer-events: none; display: none; }
  .selectable-text { user-select: text; } @keyframes micPulse { 0%, 100% { box-shadow: 0 0 0 0 rgba(220, 38, 38, 0.42); } 50% { box-shadow: 0 0 0 6px rgba(220, 38, 38, 0); } }
  .is-recording { background: #dc2626 !important; color: #ffffff !important; border-color: transparent !important; animation: micPulse 1.1s infinite; }
  ::-webkit-scrollbar { width: 5px; height: 5px; } ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb { background: var(--border-strong); border-radius: 999px; }
  #canvas-world[data-lod="far"] .card-subflow-preview, #canvas-world[data-lod="far"] .dg-code-capsule { display: none !important; }
  #canvas-world[data-lod="far"] .node-card[data-is-subgraph="1"]:not(.has-explicit-h) { min-height: 168px; display: flex; flex-direction: column; justify-content: space-between; }
  #canvas-world[data-lod="far"] .node-card [data-card-title] { font-size: 14.5px !important; font-weight: 700 !important; }
  #canvas-world[data-lod="far"] .node-card .card-segbar-row span { height: 7px !important; }
  body[data-c4-governed="1"] #drilldown-bar [data-action="breadcrumb-subgraph-to-group"], body[data-c4-governed="1"] #left-drawer-footer { display: none !important; }
  .node-card.is-store-capsule { border-radius: 26px !important; border-left-width: 5px !important; border-right-width: 5px !important; background: linear-gradient(180deg, var(--surface-soft) 0%, var(--surface) 100%) !important; }
  .node-card.is-guard-diamond { width: 284px !important; min-height: 184px; padding: 40px 58px 38px !important; background: transparent !important; border-color: transparent !important; box-shadow: none !important; display: flex; flex-direction: column; justify-content: center; align-items: center; gap: 3px; overflow: visible !important; }
  .node-card.is-guard-diamond .dg-guard-diamond-svg { position: absolute; inset: 0; width: 100%; height: 100%; z-index: 0; pointer-events: none; filter: drop-shadow(0 6px 16px rgba(15, 23, 42, 0.10)); }
  .node-card.is-guard-diamond .dg-guard-diamond-svg polygon { fill: var(--surface); stroke: #d97706; stroke-width: 2.2; stroke-linejoin: round; }
  .node-card.is-guard-diamond.is-selected .dg-guard-diamond-svg { filter: drop-shadow(0 0 0 rgba(37,99,235,0)) drop-shadow(0 6px 18px rgba(37, 99, 235, 0.28)); }
  .node-card.is-guard-diamond.is-selected .dg-guard-diamond-svg polygon { stroke: #2563eb; stroke-width: 2.6; }
  .node-card.is-guard-diamond .dg-code-capsule, .node-card.is-guard-diamond [data-jit-open], .node-card.is-guard-diamond [data-action="toggle-sb-expand"] { display: none !important; }
  .node-card.is-guard-diamond > *:not(.port-pin):not(.dg-guard-diamond-svg) { position: relative; z-index: 2; background: transparent !important; padding: 0 !important; width: 100%; text-align: center; justify-content: center; }
  .node-card.is-guard-diamond .card-header-zone { flex-direction: column-reverse; align-items: center; gap: 3px; }
  .node-card.is-guard-diamond .card-header-zone > div { justify-content: center; flex-wrap: wrap; max-width: 156px; }
  .node-card.is-guard-diamond [data-card-title] { white-space: normal !important; font-size: 12px !important; line-height: 1.3; text-align: center; max-width: 148px; }
  .node-card.is-guard-diamond .card-segbar-row { max-width: 118px; margin: 2px auto 0; }
  .node-card.is-guard-diamond .card-progress-meta { justify-content: center !important; margin-top: 3px !important; font-size: 10.5px !important; }
  .node-card.is-guard-diamond > .port-pin[data-port-dir="in"] { left: -4px !important; top: 50% !important; transform: translateY(-50%); z-index: 4; }
  .node-card.is-guard-diamond > .port-pin[data-port-dir="out"] { right: -4px !important; top: 50% !important; transform: translateY(-50%); z-index: 4; }
  .dg-rfx-wire-badge { position: absolute; transform: translate(-50%, -50%); padding: 1.5px 7px; border-radius: 999px; font-size: 10px; font-weight: 600; white-space: nowrap; background: var(--surface); border: 1px solid var(--border-subtle); box-shadow: var(--shadow-sm); z-index: 16; pointer-events: none; }
  .dg-rfx-wire-badge[data-rfx-badge="convergent"] { color: var(--ok); border-color: rgba(22, 163, 74, 0.4); }
  .dg-rfx-wire-badge[data-rfx-badge="planned"] { color: var(--text-muted); border-style: dashed; }
  .dg-rfx-wire-badge[data-rfx-badge="absent_wire"] { color: var(--warn); border-color: rgba(217, 119, 6, 0.5); background: var(--warn-bg); }
  .dg-rfx-wire-badge[data-rfx-badge="divergent_stale"] { color: var(--err); border-color: rgba(220, 38, 38, 0.55); background: rgba(220, 38, 38, 0.08); }
  .vs-align-line { stroke: #0ea5e9; stroke-width: 1.35; stroke-dasharray: 4 3; pointer-events: none; } .vs-align-line.is-center { stroke: #38bdf8; stroke-dasharray: 6 3 2 3; }
  .vs-port-snap-halo { stroke: rgba(16, 185, 129, 0.24); stroke-width: 6; stroke-linecap: round; pointer-events: none; }
  .vs-port-snap-line { stroke: #10b981; stroke-width: 1.85; stroke-linecap: round; pointer-events: none; }
  .vs-port-snap-ring { fill: rgba(16, 185, 129, 0.16); stroke: #10b981; stroke-width: 1.8; pointer-events: none; } .vs-port-snap-pill { fill: #059669; pointer-events: none; }
  .vs-gap-ruler { stroke: #e11d48; stroke-width: 1.65; pointer-events: none; } .vs-gap-cap { stroke: #e11d48; stroke-width: 1.75; stroke-linecap: round; pointer-events: none; }
  .vs-gap-arrow { fill: none; stroke: #e11d48; stroke-width: 1.55; stroke-linecap: round; stroke-linejoin: round; pointer-events: none; }
  .vs-gap-pill { fill: #e11d48; pointer-events: none; } .vs-size-ruler { stroke: #e11d48; stroke-width: 1.6; pointer-events: none; }
  .vs-size-match-ref { stroke: #f43f5e; stroke-width: 1.5; stroke-dasharray: 3 2; pointer-events: none; }
  .vs-ruler-label { font-size: 10.5px; font-weight: 600; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; fill: #ffffff; pointer-events: none; }
  .wire-hit:hover { stroke: rgba(128, 128, 128, 0.2) !important; }
  .gh-star-btn { display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; border-radius: 5px; border: none; background: transparent; color: var(--text-muted); cursor: pointer; padding: 0; flex-shrink: 0; transition: transform 0.14s ease, color 0.14s ease, background 0.14s ease; }
  .gh-star-btn:hover { background: var(--surface-soft); color: #f59e0b; transform: scale(1.15); } .gh-star-btn.is-starred { color: #f59e0b; }
  .node-card.is-missing-dep { border-color: #eab308 !important; box-shadow: 0 0 0 1.5px rgba(250, 204, 21, 0.9), 0 0 18px rgba(250, 204, 21, 0.45) !important; }
  .dg-dep-fix-btn { display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px; border-radius: 6px; font-size: 10.5px; font-weight: 600; background: var(--warn-bg); color: var(--warn); border: 1px solid rgba(234, 179, 8, 0.55); cursor: pointer; }
  .dg-dep-fix-btn:hover { opacity: 0.9; }
`;
export function buildWbStyleCanvas() {
  return WB_STYLE_CANVAS_CSS;
}
