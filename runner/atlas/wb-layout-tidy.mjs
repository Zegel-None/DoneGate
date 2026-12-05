// 拓扑分层自动排布引擎 (DAG Auto-Tidy)、端口静音统计与顶栏/左栏渲染门面
import { WB_LAYOUT_TIDY_ARRANGE_LINES } from './wb-layout-tidy/dag-arrange.mjs';
import { WB_LAYOUT_TIDY_MODES_LINES } from './wb-layout-tidy/modes-stats.mjs';
import { WB_LAYOUT_TIDY_DRAWERS_LINES } from './wb-layout-tidy/chrome-drawers.mjs';

export function buildWbLayoutTidy() {
  return [
    ...WB_LAYOUT_TIDY_ARRANGE_LINES,
    ...WB_LAYOUT_TIDY_MODES_LINES,
    ...WB_LAYOUT_TIDY_DRAWERS_LINES
  ].join('\n');
}
