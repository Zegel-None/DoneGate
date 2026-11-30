// Stage 47：四维代码评审（正确度/统一性/干净度/优雅度）与 zizmor@stage4 入网永久回归守卫
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { auditRepository4DWithStats } from '../skill/cognitive-complexity.mjs';
import { loadHygieneBudgets } from '../skill/commit-hygiene-metrics.mjs';
import { buildPrePushScript } from '../skill/install-hooks.mjs';
import {
  collectRelativeMarkdownLinks,
  hasText,
  parseSkillFrontmatter,
  readContractsObligationIndex,
  stripMarkdownProse
} from '../skill/io.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

describe('Stage 47: 四维深度评审（优雅/统一/干净/正确）与第 34 砖 zizmor@stage4 回归守卫', () => {
  it('正确度与供应链安全：zizmor@stage4 完成三方同源登记且 donegate-ci.yml 全量锁定 40 位 SHA 与防凭证持久化', () => {
    const reg = JSON.parse(readFileSync(join(REPO_ROOT, 'adapters.registry.json'), 'utf8'));
    const zEntry = reg.adapters.find((a) => a.id === 'zizmor@stage4');
    expect(zEntry).toBeDefined();
    expect(zEntry.entry).toBe('skill/adapters/zizmor-audit.mjs');
    expect(existsSync(join(REPO_ROOT, 'bricks', 'zizmor', 'capabilities.json'))).toBe(true);
    expect(existsSync(join(REPO_ROOT, 'tests', 'adapters', 'zizmor', 'verify.mjs'))).toBe(true);

    const ciYml = readFileSync(join(REPO_ROOT, '.github', 'workflows', 'donegate-ci.yml'), 'utf8');
    const usesLines = ciYml.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith('uses:'));
    expect(usesLines.length).toBeGreaterThanOrEqual(8);
    for (const u of usesLines) {
      expect(u, `unpinned action: ${u}`).toMatch(/^uses:\s+[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+@[0-9a-f]{40}\b/);
    }
    expect(ciYml).toContain('persist-credentials: false');

    const prePush = buildPrePushScript(REPO_ROOT);
    expect(prePush).toContain('while read -r _local_ref local_sha _remote_ref remote_sha; do');
  });

  it('统一程度：skill/io.mjs 统一承载 Markdown 与契约索引原语且 symbols-baseline 棘轮压降至 <= 1', () => {
    expect(hasText({ a: 'x' }, 'a')).toBe(true);
    expect(stripMarkdownProse('---\r\nname: a\r\n---\r\n正文```js\nx\n```')).toBe('正文');
    expect(collectRelativeMarkdownLinks('[x](card.md#top) [ext](https://a.com)')).toEqual(['card.md']);
    expect(parseSkillFrontmatter('---\nname: donegate\n---\nbody').fm.name).toBe('donegate');
    expect(typeof readContractsObligationIndex(REPO_ROOT).exists).toBe('boolean');

    const baseline = JSON.parse(readFileSync(join(REPO_ROOT, 'skill', 'symbols-baseline.json'), 'utf8'));
    expect(baseline.count).toBeLessThanOrEqual(1);
  });

  it('优雅度与干净度：全仓四维复杂度硬违例为 0，且存在 oxlint 时活跃代码与单测 0 error / 0 warning', () => {
    const budgets = loadHygieneBudgets(REPO_ROOT);
    const rep = auditRepository4DWithStats(REPO_ROOT, budgets);
    expect(rep.violations || []).toEqual([]);

    const probeOx = spawnSync('oxlint', ['--version'], { encoding: 'utf8' });
    if (probeOx.status === 0) {
      const targets = ['runner', 'skill', 'tests', ...(existsSync(join(REPO_ROOT, 'tools')) ? ['tools'] : [])];
      const ox = spawnSync('oxlint', ['--format', 'json', ...targets], { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
      const parsed = JSON.parse(ox.stdout || '{"diagnostics":[]}');
      expect(parsed.diagnostics).toEqual([]);
    }
  });
});
