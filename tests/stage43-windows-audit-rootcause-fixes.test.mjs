// Stage 43：Windows 11 真机实测六项实锤问题回归单测（锁文件豁免保语法、AI 中文代签拦截、哈希链防截断/防清空、Storybook 启动器与空 version.txt 防误判）
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { appendChainEntry, readAndVerifyChain, verifyFreezeImplementRun } from '../runner/core/chain.mjs';
import { isSelfWriterIdentity } from '../runner/core/project-loader.mjs';
import { scanSharedPoolDiskInventory, writeSharedPoolLaunchers, writeStandaloneDepsCli } from '../runner/dsh/deps/shared-pool-installer.mjs';
import { lintEditedFiles } from '../skill/lint-edit.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RM_OPTS = { recursive: true, force: true, maxRetries: 5, retryDelay: 100 };

describe('Stage 43: Windows live-audit 6 root-cause fixes (true-purpose verification)', () => {
  it('A-3: exempts 4000-line valid package-lock.json from C1 line cap while still catching corrupted JSON syntax', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'dg-s43-lock-'));
    try {
      const entries = {};
      for (let i = 0; i < 820; i++) {
        entries[`node_modules/pkg-${i}`] = {
          version: '1.0.0',
          resolved: `https://registry.npmjs.org/pkg-${i}/-/pkg-${i}-1.0.0.tgz`,
          integrity: 'sha512-stub'
        };
      }
      const validLock = JSON.stringify({ name: 'demo', lockfileVersion: 3, packages: entries }, null, 2) + '\n';
      expect(validLock.split('\n').length).toBeGreaterThan(3500);
      writeFileSync(join(tmp, 'package-lock.json'), validLock, 'utf8');

      const okRes = lintEditedFiles(tmp, ['package-lock.json']);
      expect(okRes.exitCode).toBe(0);
      expect(okRes.fails).toEqual([]);

      writeFileSync(join(tmp, 'package-lock.json'), '{\n<<<<<<< HEAD\n"broken": true\n', 'utf8');
      const badRes = lintEditedFiles(tmp, ['package-lock.json']);
      expect(badRes.exitCode).toBe(1);
      expect(badRes.fails.some((f) => f.includes('M5 JSON 语法损坏'))).toBe(true);
    } finally {
      rmSync(tmp, RM_OPTS);
    }
  });

  it('A-1/A-2/A-5: configures vitest.config.mjs with win32 worker cap & retry-hardened temp cleanup', () => {
    const cfgRaw = readFileSync(join(REPO_ROOT, 'vitest.config.mjs'), 'utf8');
    expect(cfgRaw).toContain('maxWorkers');
    expect(cfgRaw).toContain('90000');
    const s18Raw = readFileSync(join(REPO_ROOT, 'tests/stage18-cockpit-nav-eval.test.mjs'), 'utf8');
    expect(s18Raw).toContain('maxRetries: 5');
  });

  it('B-1: blocks Chinese & mixed AI/bot signer names (AI代理 / 助手 / 机器人 / 智能体 / 大模型) while allowing real human names', () => {
    const blocked = [
      'AI', 'Claude', 'DeepSeek', 'GPT', 'agent', 'bot',
      '写方自己', '本轮写方', 'AI代理', 'AI助手', '助手', '机器人', '智能体', '大模型', '子代理', '自动代签', 'DeepSeek助手'
    ];
    for (const name of blocked) {
      expect(isSelfWriterIdentity(name), `should block "${name}"`).toBe(true);
    }

    const allowedHumans = ['张三', '店主', '业主', 'Zegel-None', 'Claire', 'Aidan', '王工'];
    for (const human of allowedHumans) {
      expect(isSelfWriterIdentity(human), `should allow "${human}"`).toBe(false);
    }
  });

  it('B-2 & B-4: detects chain.jsonl tail truncation, single check-record deletion, 0-byte emptying, and file removal', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'dg-s43-chain-'));
    try {
      // Fresh empty directory before any append is valid
      expect(readAndVerifyChain(tmp).ok).toBe(true);

      const f1 = appendChainEntry(tmp, { kind: 'freeze', contractId: 'c-auth', signedBy: '业主' });
      const c2 = appendChainEntry(tmp, { kind: 'check', contractId: 'c-auth', result: 'pass' });
      expect(f1.ok).toBe(true);
      expect(c2.entry.seq).toBe(2);
      expect(readAndVerifyChain(tmp).ok).toBe(true);
      expect(verifyFreezeImplementRun(tmp, 'c-auth', null).ok).toBe(true);

      const chainPath = join(tmp, '.donegate', 'chain.jsonl');
      const fullLines = readFileSync(chainPath, 'utf8').trim().split('\n');
      expect(fullLines.length).toBe(2);

      // 1) Truncate tail check record (keep only line 1 freeze) -> BOTH readAndVerifyChain and verifyFreezeImplementRun fail with exitCode 2!
      writeFileSync(chainPath, fullLines[0] + '\n', 'utf8');
      const truncRes = readAndVerifyChain(tmp);
      expect(truncRes.ok).toBe(false);
      expect(truncRes.exitCode).toBe(2);
      expect(truncRes.reason).toContain('截断');
      expect(verifyFreezeImplementRun(tmp, 'c-auth', null).ok).toBe(false);

      // 2) Empty chain.jsonl to 0 bytes -> fails with exitCode 2!
      writeFileSync(chainPath, '', 'utf8');
      const emptyRes = readAndVerifyChain(tmp);
      expect(emptyRes.ok).toBe(false);
      expect(emptyRes.exitCode).toBe(2);

      // 3) Delete chain.jsonl file completely -> fails with exitCode 2!
      rmSync(chainPath, { force: true });
      const delRes = readAndVerifyChain(tmp);
      expect(delRes.ok).toBe(false);
      expect(delRes.exitCode).toBe(2);
    } finally {
      rmSync(tmp, RM_OPTS);
    }
  });

  it('C-3 & C-4: rejects empty repos/typos/version.txt, isolates NPM_CONFIG_CACHE, and resolves storybook --version/--help cleanly from cell package.json', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'dg-s43-pool-'));
    try {
      // C-3: Empty version.txt must NOT mark repo ready; non-empty version.txt is ready
      const typosRepo = join(tmp, 'workflows/.deps/_shared/repos/typos');
      const gradleRepo = join(tmp, 'workflows/.deps/_shared/repos/gradle');
      const binDir = join(tmp, 'workflows/.deps/_shared/.bin');
      mkdirSync(typosRepo, { recursive: true });
      mkdirSync(gradleRepo, { recursive: true });
      mkdirSync(binDir, { recursive: true });
      writeFileSync(join(typosRepo, 'version.txt'), '   \n', 'utf8');
      writeFileSync(join(gradleRepo, 'version.txt'), '8.10.2\n', 'utf8');
      writeFileSync(join(binDir, 'typos.bat'), '@echo off\r\n', 'ascii');
      writeFileSync(join(binDir, 'gradle.bat'), '@echo off\r\n', 'ascii');
      writeFileSync(join(binDir, 'typos'), '#!/bin/sh\n', 'utf8');
      writeFileSync(join(binDir, 'gradle'), '#!/bin/sh\n', 'utf8');

      const inv = scanSharedPoolDiskInventory(tmp, 'linux');
      expect(inv.lookup(['typos'])?.relRepo || '').toBe('');
      expect(inv.lookup(['gradle'])?.relRepo).toBe('workflows/.deps/_shared/repos/gradle');

      // C-4: Mock storybook npm-cell whose raw .bin/storybook exits 1 on --version & --help (exact Storybook wrapper quirk)
      const cellDir = join(tmp, 'workflows/.deps/_shared/npm-cells/storybook');
      const cellBinDir = join(cellDir, 'node_modules/.bin');
      const sbPkgDir = join(cellDir, 'node_modules/storybook');
      mkdirSync(cellBinDir, { recursive: true });
      mkdirSync(sbPkgDir, { recursive: true });
      writeFileSync(join(cellDir, 'package.json'), JSON.stringify({ name: 'dg-cell-storybook', dependencies: { storybook: '8.4.7' } }) + '\n');
      writeFileSync(join(sbPkgDir, 'package.json'), JSON.stringify({ name: 'storybook', version: '8.4.7' }) + '\n');
      const rawBin = join(cellBinDir, 'storybook');
      writeFileSync(rawBin, '#!/bin/sh\nif [ "$1" = "check-cache" ]; then printf "%s" "$NPM_CONFIG_CACHE"; exit 0; fi\nexit 1\n', 'utf8');
      chmodSync(rawBin, 0o755);

      const launchers = writeSharedPoolLaunchers(tmp, { id: 'storybook', binName: 'storybook', kind: 'npm-cli', npmCellId: 'storybook' });
      expect(existsSync(launchers.batPath)).toBe(true);
      const batText = readFileSync(launchers.batPath, 'utf8');
      expect(batText).toContain('NPM_CONFIG_CACHE');

      // Also verify standalone dg-deps-cli.mjs source carries the exact same NPM_CONFIG_CACHE isolation & fallback
      const cliOut = writeStandaloneDepsCli(tmp);
      expect(readFileSync(cliOut.cliPath, 'utf8')).toContain('NPM_CONFIG_CACHE');

      if (process.platform !== 'win32') {
        const verRun = spawnSync(launchers.posixPath, ['--version'], { encoding: 'utf8' });
        expect(verRun.status).toBe(0);
        expect(verRun.stdout).toContain('8.4.7');

        const helpRun = spawnSync(launchers.posixPath, ['--help'], { encoding: 'utf8' });
        expect(helpRun.status).toBe(0);
        expect(helpRun.stdout).toContain('Usage: storybook');

        const cacheRun = spawnSync(launchers.posixPath, ['check-cache'], { encoding: 'utf8' });
        expect(cacheRun.status).toBe(0);
        expect(cacheRun.stdout).toContain('.npm-cache');

        // Honest failure when underlying package.json is removed ("损坏必红")
        rmSync(sbPkgDir, RM_OPTS);
        const brokenRun = spawnSync(launchers.posixPath, ['--version'], { encoding: 'utf8' });
        expect(brokenRun.status).not.toBe(0);
      }
    } finally {
      rmSync(tmp, RM_OPTS);
    }
  });
});
