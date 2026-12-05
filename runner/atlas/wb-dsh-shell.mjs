// DSH 全屏沉浸式外壳装配门面：汇总 UI 归属解析器、对话抽屉渲染、引用构造与事件监听片段（零外网依赖）
import { WB_UI_OWNER_RESOLVER_SCRIPT } from './wb-dsh-shell/owner-resolver.mjs';
import { WB_DSH_DOCK_RENDER_FNS } from './wb-dsh-shell/dock-render.mjs';
import { WB_DSH_QUOTE_BUILDER_FNS } from './wb-dsh-shell/quote-builders.mjs';
import { WB_DSH_EVENT_HANDLER_FNS } from './wb-dsh-shell/event-handlers.mjs';

function initDoneGateDshIntegration() {
  wbDshInitThemeAndViewport();
  wbDshMountShellDom();
  wbDshSyncInitialGrillMeNode();
  window.renderDshStandaloneShell = wbDshRenderShell;
  const origRenderAll = window.renderAll || renderAll;
  renderAll = function patchedRenderAll() {
    origRenderAll();
    renderDshCanvasAnchors();
  };
  wbDshBindEvents();
  wbDshConnectEventStream();
  window.renderDshStandaloneShell();
  renderDshCanvasAnchors();
}

const WB_DSH_HELPER_FNS = [
  ...WB_DSH_DOCK_RENDER_FNS,
  ...WB_DSH_QUOTE_BUILDER_FNS,
  ...WB_DSH_EVENT_HANDLER_FNS
];

export function buildWbDshShell() {
  const body = [
    ...WB_DSH_HELPER_FNS.map((fn) => fn.toString()),
    `(${initDoneGateDshIntegration.toString()})();`
  ].join('\n');
  return [WB_UI_OWNER_RESOLVER_SCRIPT, `(() => {\n${body}\n})();`].join('\n');
}
