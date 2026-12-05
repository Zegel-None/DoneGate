// Atlas 画布前端模块单文件编辑前移护栏：vm.Script 内联客户端 JS 真语法校验、五大子包归属与拼装顺序即时核对（<= 140 行）
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const NON_JS_ATLAS_BUILDERS = new Set([
  'runner/atlas/wb-style-base.mjs',
  'runner/atlas/wb-style-canvas.mjs',
  'runner/atlas/wb-dsh-style.mjs',
  'runner/atlas/wb-dom.mjs',
  'runner/atlas/render-html.mjs'
]);

function aicCompileVmSnippet(code, filename, lineOffset, label, rel, fails) {
  try {
    new vm.Script(code, { filename, lineOffset });
  } catch (err) {
    const locMatch = String(err.stack || '').match(new RegExp(`${filename.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:(\\d+)`));
    const lnTag = locMatch ? `:L${locMatch[1]}` : '';
    fails.push(`M1i ${label} (${rel}${lnTag})：${err.message}`);
  }
}

function aicCheckStringRawBlock(rel, raw, fails) {
  const re = /String\.raw`([\s\S]*?)`;/g;
  for (const m of raw.matchAll(re)) {
    const lineOffset = raw.slice(0, m.index).split(/\r?\n/).length - 1;
    aicCompileVmSnippet(m[1], `${rel}#inline-client`, lineOffset, '内联浏览器脚本 JS 语法错误', rel, fails);
  }
}

function aicDecodeJsonBodyLines(rel, bodyText, baseOffset, chunks, fails) {
  const bodyLines = bodyText.split(/\r?\n/);
  for (let i = 0; i < bodyLines.length; i++) {
    const t = bodyLines[i].trim();
    if (!t || t.startsWith('//')) {
      chunks.push('');
      continue;
    }
    const jsonStr = t.endsWith(',') ? t.slice(0, -1).trim() : t;
    if (!jsonStr.startsWith('"') || !jsonStr.endsWith('"')) continue;
    try {
      chunks.push(JSON.parse(jsonStr));
    } catch (err) {
      fails.push(`M1i 内联脚本字符串行 JSON 转义损坏 (${rel}:L${baseOffset + i + 1})：${err.message}`);
      return false;
    }
  }
  return true;
}

function aicCheckJsonLinesArrays(rel, raw, fails) {
  const arrRe = /const\s+(WB_[A-Z0-9_]+(?:_LINES|_PART\d+))\s*=\s*\[\r?\n([\s\S]*?)\r?\n\];/g;
  const chunks = [];
  let firstOffset = 0;
  for (const m of raw.matchAll(arrRe)) {
    const blockOffset = raw.slice(0, m.index).split(/\r?\n/).length;
    if (chunks.length === 0) firstOffset = blockOffset;
    if (!aicDecodeJsonBodyLines(rel, m[2], blockOffset, chunks, fails)) return;
  }
  if (chunks.length === 0) return;
  aicCompileVmSnippet(chunks.join('\n'), `${rel}#inline-lines`, firstOffset, '内联浏览器脚本数组拼装后 JS 语法错误', rel, fails);
}

function aicParseSubpackFiles(contractSrc) {
  const hits = contractSrc.match(/'runner\/atlas\/[^']+\.mjs'/g) || [];
  return new Set(hits.map((s) => s.slice(1, -1)));
}

function aicCheckRenderConcatOrder(renderSrc, subpackFiles, fails) {
  const entryRe = /path:\s*'(runner\/atlas\/[^']+\.mjs)'/g;
  let lastImportIdx = -1;
  for (const m of renderSrc.matchAll(entryRe)) {
    const relPath = m[1];
    const shortImport = `./${relPath.slice('runner/atlas/'.length)}`;
    const impIdx = renderSrc.indexOf(shortImport);
    if (impIdx < 0) {
      fails.push(`M8 工作台拼装清单引用未导入模块 (runner/atlas/render-html.mjs)：缺少 import ${shortImport}`);
    } else if (impIdx < lastImportIdx) {
      fails.push(`M8 工作台拼装顺序与顶部 import 顺序不一致 (runner/atlas/render-html.mjs)：${shortImport} 须按 WB_CONCAT_ENTRIES 同序排列`);
    } else {
      lastImportIdx = impIdx;
    }
    if (subpackFiles.size > 0 && !subpackFiles.has(relPath)) {
      fails.push(`M8 工作台拼装模块未登记至 ATLAS_SUBPACKS (${relPath})：请同步加入 runner/atlas/contract.mjs`);
    }
  }
}

function aicCheckContractDiskParity(projectRoot, subpackFiles, fails) {
  const atlasDir = join(projectRoot, 'runner/atlas');
  const diskFiles = readdirSync(atlasDir).filter((f) => f.endsWith('.mjs')).map((f) => `runner/atlas/${f}`);
  for (const df of diskFiles) {
    if (!subpackFiles.has(df)) fails.push(`M8 ATLAS_SUBPACKS 遗漏磁盘模块 (${df})`);
  }
}

export function auditAtlasInlineAndSubpack(projectRoot, rel, raw, fails) {
  if (!rel.startsWith('runner/atlas/') || !rel.endsWith('.mjs')) return;
  if (!NON_JS_ATLAS_BUILDERS.has(rel)) {
    aicCheckStringRawBlock(rel, raw, fails);
    aicCheckJsonLinesArrays(rel, raw, fails);
  }
  const contractPath = join(projectRoot, 'runner/atlas/contract.mjs');
  if (!existsSync(contractPath)) return;
  const contractSrc = rel === 'runner/atlas/contract.mjs' ? raw : readFileSync(contractPath, 'utf8');
  const subpackFiles = aicParseSubpackFiles(contractSrc);
  const companionMatch = /^runner\/atlas\/([^/]+)\/.+\.mjs$/.exec(rel);
  const subpackTarget = companionMatch ? `runner/atlas/${companionMatch[1]}.mjs` : rel;
  if (subpackFiles.size > 0 && !subpackFiles.has(subpackTarget)) {
    fails.push(`M8 画布模块漏登记子包 (${rel})：新建或改动的 runner/atlas/*.mjs 必须同步登记进 runner/atlas/contract.mjs 的 ATLAS_SUBPACKS`);
  }
  if (rel === 'runner/atlas/contract.mjs') aicCheckContractDiskParity(projectRoot, subpackFiles, fails);
  if (rel !== 'runner/atlas/render-html.mjs' && rel !== 'runner/atlas/contract.mjs') return;
  const renderPath = join(projectRoot, 'runner/atlas/render-html.mjs');
  if (!existsSync(renderPath)) return;
  const renderSrc = rel === 'runner/atlas/render-html.mjs' ? raw : readFileSync(renderPath, 'utf8');
  aicCheckRenderConcatOrder(renderSrc, subpackFiles, fails);
}
