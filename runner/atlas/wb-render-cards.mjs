// 工作流节点卡、项目看板模块卡、自适应组合框 (Group Frame) 与悬浮工具条渲染门面
import { WB_RENDER_CARDS_ITEM_LINES } from './wb-render-cards/card-renderers.mjs';
import { WB_RENDER_CARDS_GROUP_LINES } from './wb-render-cards/groups-toolbox.mjs';

export function buildWbRenderCards() {
  return [
    ...WB_RENDER_CARDS_ITEM_LINES,
    ...WB_RENDER_CARDS_GROUP_LINES
  ].join('\n');
}
