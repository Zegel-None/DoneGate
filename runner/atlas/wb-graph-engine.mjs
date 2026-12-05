// 工作台全局状态树与类 ComfyUI Subgraph 子流合并/下钻/拆散/组合互转引擎门面
import { WB_GRAPH_ENGINE_STATE_LINES } from './wb-graph-engine/state-groups.mjs';
import { WB_GRAPH_ENGINE_SUBGRAPH_LINES } from './wb-graph-engine/subgraph-ops.mjs';

export function buildWbGraphEngine() {
  return [
    ...WB_GRAPH_ENGINE_STATE_LINES,
    ...WB_GRAPH_ENGINE_SUBGRAPH_LINES
  ].join('\n');
}
