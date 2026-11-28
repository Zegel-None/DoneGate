// 二轮自举根因修复批次 A：驾驶舱产品流 100% 模块零盲区同构、patch-edit 歧义/近邻自愈诊断与公开包单测自动发现单测
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { dispatchCommand } from '../runner/donegate.mjs';
import { executeFlexibleFilePatch } from '../skill/lint-edit/flexible-patch.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

describe('Stage 40: Cockpit 100% module completeness, patch-edit ACI disambiguation & auto test discovery', () => {
  it('surfaces enclosing function names & +/-2 context lines on AMBIGUOUS_MATCH and near-miss hints on NOT_FOUND in both single and batch modes', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'dg-s40-patch-aci-'));
    try {
      const sampleSrc = [
        'export function renderWorkshopCard(node, pal) {',
        '  const wPx = node.w || 252;',
        '  const tintCardCss = pal.rgb ? pal.rgb : "";',
        '  const wsStyle = `left:${node.x}px;${tintCardCss}`;',
        '  return wsStyle;',
        '}',
        '',
        'export function renderSandboxCard(node, x, pal) {',
        '  const wPx = node.w || 252;',
        '  const tintCardCss = pal.rgb ? pal.rgb : "";',
        '  const sbStyle = `left:${x}px;${tintCardCss}`;',
        '  return sbStyle;',
        '}'
      ].join('\n');
      writeFileSync(join(tmp, 'cards.mjs'), sampleSrc, 'utf8');

      // 1) Batch --spec AMBIGUOUS_MATCH includes both line numbers, function names, and disambiguating wsStyle vs sbStyle lines!
      const ambBatch = executeFlexibleFilePatch(tmp, {
        patches: [
          {
            file: 'cards.mjs',
            oldString: '  const tintCardCss = pal.rgb ? pal.rgb : "";',
            newString: '  const tintCardCss = "updated";'
          }
        ]
      });
      expect(ambBatch.exitCode).toBe(1);
      expect(ambBatch.stderr).toContain('AMBIGUOUS_MATCH');
      expect(ambBatch.stderr).toContain('renderWorkshopCard');
      expect(ambBatch.stderr).toContain('renderSandboxCard');
      expect(ambBatch.stderr).toContain('wsStyle');
      expect(ambBatch.stderr).toContain('sbStyle');

      // 2) NOT_FOUND surfaces closest near-miss line number and actual source line!
      const missRes = executeFlexibleFilePatch(tmp, {
        file: 'cards.mjs',
        oldText: '  const sbStyle = `left:${x}px;${wrongVarName}`;',
        newText: '  const sbStyle = "fixed";'
      });
      expect(missRes.exitCode).toBe(1);
      expect(missRes.stderr).toContain('NOT_FOUND');
      expect(missRes.stderr).toContain('L11');
      expect(missRes.stderr).toContain('sbStyle');
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('restores 100% zero-blindspot module coverage in donegate zoom 03 (including runner/donegate.mjs) and exposes infra domain when functions/ is active', () => {
    const dom03 = dispatchCommand(['zoom', '03'], REPO_ROOT);
    expect(dom03.exitCode).toBe(0);
    if (existsSync(join(REPO_ROOT, 'functions'))) {
      expect(dom03.stdout).toContain('runner/donegate.mjs');
      expect(dom03.stdout).toContain('伴生受辖源码');
      const dom07 = dispatchCommand(['zoom', '07'], REPO_ROOT);
      expect(dom07.exitCode).toBe(0);
      expect(dom07.stdout).toContain('shared-primitives');
    } else {
      expect(dom03.stdout).toContain('runner/donegate.mjs');
    }
  });

  it('auto-discovers newly added tests/*.test.mjs in build-public without requiring manual edits to skill/build-public.mjs', async () => {
    const builderPath = join(REPO_ROOT, 'skill', 'build-public.mjs');
    if (!existsSync(builderPath)) return;
    const { resolvePublicPayload } = await import(builderPath);
    const tmp = mkdtempSync(join(tmpdir(), 'dg-s40-autodisc-'));
    try {
      mkdirSync(join(tmp, 'tests'), { recursive: true });
      writeFileSync(join(tmp, 'tests/auto-discovered-feature.test.mjs'), '// 自动发现新特性回归单测\nexport const ok = true;\n');
      writeFileSync(join(tmp, 'tests/secret-internal.test.mjs'), '// @dg-private-only\nexport const priv = true;\n');
      const resolved = resolvePublicPayload(tmp, [['VERSION', '版本号']]);
      const paths = resolved.map(([p]) => p);
      expect(paths).toContain('tests/auto-discovered-feature.test.mjs');
      expect(paths).not.toContain('tests/secret-internal.test.mjs');
      const entry = resolved.find(([p]) => p === 'tests/auto-discovered-feature.test.mjs');
      expect(entry?.[1]).toBe('自动发现新特性回归单测');
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
