# Atlas 单文件工作台模块索引（`runner/atlas/`）

本目录将原本耦合的工作台前端脚本按职责解耦为 4 个语义子包（见 `runner/atlas/contract.mjs` 的 `ATLAS_SUBPACKS`），支持通过 `node runner/donegate.mjs slice atlas-workbench --focus @<subpack>` 按需组装密封切片。

## 一、四大功能子包（`ATLAS_SUBPACKS`）

| 子包别名 | 职责边界 | 包含模块 |
| :--- | :--- | :--- |
| `@scanner` | 仓库扫描、C4 图谱生成、产品三级流反射映射、模块白话标题推断与子视图渲染 | `scan-graph.mjs`, `assemble-atlas.mjs`, `hydrate-workbench.mjs`, `modularity-hierarchy.mjs`, `reflexion-mapper.mjs`, `humanize-title.mjs`, `ui-views.mjs`, `contract.mjs`, `index.mjs` |
| `@canvas` | 无限画布状态、分层布局、节点卡（含 L3 菱形决策框与存储胶囊）/连线渲染、Visual Studio 智能对齐标尺、缩放平移、指针拖拽与撤销栈 | `wb-style-base.mjs`, `wb-style-canvas.mjs`, `wb-dom.mjs`, `wb-graph-engine.mjs`, `wb-layout-tidy.mjs`, `wb-render-cards.mjs`, `wb-render-wires.mjs`, `wb-snap-rulers.mjs`, `wb-menus-viewport.mjs`, `wb-viewport-ops.mjs`, `wb-events-wheel-drop.mjs`, `wb-events-pointer.mjs`, `wb-events-actions.mjs`, `wb-history.mjs` |
| `@workflow` | 预置工作流目录、节点级即时派生（JIT）弹窗、L4 防失忆透视抽屉、故事线走读与变更波及图层、开源扩展工坊、实时后端水合外壳与过夜挂机调度 | `wb-catalog.mjs`, `wb-jit-workflow.mjs`, `wb-xray-drawer.mjs`, `wb-story-player.mjs`, `wb-governance-panel.mjs`, `wb-forge-panel.mjs`, `ui-shell.mjs`, `wb-subagent.mjs` |
| `@dsh-dock` | DeepSeek-Harness 同源嵌入桥、`Alt+Click` 元素拾取、`[DG-TARGET]` 引用胶囊协议与底部对话抽屉 | `wb-dsh-style.mjs`, `wb-dsh-bridge.mjs`, `wb-dsh-shell.mjs` |

## 二、HTML 拼装确定性顺序（`WB_CONCAT_MANIFEST`）

`runner/atlas/render-html.mjs` 严格按 `WB_CONCAT_MANIFEST` 顺序拼装单文件离线 HTML，禁止打乱全局函数声明依赖：

1. **`style` 样式层**：`wb-style-base.mjs` → `wb-style-canvas.mjs` → `wb-dsh-style.mjs`
2. **`dom` 骨架层**：`wb-dom.mjs`（主要区块根节点显式携带 `data-ui-owner`）
3. **`script` 脚本层**：`wb-catalog.mjs` → `wb-graph-engine.mjs` → `wb-layout-tidy.mjs` → `wb-render-cards.mjs` → `wb-render-wires.mjs` → `wb-subagent.mjs` → `wb-snap-rulers.mjs` → `wb-menus-viewport.mjs` → `wb-viewport-ops.mjs` → `wb-events-wheel-drop.mjs` → `wb-events-pointer.mjs` → `wb-events-actions.mjs` → `wb-history.mjs` → `ui-views.mjs` → `wb-dsh-bridge.mjs` → `wb-jit-workflow.mjs` → `wb-xray-drawer.mjs` → `wb-story-player.mjs` → `wb-governance-panel.mjs` → `wb-forge-panel.mjs` → `ui-shell.mjs` → `wb-dsh-shell.mjs`

## 三、界面控件 → 源码模块速查表（`data-ui-owner`）

在工作台按住 `Alt+Click` 拾取元素时，`wb-dsh-shell.mjs` 中的 `resolveUiOwner(el, meta)` 会向上查找 `[data-ui-owner]` 并回退动作/控件映射表，将 `uiOwner` 与 `sliceCmd` 注入 `[DG-TARGET]` 胶囊：

| 界面区域 / 交互控件 | 关键 DOM 选择器或 `data-action` | 负责源码文件（`uiOwner`） | 推荐切片焦点 |
| :--- | :--- | :--- | :--- |
| 顶栏模式切换、运行检查、同步依赖、挂机长跑、主题切换 | `header`, `#btn-run-check`, `#btn-refresh-live`, `#btn-autopilot`, `#btn-theme` | `runner/atlas/ui-shell.mjs` | `@workflow` |
| 左侧图标竖栏与三段式展开面板（项目/工作流/节点库） | `#left-icon-rail`, `#left-drawer`, `[data-switch-pack]`, `[data-switch-repo]` | `runner/atlas/wb-layout-tidy.mjs` | `@canvas` |
| 画布节点卡、分组框、浮动工具条、卡片缩放与星标 | `.node-card`, `.group-frame`, `#selection-toolbox`, `#cards-layer` | `runner/atlas/wb-render-cards.mjs` | `@canvas` |
| Visual Studio 智能对齐标尺、端口拉直与等间距参考线 | `#snaplines-svg`, `.vs-align-line`, `.vs-gap-ruler` | `runner/atlas/wb-snap-rulers.mjs` | `@canvas` |
| 画布贝塞尔连线与端口拖拽磁吸 | `#wires-svg` | `runner/atlas/wb-render-wires.mjs` | `@canvas` |
| 右键菜单、子图下钻导航条、缩放百分比与适应屏幕 | `#ctx-root-menu`, `#drilldown-bar`, `#btn-zoom-in`, `#btn-fit` | `runner/atlas/wb-menus-viewport.mjs` | `@canvas` |
| 开源扩展工坊舞台与脚手架面板 | `#forge-stage`, `[data-rail-tab="forge"]` | `runner/atlas/wb-forge-panel.mjs` | `@workflow` |
| 节点级检查流配置（JIT）弹窗与底部快捷栏 | `.dg-jit-modal`, `#dg-jit-modal-root`, `[data-jit-open]` | `runner/atlas/wb-jit-workflow.mjs` | `@workflow` |
| 项目总览弹窗与依赖树/规则检查器子视图 | `#atlas-overview-modal`, `#btn-atlas-overview` | `runner/atlas/ui-views.mjs` | `@scanner` |
| 底部 DSH 对话框、蓝胶囊引用栏与右侧结果预览 | `#dsh-input-dock`, `#dsh-composer-shell`, `#dsh-right-preview` | `runner/atlas/wb-dsh-shell.mjs` | `@dsh-dock` |
