// L0 四级自愈源码锚点解析器、行号代码切片与 ADR 取代关系（Supersede）防失忆索引原语（<= 220 行）
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const ANCHOR_HEAL_STATUS = Object.freeze({
  EXACT: 'exact',
  HEALED_SYMBOL: 'healed_symbol',
  HEALED_CONTEXT: 'healed_context',
  BROKEN_ANCHOR: 'broken_anchor'
});

function normRelPath(raw) {
  return String(raw || '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
}

export function parseAnchorSpec(rawAnchor) {
  const raw = String(rawAnchor || '').trim();
  if (!raw) return { file: '', symbol: '', lineHint: null };
  const hashMatch = raw.match(/#L(\d+)$/i);
  const lineHint = hashMatch ? Number(hashMatch[1]) : null;
  const rest = hashMatch ? raw.slice(0, hashMatch.index) : raw;
  const colonIdx = rest.indexOf(':');
  if (colonIdx < 0) return { file: normRelPath(rest), symbol: '', lineHint };
  return { file: normRelPath(rest.slice(0, colonIdx)), symbol: rest.slice(colonIdx + 1).trim(), lineHint };
}

function buildSnippetWindow(lines, targetIdx, radius = 4) {
  const start = Math.max(0, targetIdx - radius);
  const end = Math.min(lines.length - 1, targetIdx + radius + 2);
  const out = [];
  for (let i = start; i <= end; i++) {
    const rawLine = String(lines[i] ?? '');
    const clipped = rawLine.length > 116 ? `${rawLine.slice(0, 113)}...` : rawLine;
    out.push({ no: i + 1, text: clipped, isTarget: i === targetIdx });
  }
  return out;
}

function findSymbolDeclarationLine(lines, symbol) {
  if (!symbol) return -1;
  const escaped = symbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const declRe = new RegExp(`(?:export\\s+(?:default\\s+)?)?(?:async\\s+)?(?:function|const|let|var|class)\\s+${escaped}\\b|\\b${escaped}\\s*\\(`);
  return lines.findIndex((line) => declRe.test(line));
}

function readAnchorFileLines(projectRoot, file) {
  if (!file) return null;
  const absFile = resolve(projectRoot, file);
  if (!existsSync(absFile)) return null;
  try {
    const lines = readFileSync(absFile, 'utf8').split(/\r?\n/);
    return lines.length > 0 ? lines : null;
  } catch {
    return null;
  }
}

function makeAnchorOut(raw, spec, status, idx, lines, radius) {
  if (idx < 0 || !lines) return { raw, ...spec, status, line: null, snippet: [] };
  return { raw, ...spec, status, line: idx + 1, snippet: buildSnippetWindow(lines, idx, radius) };
}

function tryExactLineMatch(spec, lines) {
  if (spec.lineHint && spec.lineHint >= 1 && spec.lineHint <= lines.length) {
    const lineText = lines[spec.lineHint - 1] || '';
    if (!spec.symbol || lineText.includes(spec.symbol)) return spec.lineHint - 1;
  }
  return !spec.symbol && !spec.lineHint ? 0 : -1;
}

export function resolveSelfHealingAnchor(projectRoot, rawAnchor, opts = {}) {
  const spec = parseAnchorSpec(rawAnchor);
  const lines = readAnchorFileLines(projectRoot, spec.file);
  if (!lines) return makeAnchorOut(rawAnchor, spec, ANCHOR_HEAL_STATUS.BROKEN_ANCHOR, -1, null, opts.radius);
  const exactIdx = tryExactLineMatch(spec, lines);
  if (exactIdx >= 0) return makeAnchorOut(rawAnchor, spec, ANCHOR_HEAL_STATUS.EXACT, exactIdx, lines, opts.radius);
  const declIdx = findSymbolDeclarationLine(lines, spec.symbol);
  if (declIdx >= 0) {
    const st = spec.lineHint ? ANCHOR_HEAL_STATUS.HEALED_SYMBOL : ANCHOR_HEAL_STATUS.EXACT;
    return makeAnchorOut(rawAnchor, spec, st, declIdx, lines, opts.radius);
  }
  const needle = spec.symbol || String(opts.contextHint || '').trim();
  const ctxIdx = needle ? lines.findIndex((l) => l.includes(needle)) : -1;
  if (ctxIdx >= 0) return makeAnchorOut(rawAnchor, spec, ANCHOR_HEAL_STATUS.HEALED_CONTEXT, ctxIdx, lines, opts.radius);
  return makeAnchorOut(rawAnchor, spec, ANCHOR_HEAL_STATUS.BROKEN_ANCHOR, -1, null, opts.radius);
}

function extractSupersedesIds(cleanSup, selfId) {
  if (!cleanSup || cleanSup.startsWith('不取代') || !/(?:取代|废止)/.test(cleanSup)) return [];
  const hits = cleanSup.match(/20\d{2}-\d{2}-\d{2}-\d{2}/g) || [];
  return [...new Set(hits.filter((hid) => hid !== selfId))];
}

function parseSingleAdrFile(decisionsDir, fileName) {
  const fullText = readFileSync(join(decisionsDir, fileName), 'utf8');
  const idMatch = fileName.match(/^(20\d{2}-\d{2}-\d{2}-\d{2})/);
  const id = idMatch ? idMatch[1] : fileName.replace(/\.md$/i, '');
  const textLines = fullText.split(/\r?\n/);
  const titleLine = textLines.find((l) => l.startsWith('# ')) || `# ${fileName}`;
  const supLine = textLines.find((l) => l.includes('取代关系')) || '';
  const cleanSup = supLine.replace(/^.*?取代关系[^：:]*[：:]\s*/, '').trim();
  return { id, file: `decisions/${fileName}`, title: titleLine.replace(/^#\s*/, '').trim(), supersedesIds: extractSupersedesIds(cleanSup, id), supersededBy: null, searchHay: fullText };
}

export function collectAdrSupersedeIndex(projectRoot) {
  const decisionsDir = join(resolve(projectRoot), 'decisions');
  if (!existsSync(decisionsDir)) return [];
  const records = readdirSync(decisionsDir).filter((f) => /^\d{4}-\d{2}-\d{2}-\d{2}.*\.md$/i.test(f)).sort().map((f) => parseSingleAdrFile(decisionsDir, f));
  const byId = new Map(records.map((r) => [r.id, r]));
  for (const rec of records) {
    for (const oldId of rec.supersedesIds) {
      const target = byId.get(oldId);
      if (target) target.supersededBy = rec.id;
    }
  }
  return records;
}

function compareScoredDecisions(a, b) {
  const supDiff = (b.rec.supersededBy ? 1 : 0) - (a.rec.supersededBy ? 1 : 0);
  if (supDiff !== 0) return supDiff;
  return b.hits - a.hits || b.rec.id.localeCompare(a.rec.id);
}

function matchNodeDecisions(adrRecords, tokens) {
  const cleanTokens = tokens.filter((t) => t && t.length >= 3);
  if (!cleanTokens.length || !adrRecords.length) return [];
  const scored = [];
  for (const rec of adrRecords) {
    const hits = cleanTokens.filter((tk) => rec.searchHay.includes(tk)).length;
    if (hits > 0) scored.push({ hits, rec });
  }
  return scored.sort(compareScoredDecisions).slice(0, 3).map(({ rec }) => ({ id: rec.id, file: rec.file, title: rec.title, supersededBy: rec.supersededBy }));
}

function pathMatchesScope(cf, sp) {
  return sp.endsWith('/') ? cf.startsWith(sp) : (cf === sp || cf.startsWith(`${sp}/`));
}

function matchImpactedBranches(branches, paths) {
  const normPaths = paths.map(normRelPath).filter(Boolean);
  if (!Array.isArray(branches) || !normPaths.length) return [];
  return branches
    .filter((br) => br && !br.isDefault && Array.isArray(br.changedFiles))
    .filter((br) => br.changedFiles.some((cf) => normPaths.some((sp) => pathMatchesScope(cf, sp))))
    .map((br) => br.name);
}

function makeXrayEntry(ctx, subTitle, ioExample, decs, anchors, branchScopes) {
  return {
    sourceQuote: ctx.fn.source || '',
    stageTitle: ctx.fn.title || ctx.fn.id,
    subflowTitle: subTitle,
    contracts: ctx.contractCards,
    decisions: decs,
    ioExample,
    codeFrames: anchors.map((a) => resolveSelfHealingAnchor(ctx.rootAbs, a)),
    impactedBranches: matchImpactedBranches(ctx.branches, branchScopes)
  };
}

function indexSingleSubflowXray(sf, ctx, out) {
  const sfAnchors = (sf.steps || []).flatMap((st) => st.anchors || []).slice(0, 2);
  const sfFiles = sfAnchors.map((a) => parseAnchorSpec(a).file);
  const sfDecs = matchNodeDecisions(ctx.adrRecords, [sf.id, ...ctx.cids, ...sfFiles]);
  const effSfDecs = sfDecs.length ? sfDecs : ctx.stageDecs;
  const fallbackAnchors = sfAnchors.length ? sfAnchors : ctx.stageRepList;
  out[sf.id] = makeXrayEntry(ctx, sf.title || sf.id, sf.ioExample || null, effSfDecs, fallbackAnchors, [...ctx.stageScopes, ...sfFiles]);
  for (const st of (sf.steps || [])) {
    const stAnchors = (st.anchors || []).slice(0, 3);
    const stFiles = stAnchors.map((a) => parseAnchorSpec(a).file).filter(Boolean);
    const stDecs = matchNodeDecisions(ctx.adrRecords, [st.id, ...stFiles, ...ctx.cids]);
    out[st.id] = makeXrayEntry(ctx, sf.title || sf.id, sf.ioExample || null, stDecs.length ? stDecs : effSfDecs, stAnchors, stFiles.length ? stFiles : ctx.stageScopes);
  }
}

function indexSingleFunctionXray(fn, rootAbs, adrRecords, contractById, branches, out) {
  const cids = Array.isArray(fn.contracts) ? fn.contracts : [];
  const contractCards = cids.map((cid) => ({ id: cid, title: contractById.get(cid)?.title || cid, why: contractById.get(cid)?.why || '', scopes: contractById.get(cid)?.scope || [] }));
  const stageScopes = [...new Set(contractCards.flatMap((c) => c.scopes).map(normRelPath).filter(Boolean))];
  const stageDecs = matchNodeDecisions(adrRecords, [fn.id, ...cids, ...stageScopes.slice(0, 4)]);
  const stageRep = stageScopes.find((s) => !s.endsWith('/')) || '';
  const stageRepList = stageRep ? [stageRep] : [];
  const ctx = { rootAbs, adrRecords, branches, fn, cids, contractCards, stageScopes, stageDecs, stageRepList };
  out[fn.id] = makeXrayEntry(ctx, '', null, stageDecs, stageRepList, stageScopes);
  for (const sf of (fn.subflows || [])) {
    indexSingleSubflowXray(sf, ctx, out);
  }
}

export function buildProductXrayIndex(projectRoot, functions = [], rawContracts = [], branches = []) {
  const rootAbs = resolve(projectRoot);
  const adrRecords = collectAdrSupersedeIndex(rootAbs);
  const contractById = new Map((rawContracts || []).map((c) => [c.id, c]));
  const out = {};
  for (const fn of (functions || [])) {
    indexSingleFunctionXray(fn, rootAbs, adrRecords, contractById, branches, out);
  }
  return out;
}
