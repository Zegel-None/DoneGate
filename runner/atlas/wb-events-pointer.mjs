// 画布指针平移、框选、卡片/组合框拖拽缩放、边缘自动滚屏与端口连线吸附主控模块
import { WB_EVENTS_POINTER_DRAG_LINES } from './wb-events-pointer/drag-handlers.mjs';
import { WB_EVENTS_POINTER_STAGE_LINES } from './wb-events-pointer/stage-handlers.mjs';

const WB_EVENTS_POINTER_CORE_LINES = [
  "    function setupAllEvents() {",
  "      const dom = {",
  "        stage: document.getElementById('canvas-stage'),",
  "        leftDrawer: document.getElementById('left-drawer'),",
  "        leftSplitter: document.getElementById('left-splitter'),",
  "        rightSplitter: document.getElementById('right-splitter'),",
  "        rootMenu: document.getElementById('ctx-root-menu'),",
  "        subMenu: document.getElementById('ctx-sub-menu'),",
  "        dragGhost: document.getElementById('menu-drag-ghost'),",
  "        tooltip: document.getElementById('hover-tooltip'),",
  "        marquee: document.getElementById('marquee-box')",
  "      };",
  "      const pSt = {",
  "        resizeSide: null, panDrag: null, cardDrag: null, groupDrag: null,",
  "        cardResize: null, wireDrag: null, boxSelect: null, menuHold: null, railNodeHold: null,",
  "        lastPtrX: 0, lastPtrY: 0, lastAltKey: false, edgePanRaf: null",
  "      };",
  "      state._spaceHeld = false;",
  "",
  "      window.__isWorkbenchDragging = () => Boolean(",
  "        pSt.resizeSide || pSt.panDrag || pSt.cardDrag || pSt.groupDrag ||",
  "        pSt.cardResize || pSt.wireDrag || pSt.boxSelect || pSt.menuHold || pSt.railNodeHold",
  "      );",
  "",
  "      wbPtrBindSideSplittersAndRail(pSt, dom);",
  "      document.addEventListener('pointermove', (e) => wbPtrHandleDocPointerMove(e, pSt, dom));",
  "      window.addEventListener('pointercancel', () => wbPtrAbortActiveDrag(pSt, dom));",
  "      window.addEventListener('blur', () => { if (pSt.cardDrag || pSt.groupDrag || pSt.cardResize) clearSnaplines(); });",
  "      window.addEventListener('pointerup', (e) => wbPtrHandleWindowPointerUp(e, pSt, dom));",
  "      dom.stage.addEventListener('pointerdown', (e) => wbPtrHandleStagePointerDown(e, pSt, dom));",
  "      window.addEventListener('pointermove', (e) => wbPtrHandleWindowPointerMove(e, pSt, dom));",
  "      window.addEventListener('keydown', (e) => { if (e.key === 'Alt' && pSt.cardDrag) { pSt.lastAltKey = true; wbPtrApplyCardOrGroupDragAt(pSt, pSt.lastPtrX, pSt.lastPtrY, true); } });",
  "      window.addEventListener('keyup', (e) => { if (e.key === 'Alt' && pSt.cardDrag) { pSt.lastAltKey = false; wbPtrApplyCardOrGroupDragAt(pSt, pSt.lastPtrX, pSt.lastPtrY, false); } });",
  "",
  "      setupCanvasWheelDblclickAndDrawerDrop(dom.stage);",
  "      setupActionAndKeyEvents(dom.stage);",
  "    }"
];

export function buildWbEventsPointer() {
  return [...WB_EVENTS_POINTER_DRAG_LINES, ...WB_EVENTS_POINTER_STAGE_LINES, ...WB_EVENTS_POINTER_CORE_LINES].join('\n');
}
