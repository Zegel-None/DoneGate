// Stage 51 单测：lint-edit flexible-patch-batch / atlas-inline-check / remediation 单元测试
import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { executeFlexiblePatchBatch } from '../skill/lint-edit/flexible-patch-batch.mjs';
import {
  applyFlexibleReplacement,
  enrichPatchFailureDiagnostics,
  formatPatchFailureDetail
} from '../skill/lint-edit/flexible-patch.mjs';
import { auditAtlasInlineAndSubpack } from '../skill/lint-edit/atlas-inline-check.mjs';
import {
  attachFixHints,
  resolveLintFixHint,
  scanWebDomInjectionHazards
} from '../skill/lint-edit/remediation.mjs';

const tempDirs = [];

function makeTempDir(prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop(), { recursive: true, force: true });
  }
});

describe('Stage 51 · skill/lint-edit/flexible-patch-batch.mjs', () => {
  const diagFns = { enrichPatchFailureDiagnostics, formatPatchFailureDetail };

  it('rejects empty batch, malformed items, missing files, and path escapes', () => {
    const root = makeTempDir('dg-s51-fpb-err-');
    writeFileSync(join(root, 'a.mjs'), 'export const a = 1;\n', 'utf8');

    const emptyJson = executeFlexiblePatchBatch(root, [], { json: true }, applyFlexibleReplacement, diagFns);
    expect(emptyJson.exitCode).toBe(3);
    expect(JSON.parse(emptyJson.stdout).message).toContain('不能为空数组');

    const badItem = executeFlexiblePatchBatch(root, [{ file: 'a.mjs', oldText: '1' }], {}, applyFlexibleReplacement, diagFns);
    expect(badItem.exitCode).toBe(3);
    expect(badItem.stderr).toContain('缺少合法 file/oldText/newText');

    const missingFile = executeFlexiblePatchBatch(root, [{ file: 'missing.mjs', oldText: 'a', newText: 'b' }], {}, applyFlexibleReplacement, diagFns);
    expect(missingFile.exitCode).toBe(3);
    expect(missingFile.stderr).toContain('不存在或越出仓库根目录');

    const escaped = executeFlexiblePatchBatch(root, [{ file: '../outside.mjs', oldText: 'a', newText: 'b' }], {}, applyFlexibleReplacement, diagFns);
    expect(escaped.exitCode).toBe(3);
    expect(escaped.stderr).toContain('越出仓库根目录');
  });

  it('rolls back atomically with zero disk writes when any later patch fails', () => {
    const root = makeTempDir('dg-s51-fpb-atom-');
    const aPath = join(root, 'a.mjs');
    const bPath = join(root, 'b.mjs');
    const aOrig = 'export const alpha = 1;\n';
    const bOrig = 'export const beta = 2;\nexport const beta2 = 2;\n';
    writeFileSync(aPath, aOrig, 'utf8');
    writeFileSync(bPath, bOrig, 'utf8');

    let lintCalled = false;
    const res = executeFlexiblePatchBatch(root, [
      { file: 'a.mjs', oldText: 'alpha = 1', newText: 'alpha = 10' },
      { file: 'b.mjs', oldText: 'nonexistentSymbol', newText: 'replaced' }
    ], {
      runLint: () => {
        lintCalled = true;
        return { exitCode: 0, fails: [] };
      }
    }, applyFlexibleReplacement, diagFns);

    expect(res.exitCode).toBe(1);
    expect(res.report.ok).toBe(false);
    expect(res.report.patchIndex).toBe(1);
    expect(res.report.reasonCode).toBe('NOT_FOUND');
    expect(res.stderr).toContain('磁盘文件零改动');
    expect(readFileSync(aPath, 'utf8')).toBe(aOrig);
    expect(readFileSync(bPath, 'utf8')).toBe(bOrig);
    expect(lintCalled).toBe(false);
  });

  it('supports dry-run sequential accumulation and live write with post-lint pass/fail propagation', () => {
    const root = makeTempDir('dg-s51-fpb-ok-');
    const aPath = join(root, 'a.mjs');
    const bPath = join(root, 'b.mjs');
    writeFileSync(aPath, 'export const a = 1;\nexport const b = 2;\n', 'utf8');
    writeFileSync(bPath, 'export const c = 3;\n', 'utf8');

    let lintRuns = 0;
    const dryRes = executeFlexiblePatchBatch(root, [
      { file: 'a.mjs', oldText: 'a = 1', newText: 'a = 10' },
      { file: 'a.mjs', oldText: 'b = 2', newText: 'b = 20\nexport const extra = 30;' }
    ], {
      dryRun: true,
      runLint: () => {
        lintRuns += 1;
        return { exitCode: 0, fails: [] };
      }
    }, applyFlexibleReplacement, diagFns);

    expect(dryRes.exitCode).toBe(0);
    expect(dryRes.report.dryRun).toBe(true);
    expect(dryRes.report.batchCount).toBe(2);
    expect(dryRes.report.fileDeltas).toEqual([{ file: 'a.mjs', beforeLines: 2, afterLines: 3, lineDelta: 1 }]);
    expect(dryRes.stdout).toContain('(dry-run)');
    expect(readFileSync(aPath, 'utf8')).toBe('export const a = 1;\nexport const b = 2;\n');
    expect(lintRuns).toBe(0);

    const failLintRes = executeFlexiblePatchBatch(root, [
      { file: 'a.mjs', oldText: 'a = 1', newText: 'a = 10' },
      { file: 'b.mjs', oldText: 'c = 3', newText: 'c = 30' }
    ], {
      runLint: (_r, touched) => {
        expect(touched).toEqual(['a.mjs', 'b.mjs']);
        return { exitCode: 1, fails: ['C3:todo detected'] };
      }
    }, applyFlexibleReplacement, diagFns);

    expect(failLintRes.exitCode).toBe(1);
    expect(failLintRes.stderr).toContain('检出 1 项问题');
    expect(failLintRes.stdout).toContain('C3:todo detected');
    expect(readFileSync(aPath, 'utf8')).toContain('a = 10');
    expect(readFileSync(bPath, 'utf8')).toContain('c = 30');

    const jsonOk = executeFlexiblePatchBatch(root, [
      { file: 'b.mjs', oldText: 'c = 30', newText: 'c = 31' }
    ], {
      json: true,
      runLint: () => ({ exitCode: 0, fails: [] })
    }, applyFlexibleReplacement, diagFns);
    expect(jsonOk.exitCode).toBe(0);
    expect(JSON.parse(jsonOk.stdout).touchedFiles).toEqual(['b.mjs']);
  });
});

describe('Stage 51 · skill/lint-edit/atlas-inline-check.mjs', () => {
  it('detects VM syntax errors in String.raw and WB_*_LINES JSON arrays while skipping non-JS builders', () => {
    const root = makeTempDir('dg-s51-aic-vm-');
    mkdirSync(join(root, 'runner', 'atlas'), { recursive: true });
    writeFileSync(join(root, 'runner', 'atlas', 'contract.mjs'), [
      'export const ATLAS_SUBPACKS = Object.freeze({',
      "  core: ['runner/atlas/wb-bad.mjs', 'runner/atlas/wb-lines.mjs', 'runner/atlas/wb-dom.mjs']",
      '});'
    ].join('\n'), 'utf8');

    const badRaw = [
      'export const JS = String.raw`',
      'function broken(( {',
      '  return 1;',
      '}',
      '`;'
    ].join('\n');
    const badRawFails = [];
    auditAtlasInlineAndSubpack(root, 'runner/atlas/wb-bad.mjs', badRaw, badRawFails);
    expect(badRawFails.some((f) => f.includes('M1i 内联浏览器脚本 JS 语法错误'))).toBe(true);

    const badJsonLine = [
      'const WB_TEST_LINES = [',
      '  "const x = 1;",',
      '  "bad-unescaped-quote"',
      '];'
    ].join('\n').replace('"bad-unescaped-quote"', '"bad "quote"');
    const jsonLineFails = [];
    auditAtlasInlineAndSubpack(root, 'runner/atlas/wb-lines.mjs', badJsonLine, jsonLineFails);
    expect(jsonLineFails.some((f) => f.includes('JSON 转义损坏'))).toBe(true);

    const badArrayJs = [
      'const WB_TEST_LINES = [',
      '  "function broken(( {"',
      '];'
    ].join('\n');
    const arrayJsFails = [];
    auditAtlasInlineAndSubpack(root, 'runner/atlas/wb-lines.mjs', badArrayJs, arrayJsFails);
    expect(arrayJsFails.some((f) => f.includes('数组拼装后 JS 语法错误'))).toBe(true);

    const nonJsFails = [];
    auditAtlasInlineAndSubpack(root, 'runner/atlas/wb-dom.mjs', 'export const HTML = String.raw`<div broken((>`;', nonJsFails);
    expect(nonJsFails).toEqual([]);

    const outsideFails = [];
    auditAtlasInlineAndSubpack(root, 'runner/core/other.mjs', badRaw, outsideFails);
    expect(outsideFails).toEqual([]);
  });

  it('supports companion <stem>/*.mjs subpack inheritance and audits contract disk parity + render-html concat order', () => {
    const root = makeTempDir('dg-s51-aic-sub-');
    mkdirSync(join(root, 'runner', 'atlas', 'ui-shell'), { recursive: true });
    mkdirSync(join(root, 'runner', 'atlas', 'unregistered'), { recursive: true });

    const contractSrc = [
      'export const ATLAS_SUBPACKS = Object.freeze({',
      "  shell: ['runner/atlas/ui-shell.mjs', 'runner/atlas/wb-a.mjs', 'runner/atlas/wb-b.mjs']",
      '});'
    ].join('\n');
    writeFileSync(join(root, 'runner', 'atlas', 'contract.mjs'), contractSrc, 'utf8');
    writeFileSync(join(root, 'runner', 'atlas', 'ui-shell.mjs'), 'export const ok = 1;\n', 'utf8');
    writeFileSync(join(root, 'runner', 'atlas', 'wb-a.mjs'), 'export const a = 1;\n', 'utf8');
    writeFileSync(join(root, 'runner', 'atlas', 'wb-b.mjs'), 'export const b = 1;\n', 'utf8');
    writeFileSync(join(root, 'runner', 'atlas', 'extra-unregistered.mjs'), 'export const e = 1;\n', 'utf8');

    const companionOkFails = [];
    auditAtlasInlineAndSubpack(root, 'runner/atlas/ui-shell/panel.mjs', 'export const panel = 1;\n', companionOkFails);
    expect(companionOkFails).toEqual([]);

    const companionMissingFails = [];
    auditAtlasInlineAndSubpack(root, 'runner/atlas/unregistered/part.mjs', 'export const p = 1;\n', companionMissingFails);
    expect(companionMissingFails.some((f) => f.includes('M8 画布模块漏登记子包'))).toBe(true);

    const renderBadSrc = [
      "import { b } from './wb-b.mjs';",
      "import { a } from './wb-a.mjs';",
      'const WB_CONCAT_ENTRIES = [',
      "  { path: 'runner/atlas/wb-a.mjs' },",
      "  { path: 'runner/atlas/wb-b.mjs' },",
      "  { path: 'runner/atlas/wb-missing.mjs' }",
      '];'
    ].join('\n');
    writeFileSync(join(root, 'runner', 'atlas', 'render-html.mjs'), renderBadSrc, 'utf8');

    const contractAuditFails = [];
    auditAtlasInlineAndSubpack(root, 'runner/atlas/contract.mjs', contractSrc, contractAuditFails);
    expect(contractAuditFails.some((f) => f.includes('ATLAS_SUBPACKS 遗漏磁盘模块 (runner/atlas/extra-unregistered.mjs)'))).toBe(true);
    expect(contractAuditFails.some((f) => f.includes('ATLAS_SUBPACKS 遗漏磁盘模块 (runner/atlas/render-html.mjs)'))).toBe(true);
    expect(contractAuditFails.some((f) => f.includes('拼装顺序与顶部 import 顺序不一致'))).toBe(true);
    expect(contractAuditFails.some((f) => f.includes('缺少 import ./wb-missing.mjs'))).toBe(true);
    expect(contractAuditFails.some((f) => f.includes('未登记至 ATLAS_SUBPACKS (runner/atlas/wb-missing.mjs)'))).toBe(true);
  });
});

describe('Stage 51 · skill/lint-edit/remediation.mjs', () => {
  it('detects dynamic DOM XSS hazards while allowing static literals, sanitizers, comments, and dg-allow', () => {
    expect(scanWebDomInjectionHazards('el.innerHTML = userInput;', 'script.py')).toEqual([]);

    const src = [
      '// el.innerHTML = ignoredComment;',
      '/* multi-line block',
      '   el.outerHTML = ignoredInBlock; */',
      "el.innerHTML = '';",
      "el.innerHTML = '<span>static</span>';",
      'el.innerHTML = DOMPurify.sanitize(untrusted);',
      'el.innerHTML = trustedHtml; // dg-allow: sanitized upstream',
      'el.innerHTML = rawInput;',
      "el.innerHTML += '<span>append</span>';",
      "el.innerHTML = '<img onerror=alert(1)>';",
      'el.outerHTML = dynamicHtml;',
      'document.write(userContent);',
      'const jsxSafe = <div dangerouslySetInnerHTML={{ __html: sanitizeHtml(v) }} />;',
      'const jsxBad = <div dangerouslySetInnerHTML={{ __html: rawHtml }} />;'
    ].join('\n');

    const hazards = scanWebDomInjectionHazards(src, 'src\\ui\\card.jsx');
    expect(hazards).toHaveLength(6);
    expect(hazards.map((h) => h.sink)).toEqual([
      'innerHTML',
      'innerHTML',
      'innerHTML',
      'outerHTML',
      'document.write',
      'dangerouslySetInnerHTML'
    ]);
    expect(hazards[0]).toMatchObject({ ruleId: 'C3:xss', cweId: 'CWE-79', file: 'src/ui/card.jsx', line: 8 });
  });

  it('resolves lint remediation hints and attaches deduplicated DOM XSS hints', () => {
    expect(resolveLintFixHint('C4g 单行多语句')).toContain('标准多行');
    expect(resolveLintFixHint('C1d 认知复杂度超标')).toContain('卫语句');
    expect(resolveLintFixHint('M6 核心子模块超行数硬顶')).toContain('伴生子模块');
    expect(resolveLintFixHint('适配器超90行')).toContain('runAdapter');
    expect(resolveLintFixHint('WB_APP_FNS 漏挂载')).toContain('WB_*_FNS');
    expect(resolveLintFixHint('术语漂移')).toContain('dg-term-allow');
    expect(resolveLintFixHint('C3:todo')).toContain('TODO');
    expect(resolveLintFixHint('C3:empty-catch')).toContain('void err');
    expect(resolveLintFixHint('C3:elide')).toContain('省略占位');
    expect(resolveLintFixHint('C2:skip-only')).toContain('.skip/.only/.todo');
    expect(resolveLintFixHint('C4 禁止机械按字母')).toContain('-part1.mjs');
    expect(resolveLintFixHint('M7 文件头')).toContain('校准为当前真实值');
    expect(resolveLintFixHint('C3:boolean-sort')).toContain('localeCompare');
    expect(resolveLintFixHint('C4d 决策记录')).toContain('五段式');
    expect(resolveLintFixHint('契约归属提示')).toContain('scope[]');
    expect(resolveLintFixHint('M1 语法错误')).toContain('donegate lint-edit');
    expect(resolveLintFixHint('box.outerHTML = userVal;')).toContain('replaceWith');
    expect(resolveLintFixHint('completely unrecognized diagnostic')).toBe('');

    const sourceText = 'panel.innerHTML = userInput;\n';
    const precomputed = scanWebDomInjectionHazards(sourceText, 'ui.js')[0].message;
    const attached = attachFixHints(['C4g 压行', precomputed], { sourceText, filePath: 'ui.js' });
    expect(attached).toHaveLength(2);
    expect(attached[0].fixHint).toContain('标准多行');
    expect(attached[1].message).toBe(precomputed);

    const attachedAppended = attachFixHints(['C4g 压行'], { sourceText, filePath: 'ui.js' });
    expect(attachedAppended).toHaveLength(2);
    expect(attachedAppended[1]).toMatchObject({ sink: 'innerHTML', line: 1, cweId: 'CWE-79' });
  });
});
