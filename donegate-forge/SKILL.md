---
name: donegate-forge
description: >-
  扩展工坊（开源工具即插即用适配与工作流组装内置技能）：给项目适配任意 GitHub 开源项目、封装自包含节点插件或串联多阶段工作流时用。
  用户说「把这个开源项目接进来」「适配成自己的工具」「组一套工作流」「提取成卡片」「写个适配器」「带 UI / 无二进制项目怎么接」时用。
  默认优先走项目本地 workflows/bricks/（私有仓）<tool>/ 自包含插件（免改完结门内核，支持端口数据流串联与声明式断言）；亦支持晋升登记为母仓全局内置砖。
  NOT for: 日常判「这轮做完没有」（用 donegate）；独立盲审（用 donegate-judge）；仅修改判定核内部算法。
---

# DoneGate 扩展工坊（Forge · 开源项目即插即用适配与工作流组装标准 v1.2）

## 零、定位、双轨路径与外紧内松原则

面对任意外部开源项目（CLI、代码/SBOM 生成器、带 Web UI 应用、常驻服务、无二进制规则包），采用**「外紧内松」三明治架构**：内部怎么调用或剥离该项目 100% 交给 Agent 按项目实际见招拆招；外部则钉死**「端口数据流插头 + 九字段防伪信封 + 声明式观测断言」**，确保任意两个适配好的开源工具都能在工作流里无缝上下游传文件、拼流水线。

### 新接手 Agent 首选路径判断（先选轨道再动手）
- **轨道 A · 项目本地自包含插件（默认首选，免改完结门内核）**：为当前业务项目适配开源工具自用或组装工作流时，直接在项目下生成 `workflows/bricks/（私有仓）<tool>/`（含 `capabilities.json` + `adapter.mjs` + `verify-plugin.mjs`）。工作台节点库、L4 抽屉与 `donegate flow run` 会自动发现挂载，**无需修改完结门 `adapters.registry.json`、`ledger.json` 或任何内核代码**。
- **轨道 B · 完结门母仓全局内置砖（沉淀通用底座时用）**：需要将高频工具纳入完结门官方发行包时，放入 `skill/adapters/<tool>.mjs` 与 `bricks/<tool>/capabilities.json`，登记 `adapters.registry.json` 与 `ledger.json` 接受 3 批淘汰考核。

### 三条铁底线（轨道 A/B 通用）
1. **只交事实不交评语**：适配器只产客观计数与产物指纹，严禁输出 `verdict / passed / score / ok` 等主观结论键名。
2. **三值退出码**：`0`（正常产出声明）/ `2`（协议或传参越权）/ `3`（环境缺失、脏树或输出截断），**适配器永不返回 `1`**。
3. **端口与断言全声明**：输入用 `ctx.readSlotFiles('<端口ID>')` 接上游连线产物，输出用 `extraArtifacts[]` 喂给下游，红绿条件写在 `capabilities.json` 的 `observables[].assert` 中。

## 一、四条边界

1. **只产声明不产状态**（adr/002（调研/评审材料，不在公开分发包内））：`claim.json` 含状态禁词直接退 `2`。
2. **适配器永不返回 `1`**：上游检出的违例或差异如实写入 `observation.json`、`artifacts[]`、`claims[]` 并退 `0`，由引擎按 `observables[].assert` 或契约判据裁决 `0/1`。
3. **去壳取核**：带 UI 项目按「无头导出 → HTTP 快照 → 落盘文件」提取数据，禁 fork 或在画布内嵌外部前端页面。
4. **互补并存、重复二选一**：数据源/对象/语言/精度互补可组「覆盖族」配归并节点；四维完全重合才淘汰。

## 二、路由导航

| 任务 | 操作卡 | 依据 |
|---|---|---|
| 评估准入价值、区分互补覆盖族与重复工具 | [`references/卡-选型调研.md`](references/卡-选型调研.md) | `skill/15` （私有仓）§一、§二；P1–P4 |
| 将任意形态项目抽成画布节点卡片、端口与工作流连线 | [`references/卡-普适提取与卡片封装.md`](references/卡-普适提取与卡片封装.md) | 六类形态、`capabilities.json` 与 `workflows/` |
| 用一行脚手架写出薄适配器并打通上下游数据槽 | [`references/卡-适配器实现.md`](references/卡-适配器实现.md) | `skill/17` §三、§八、§九 |
| 编写必红夹具验证异常与越权拦截 | [`references/卡-三组必红夹具.md`](references/卡-三组必红夹具.md) | `skill/17` §七 |
| 本地插件即插即用挂载，或母仓注册表准入与三批淘汰 | [`references/卡-准入与登记.md`](references/卡-准入与登记.md) | `skill/17` §七、§九；`skill/15` （私有仓）§四 |
| 查看端到端接入实例 | [`references/卡-首批示范.md`](references/卡-首批示范.md) | `biome` 适配器完整链路 |

## 三、固定六步流程

1. **栈盘点与缺口框定**：写清缺哪项观测或生成物、服务哪条工作流上下游节点，并在 `blindSpots[]` 列出不覆盖边界。
2. **候选调研**：核查开源项目 LICENSE（禁拷商业限制仓源码，只做外部黑盒调用或净室提取）与提取面（CLI / HTTP / 产物 / 规则包）。
3. **选型判定**：归入六类形态（`scanner` / `generator` / `ui-extract` / `runtime-service` / `knowledge-skill` / `aggregator`），定好输入输出端口 `card.inputs[]` / `card.outputs[]`。
4. **造适配器**：默认跑 `node <DoneGate根>/skill/new-adapter.mjs <tool> --archetype <形态> --local-plugin --root .` 一键生成 `workflows/bricks/（私有仓）<tool>/` 三件套；在 `collect(ctx)` 用 `ctx.readSlotFiles` 读上游槽位、用 `extraArtifacts` 吐下游工件，并在 `capabilities.json` 的 `observables[].assert` 声明通过条件。
5. **三组必红夹具**：直接运行脚手架生成的 `node workflows/bricks/（私有仓）<tool>/verify-plugin.mjs`（覆盖 `--stage` 越权退 `2`、非法 `--registry-id` 退 `2`、缺失或损坏输入退 `3`；母仓内置砖另落盘 `tests/adapters/<tool>/verify.mjs`）。
6. **登记与准入**：轨道 A 本地插件放入 `workflows/bricks/（私有仓）<tool>/` 即自动进入画布节点库与 `donegate flow run`（在 `.workflow.json` 用 `tplId: "tpl-adp-<tool>"` 连线即跑）；轨道 B 母仓内置砖写入 `adapters.registry.json` 与 `ledger.json` 并跑绿 `check-escapes --self-check`。

## 四、零摸索三命令速查（轨道 A 默认即插即用）

```bash
# 1. 一键生成自包含插件目录 workflows/bricks/（私有仓）<tool>/{capabilities.json, adapter.mjs, verify-plugin.mjs}
node <DoneGate根>/skill/new-adapter.mjs <tool> --archetype <scanner|generator|ui-extract|runtime-service|knowledge-skill|aggregator> --local-plugin --root .
# 2. 按开源项目实际输出改写 adapter.mjs 的 collect(ctx) 与 capabilities.json 的 observables[].assert 后，跑必红自检：
node workflows/bricks/（私有仓）<tool>/verify-plugin.mjs && node workflows/bricks/（私有仓）<tool>/adapter.mjs --dry-run
# 3. 在 workflows/<my-flow>.workflow.json 中用 tpl-adp-<tool> 编排连线（fromSlot -> toSlot 自动传文件）并真跑：
node <DoneGate根>/runner/donegate.mjs flow run <my-flow>
```

## 五、延伸索引

| 主题 | 文档 |
|---|---|
| 六类形态提取与节点端口定义 | [`references/卡-普适提取与卡片封装.md`](references/卡-普适提取与卡片封装.md) |
| 九字段声明、v1.2 端口数据总线与本地插件协议 | [`skill/17-适配器协议.md`](../skill/17-适配器协议.md) |
| 适配器禁产状态原则 | `设计/adr/002-适配器只产声明不产状态.md` （私有仓）|
| 本地插件发现、端口总线与工作台注水实现 | `runner/shared/brick-plugin-spec.mjs`、`runner/atlas/hydrate-workbench.mjs` |

**诚实边界**（adr/007（调研/评审材料，不在公开分发包内））：本标准保证外部开源工具免改内核统一接入与确定性串联，但不替代人类对业务架构的价值裁决；不可逆操作节点仍须保留人工闸门。
