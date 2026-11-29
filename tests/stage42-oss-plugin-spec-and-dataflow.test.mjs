// Adapter & Workflow Port Spec v1.2：本地自包含开源插件自动发现、跨节点端口真实数据流传递、声明式断言与内置技能合规单测
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildProjectAtlas, hydrateWorkbenchData } from '../runner/atlas/index.mjs';
import { executeDeterministicWorkflowRun } from '../runner/dsh/autopilot/index.mjs';
import { auditForge } from '../skill/check-forge-cards.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function runNode(args, cwd = REPO_ROOT) {
  return spawnSync(process.execPath, args, {
    cwd,
    env: { ...process.env, DONEGATE_HOME: REPO_ROOT },
    encoding: 'utf8'
  });
}

describe('Stage 42: Self-contained OSS brick plugins, workflow port data-flow bus & declarative observable assertions (Spec v1.2)', () => {
  it('scaffolds local plugins via new-adapter --local-plugin, passes 3-red self-test, auto-mounts in Workbench, and pipes artifacts across workflow links with declarative assertions', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'dg-s42-oss-flow-'));
    try {
      spawnSync('git', ['init'], { cwd: tmp });
      spawnSync('git', ['config', 'user.email', 'test@example.com'], { cwd: tmp });
      spawnSync('git', ['config', 'user.name', 'Test User'], { cwd: tmp });
      writeFileSync(join(tmp, '.gitignore'), '.donegate/\ndist/\n');
      writeFileSync(join(tmp, 'spec-input.json'), JSON.stringify({ components: ['auth', 'billing'], leakedTokens: 0 }, null, 2) + '\n');

      const genScaf = runNode([join(REPO_ROOT, 'skill/new-adapter.mjs'), 'sbom-lite', '--archetype', 'generator', '--local-plugin', '--root', tmp]);
      expect(genScaf.status).toBe(0);
      const audScaf = runNode([join(REPO_ROOT, 'skill/new-adapter.mjs'), 'sbom-guard', '--archetype', 'aggregator', '--local-plugin', '--root', tmp]);
      expect(audScaf.status).toBe(0);

      const verGen = runNode([join(tmp, 'workflows/bricks/sbom-lite/verify-plugin.mjs')], tmp);
      expect(verGen.status).toBe(0);
      expect(verGen.stdout).toContain('RESULT: PASS');

      writeFileSync(
        join(tmp, 'workflows/bricks/sbom-lite/adapter.mjs'),
        [
          "import { mkdirSync, writeFileSync } from 'node:fs';",
          "import { join } from 'node:path';",
          "const { runAdapter } = await import(process.env.DG_ADAPTER_SHARED_URL);",
          "runAdapter({",
          "  tool: 'sbom-lite',",
          "  mode: 'artifact',",
          "  defaultRole: 'hard',",
          "  degradedTo: '人工导出组件清单 JSON 并核对 SHA-256',",
          "  collect(ctx) {",
          "    const inFiles = ctx.readSlotFiles('in_spec', '--spec', 'spec-input.json');",
          "    const specJson = ctx.parseJsonOrFail(inFiles[0].buffer.toString('utf8'), 'spec-input');",
          "    const outRel = 'dist/sbom-out.json';",
          "    mkdirSync(join(ctx.rootDir, 'dist'), { recursive: true });",
          "    const payload = { generatedFrom: inFiles[0].path, componentCount: (specJson.components || []).length, riskCount: Number(specJson.leakedTokens || 0) };",
          "    writeFileSync(join(ctx.rootDir, outRel), JSON.stringify(payload, null, 2) + '\\n');",
          "    const produced = ctx.hashInputFiles(ctx.rootDir, [outRel], '生成清单');",
          "    const observation = { archetype: 'generator', artifactCount: produced.length, componentCount: payload.componentCount };",
          "    return {",
          "      inputs: inFiles,",
          "      extraArtifacts: [{ path: outRel, kind: 'sbom-lite-export' }],",
          "      rawJson: payload,",
          "      observation,",
          "      claimText: `sbom-lite 生成 ${outRel}（组件 ${payload.componentCount} 个）`",
          "    };",
          "  }",
          "});",
          ""
        ].join('\n')
      );

      writeFileSync(
        join(tmp, 'workflows/bricks/sbom-guard/adapter.mjs'),
        [
          "const { runAdapter } = await import(process.env.DG_ADAPTER_SHARED_URL);",
          "runAdapter({",
          "  tool: 'sbom-guard',",
          "  mode: 'artifact',",
          "  defaultRole: 'hard',",
          "  degradedTo: '人工审查上游 SBOM 清单中的风险计数',",
          "  collect(ctx) {",
          "    const upstreamFiles = ctx.readSlotFiles('in_multi');",
          "    const sbom = ctx.parseJsonOrFail(upstreamFiles[0].buffer.toString('utf8'), 'upstream-sbom');",
          "    const observation = { archetype: 'aggregator', sourceCount: upstreamFiles.length, upstreamPath: upstreamFiles[0].path, riskCount: Number(sbom.riskCount || 0) };",
          "    return {",
          "      inputs: upstreamFiles,",
          "      rawJson: observation,",
          "      observation,",
          "      claimText: `sbom-guard 消费上游 ${upstreamFiles[0].path}，检出风险 ${observation.riskCount} 项`",
          "    };",
          "  }",
          "});",
          ""
        ].join('\n')
      );
      const guardCapPath = join(tmp, 'workflows/bricks/sbom-guard/capabilities.json');
      const guardCap = JSON.parse(readFileSync(guardCapPath, 'utf8'));
      guardCap.observables = [
        { id: 'sourceCount', from: 'sourceCount', kind: 'count', assertableAs: ['min'], assert: { op: 'min', value: 1 }, wired: false, reason: '至少收到 1 份上游工件' },
        { id: 'riskCount', from: 'riskCount', kind: 'count', assertableAs: ['zero'], assert: { op: 'zero' }, wired: false, reason: '声明式要求上游风险数为 0' }
      ];
      writeFileSync(guardCapPath, JSON.stringify(guardCap, null, 2) + '\n');

      spawnSync('git', ['add', '-A'], { cwd: tmp });
      spawnSync('git', ['commit', '-m', 'chore: add two self-contained local oss plugins'], { cwd: tmp });

      const baseAtlas = buildProjectAtlas(tmp);
      const wb = hydrateWorkbenchData(tmp, baseAtlas);
      const tplIds = wb.registeredTemplates.map((t) => t.tplId);
      expect(tplIds).toContain('tpl-adp-sbom-lite');
      expect(tplIds).toContain('tpl-adp-sbom-guard');

      const pack = {
        id: 'pack-oss-chain',
        name: '开源自适配双节点串联验收流',
        nodes: [
          {
            id: 'n-gen',
            tplId: 'tpl-adp-sbom-lite',
            title: 'SBOM 提取生成',
            inputs: [{ id: 'in_spec', name: '规格输入', type: 'SPEC' }],
            outputs: [{ id: 'out_art', name: 'SBOM 工件', type: 'ARTIFACT' }]
          },
          {
            id: 'n-guard',
            tplId: 'tpl-adp-sbom-guard',
            title: 'SBOM 风险守卫',
            inputs: [{ id: 'in_multi', name: '上游 SBOM', type: 'ARTIFACT' }],
            outputs: [{ id: 'out_sig', name: '判定码', type: 'SIGNAL' }]
          }
        ],
        links: [
          { id: 'lk-1', fromNode: 'n-gen', fromSlot: 'out_art', toNode: 'n-guard', toSlot: 'in_multi', type: 'ARTIFACT' }
        ]
      };

      const passRun = await executeDeterministicWorkflowRun(tmp, { ticketId: 'run-clean' }, pack, { enforceDeps: false });
      expect(passRun.ok).toBe(true);
      expect(passRun.exitCode).toBe(0);
      expect(existsSync(join(tmp, 'dist/sbom-out.json'))).toBe(true);

      writeFileSync(join(tmp, 'spec-input.json'), JSON.stringify({ components: ['auth'], leakedTokens: 2 }, null, 2) + '\n');
      spawnSync('git', ['commit', '-am', 'test: inject 2 leaked tokens'], { cwd: tmp });

      const failRun = await executeDeterministicWorkflowRun(tmp, { ticketId: 'run-risky' }, pack, { enforceDeps: false });
      expect(failRun.ok).toBe(false);
      expect(failRun.exitCode).toBe(1);
      expect(failRun.failedNodes.some((n) => n.nodeId === 'n-guard' && n.humanReason.includes('riskCount=2'))).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('keeps built-in donegate-forge skill 100% compliant with check-forge-cards & check-skills gates', () => {
    const forgeDir = join(REPO_ROOT, 'donegate-forge');
    if (!existsSync(forgeDir)) return;
    const audit = auditForge(forgeDir);
    expect(audit.fails).toEqual([]);
    expect(audit.cards).toBe(6);
  });
});
