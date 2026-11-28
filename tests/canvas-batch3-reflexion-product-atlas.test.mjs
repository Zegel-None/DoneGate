import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProjectAtlas, hydrateWorkbenchData } from '../runner/atlas/index.mjs';
import { buildAdaptiveBusinessHierarchy, MAX_VISUAL_DEPTH } from '../runner/atlas/modularity-hierarchy.mjs';
import { REFLEXION_STATES } from '../runner/atlas/reflexion-mapper.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function collectAllSubgraphTitlesAndMaxDepth(nodes, currentDepth = 1, outTitles = []) {
  let maxDepth = currentDepth;
  for (const n of (nodes || [])) {
    if (n.isSubgraph && n.subgraph && Array.isArray(n.subgraph.nodes)) {
      outTitles.push(n.title);
      const childMax = collectAllSubgraphTitlesAndMaxDepth(n.subgraph.nodes, currentDepth + 1, outTitles);
      if (childMax > maxDepth) maxDepth = childMax;
    }
  }
  return maxDepth;
}

describe('Canvas-Batch 3: Murphy 4-state reflexion, product-first atlas wiring, Infra Tray & anti-duplicate titles', () => {
  it('classifies Murphy 4 states (convergent, planned, absent_wire, divergent_stale) and isolates infra contracts into infraTray', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'dg-cb3-rfx-'));
    try {
      writeFileSync(join(tmp, 'INTENT.md'), '# 意图\n测试反射引擎。\n', 'utf8');
      writeFileSync(join(tmp, 'CONSTRAINTS.md'), '# 约束\n零外网依赖。\n', 'utf8');
      mkdirSync(join(tmp, 'src/order'), { recursive: true });
      mkdirSync(join(tmp, 'src/pay'), { recursive: true });
      mkdirSync(join(tmp, 'src/infra'), { recursive: true });
      writeFileSync(join(tmp, 'src/infra/log.mjs'), 'export function logInfo(msg) { return msg; }\n', 'utf8');
      writeFileSync(join(tmp, 'src/order/create.mjs'), "import { chargeNow } from '../pay/charge.mjs';\nexport function createOrder() { return chargeNow(); }\n", 'utf8');
      writeFileSync(join(tmp, 'src/pay/charge.mjs'), 'export function chargeNow() { return true; }\n', 'utf8');

      mkdirSync(join(tmp, 'contracts/c-infra'), { recursive: true });
      mkdirSync(join(tmp, 'contracts/c-order'), { recursive: true });
      mkdirSync(join(tmp, 'contracts/c-pay'), { recursive: true });
      mkdirSync(join(tmp, 'contracts/c-ship'), { recursive: true });

      const mkOb = (id, scope) => ({
        id, kind: 'command', command: 'node -e "process.exit(0)"', expect: { exitCode: 0 },
        required: true, frozenHash: 'b'.repeat(64), signedBy: '业主',
        claim: 'ok', observable: 'exit 0', scope, inputClasses: ['正常'], servesSuccessCriterion: 's'
      });

      writeFileSync(join(tmp, 'contracts/c-infra/contract.json'), JSON.stringify({
        id: 'c-infra', title: '日志底座', role: 'infra', why: '通用日志', scope: ['src/infra/'], owner: '业主', provisional: true, obligations: [mkOb('ob-i', 'src/infra/')]
      }, null, 2));
      // c-order imports c-pay WITHOUT declaring dependsOn -> triggers red import (divergent_stale)!
      writeFileSync(join(tmp, 'contracts/c-order/contract.json'), JSON.stringify({
        id: 'c-order', title: '下单模块', why: '创建订单', scope: ['src/order/'], owner: '业主', provisional: true, obligations: [mkOb('ob-o', 'src/order/')]
      }, null, 2));
      writeFileSync(join(tmp, 'contracts/c-pay/contract.json'), JSON.stringify({
        id: 'c-pay', title: '支付模块', why: '扣款清结算', scope: ['src/pay/'], owner: '业主', provisional: true, obligations: [mkOb('ob-p', 'src/pay/')]
      }, null, 2));
      writeFileSync(join(tmp, 'contracts/c-ship/contract.json'), JSON.stringify({
        id: 'c-ship', title: '履约发货', why: '物流出库', scope: ['src/ship/'], owner: '业主', provisional: true, obligations: [mkOb('ob-s', 'src/ship/')]
      }, null, 2));

      mkdirSync(join(tmp, 'functions'), { recursive: true });
      writeFileSync(join(tmp, 'functions/f01-order.json'), JSON.stringify({
        id: 'f01-order', title: '客户提交订单', order: 1, after: ['f02-pay'],
        source: '业主原话：客户选好商品就能下单。', contracts: ['c-order'],
        subflows: [{ id: 'sf-order', title: '校验库存生成订单', initialStepId: 'st-order', steps: [{ id: 'st-order', title: '写入新订单', kind: 'store', anchors: ['src/order/create.mjs:createOrder'], next: [] }] }]
      }, null, 2));
      writeFileSync(join(tmp, 'functions/f02-pay.json'), JSON.stringify({
        id: 'f02-pay', title: '在线收银扣款', order: 2, after: ['f03-ship'],
        source: '业主原话：点支付立即扣款并检查死链。', contracts: ['c-pay'],
        subflows: [{
          id: 'sf-pay', title: '收银与缺失回执检查', initialStepId: 'st-pay-ok',
          steps: [
            { id: 'st-pay-ok', title: '执行实付扣款', kind: 'step', anchors: ['src/pay/charge.mjs:chargeNow'], next: ['st-pay-missing'] },
            { id: 'st-pay-missing', title: '发送短信回执', kind: 'step', anchors: ['src/pay/charge.mjs:nonExistentSmsHook'], next: [] }
          ]
        }]
      }, null, 2));
      writeFileSync(join(tmp, 'functions/f03-ship.json'), JSON.stringify({
        id: 'f03-ship', title: '仓库打包发货', order: 3, after: [],
        source: '业主原话：付款后自动推仓单发货。', contracts: ['c-ship'],
        subflows: [{ id: 'sf-ship', title: '预约快递揽收', initialStepId: 'st-ship', steps: [{ id: 'st-ship', title: '生成电子面单', kind: 'step', anchors: ['src/ship/dispatch.mjs'], next: [] }] }]
      }, null, 2));

      const atlas = buildProjectAtlas(tmp);
      const rfx = atlas.reflexion;
      expect(rfx.infraTray.count).toBe(1);
      expect(rfx.infraTray.items[0].id).toBe('c-infra');
      expect(atlas.workbench.hostSandbox.productMode).toBe(true);
      expect(atlas.workbench.hostSandbox.nodes.map((n) => n.id)).toEqual(['f01-order', 'f02-pay', 'f03-ship']);
      expect(atlas.workbench.hostSandbox.nodes.some((n) => n.id.includes('infra'))).toBe(false);

      expect(rfx.nodeStates['st-order']).toBe(REFLEXION_STATES.DIVERGENT_STALE);
      expect(rfx.nodeStates['st-pay-ok']).toBe(REFLEXION_STATES.CONVERGENT);
      expect(rfx.nodeStates['st-pay-missing']).toBe(REFLEXION_STATES.ABSENT_WIRE);
      expect(rfx.nodeStates['st-ship']).toBe(REFLEXION_STATES.PLANNED);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('eliminates parent-child duplicate subgraph titles across Louvain depths and enforces MAX_VISUAL_DEPTH = 3', () => {
    expect(MAX_VISUAL_DEPTH).toBe(3);
    const manySkillUnits = Array.from({ length: 10 }, (_, idx) => ({
      id: `unit:skill-gates-${idx}`,
      title: `门禁规则检查 ${idx + 1}`,
      sublinePath: `skill/check-g${idx}.mjs`,
      scopePaths: ['skill/'],
      contractIds: ['gate-tooling'],
      nextIds: idx < 9 ? [`unit:skill-gates-${idx + 1}`] : [],
      modules: [{ name: `check-g${idx}.mjs`, path: `skill/check-g${idx}.mjs`, state: 'ok' }]
    }));
    const tree = buildAdaptiveBusinessHierarchy(manySkillUnits, {});
    const titles = [];
    const maxDepth = collectAllSubgraphTitlesAndMaxDepth(tree, 1, titles);
    expect(maxDepth).toBeLessThanOrEqual(3);
    expect(new Set(titles).size).toBe(titles.length);
  });

  it('wires DoneGate mother repo main canvas to its 6-stage product value chain at 100% convergent with 2 infra contracts in infraTray', () => {
    if (!existsSync(join(REPO_ROOT, 'functions/f01-product-blueprint.json'))) return;
    const atlas = buildProjectAtlas(REPO_ROOT);
    const hostSb = atlas.workbench.hostSandbox;
    expect(hostSb.productMode).toBe(true);
    expect(hostSb.nodes.length).toBe(6);
    expect(hostSb.nodes[0].title).toBe('立项与产品蓝图定界');
    expect(hostSb.nodes[5].title).toBe('数字对齐与技能分发交付');
    expect(hostSb.infraTray.count).toBe(2);

    const titles = [];
    const maxDepth = collectAllSubgraphTitlesAndMaxDepth(hostSb.nodes, 1, titles);
    expect(maxDepth).toBe(3);
    expect(new Set(titles).size).toBe(titles.length);
    expect(atlas.reflexion.summaryCounts.divergent_stale).toBe(0);
    expect(atlas.reflexion.summaryCounts.absent_wire).toBe(0);
  });
});
