// L0 五阶纯机械进度阶梯（0/15/30/70/85/100%）、保分母向下取整汇总与版本化封签账本原语（<= 350 行）
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { materialFingerprintOf, sha256 } from '../../skill/hash.mjs';
import { readJsonStrict } from '../../skill/io.mjs';
import { isInfraContract } from './product-flow-schema.mjs';

export const PROGRESS_RUNGS = Object.freeze({
  BLOCKED: 0,
  PLANNED: 0,
  DECLARED: 15,
  WIRED: 30,
  STALE: 30,
  VERIFIED: 70,
  HARDENED: 85,
  SEALED: 100
});

export const WORST_STATUS_SEVERITY = Object.freeze({
  BLOCKED: 5,
  STALE: 4,
  BROKEN_WIRE: 3,
  PLANNED: 2,
  DECLARED: 2,
  WIRED: 2,
  VERIFIED: 1,
  HARDENED: 1,
  SEALED: 0
});

export const ATTESTATION_MANIFEST_REL = 'attestations/manifest.json';
const MP_SKIP_DIRS = new Set(['.git', 'node_modules', '.donegate', '.dsh']);

function mpNormRel(p) {
  return String(p || '').replace(/\\/g, '/').replace(/^\.\//, '');
}

function mpHashFileLfNormalized(absPath) {
  const buf = readFileSync(absPath);
  if (buf.includes(0)) return sha256(buf);
  return sha256(buf.toString('utf8').replace(/\r\n/g, '\n'));
}

function mpWalkDirFiles(rootAbs, dirAbs, fileMap) {
  if (!existsSync(dirAbs)) return;
  for (const ent of readdirSync(dirAbs, { withFileTypes: true })) {
    if (MP_SKIP_DIRS.has(ent.name)) continue;
    const childAbs = join(dirAbs, ent.name);
    const rel = relative(rootAbs, childAbs).split(sep).join('/');
    if (rel.startsWith('workflows/.deps')) continue;
    if (ent.isDirectory()) mpWalkDirFiles(rootAbs, childAbs, fileMap);
    else if (ent.isFile()) fileMap.set(rel, childAbs);
  }
}

function mpCollectSingleScopeFiles(rootAbs, rawScope, fileMap) {
  const ns = mpNormRel(rawScope);
  if (!ns) return;
  const targetAbs = resolve(rootAbs, ns.replace(/\/+$/, ''));
  if (!existsSync(targetAbs)) return;
  const st = statSync(targetAbs);
  if (st.isDirectory()) {
    mpWalkDirFiles(rootAbs, targetAbs, fileMap);
    return;
  }
  if (st.isFile()) {
    fileMap.set(relative(rootAbs, targetAbs).split(sep).join('/'), targetAbs);
    const compNoExt = ns.replace(/\.(?:mjs|cjs|js|ts|tsx|jsx|py|go|rs)$/i, '');
    if (compNoExt !== ns) mpWalkDirFiles(rootAbs, resolve(rootAbs, compNoExt), fileMap);
  }
}

export function computeScopeMaterialFingerprint(projectRoot, scopes = []) {
  const rootAbs = resolve(projectRoot);
  const fileMap = new Map();
  for (const s of (Array.isArray(scopes) ? scopes : [])) {
    mpCollectSingleScopeFiles(rootAbs, s, fileMap);
  }
  const items = [...fileMap.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([path, abs]) => ({ path, sha256: mpHashFileLfNormalized(abs) }));
  return {
    fingerprint: items.length > 0 ? materialFingerprintOf(items) : '',
    fileCount: items.length
  };
}

export function computeCriteriaFingerprint(obligations = []) {
  const norm = (Array.isArray(obligations) ? obligations : []).map((o) => ({
    id: o.id || '',
    kind: o.kind || '',
    command: o.command || '',
    frozenHash: o.frozenHash || ''
  }));
  return sha256(JSON.stringify(norm));
}

export function loadAttestationManifest(projectRoot) {
  const p = join(resolve(projectRoot), ATTESTATION_MANIFEST_REL);
  if (!existsSync(p)) return { present: false, valid: false, escapeGatePass: false, contracts: new Map() };
  const r = readJsonStrict(p);
  if (!r.ok || !r.value || !Array.isArray(r.value.contracts)) {
    return { present: true, valid: false, escapeGatePass: false, contracts: new Map() };
  }
  const map = new Map();
  for (const item of r.value.contracts) {
    if (item && typeof item.id === 'string') map.set(item.id, item);
  }
  return {
    present: true,
    valid: true,
    escapeGatePass: Boolean(r.value.escapeGatePass),
    sealedAt: r.value.sealedAt || null,
    contracts: map
  };
}

export function writeAttestationManifest(projectRoot, opts = {}) {
  const rootAbs = resolve(projectRoot);
  const cDir = join(rootAbs, 'contracts');
  const entries = [];
  if (existsSync(cDir)) {
    const ids = readdirSync(cDir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort();
    for (const id of ids) {
      const r = readJsonStrict(join(cDir, id, 'contract.json'));
      if (!r.ok || !r.value || r.value.retired || r.value.track === 'explore') continue;
      const scopeFp = computeScopeMaterialFingerprint(rootAbs, r.value.scope || []);
      entries.push({
        id: r.value.id || id,
        role: isInfraContract(r.value) ? 'infra' : 'product',
        scopeFingerprint: scopeFp.fingerprint,
        fileCount: scopeFp.fileCount,
        criteriaFingerprint: computeCriteriaFingerprint(r.value.obligations || []),
        verified: opts.verified !== false,
        hardened: opts.hardened !== false,
        sealed: opts.sealed !== false
      });
    }
  }
  const outPath = join(rootAbs, ATTESTATION_MANIFEST_REL);
  mkdirSync(dirname(outPath), { recursive: true });
  const payload = {
    schemaVersion: '1.0',
    sealedAt: opts.sealedAt || '2026-11-28T00:00:00.000Z',
    escapeGatePass: opts.escapeGatePass !== false,
    contracts: entries
  };
  writeFileSync(outPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  return { ok: true, outPath, count: entries.length, payload };
}

function mpPickWorstStatus(a, b) {
  const sa = WORST_STATUS_SEVERITY[a] ?? 2;
  const sb = WORST_STATUS_SEVERITY[b] ?? 2;
  return sb > sa ? b : a;
}

function mpEvalContractRuntimeFlags(summary, rawContract) {
  const obs = (summary?.obligations || []).filter((o) => o.required !== false);
  const hasFail = obs.some((o) => o.state === '未通过' || o.state === '不稳定');
  const hasExpired = obs.some((o) => o.state === '过期');
  const allPass = obs.length > 0 && obs.every((o) => o.state === '通过');
  const cmdObs = obs.filter((o) => o.kind === 'command' && o.teeth !== 'ignored');
  const allHardened = allPass && cmdObs.every((o) => o.subclass === 'A1' || o.teeth === 'killed');
  const rawReq = (rawContract?.obligations || []).filter((o) => o.required !== false);
  const allFrozen = rawReq.length > 0 && rawReq.every((o) => Boolean(o.frozenHash && o.signedBy));
  return { hasFail, hasExpired, allPass, allHardened, runtimeSealed: allHardened && Boolean(summary?.cleared), allFrozen };
}

function mpResolvePassingRung(rt, attestEntry, escapeGatePass) {
  const okAtt = Boolean(attestEntry);
  if (rt.runtimeSealed || (okAtt && attestEntry.sealed && escapeGatePass !== false)) return 'SEALED';
  if (rt.allHardened || (okAtt && attestEntry.hardened)) return 'HARDENED';
  if (rt.allPass || (okAtt && attestEntry.verified)) return 'VERIFIED';
  return '';
}

export function evaluateContractMechanicalRung(projectRoot, summary, rawContract, attestEntry, opts = {}) {
  const id = rawContract?.id || summary?.id || 'unknown';
  const scopeFp = computeScopeMaterialFingerprint(projectRoot, rawContract?.scope || []);
  const critFp = computeCriteriaFingerprint(rawContract?.obligations || []);
  const mk = (rung, worstStatus, reason = '') => ({
    id, pct: PROGRESS_RUNGS[rung], rung, worstStatus, reason,
    scopeFingerprint: scopeFp.fingerprint, fileCount: scopeFp.fileCount, leafSum: PROGRESS_RUNGS[rung], leafWeight: 1
  });
  const rt = mpEvalContractRuntimeFlags(summary, rawContract);
  if (opts.disqualifiedIds?.has(id) || opts.redContractIds?.has(id) || rt.hasFail) {
    return mk('BLOCKED', 'BLOCKED', '存在未通过判据或红线越界');
  }
  if (scopeFp.fileCount === 0) return mk('PLANNED', 'PLANNED', '目标源码文件尚未落盘');
  const attestMismatch = Boolean(
    attestEntry && (attestEntry.scopeFingerprint !== scopeFp.fingerprint || attestEntry.criteriaFingerprint !== critFp)
  );
  if (rt.hasExpired || attestMismatch) {
    return mk('STALE', 'STALE', '源码或判据指纹已变更，需重跑验收更新封签');
  }
  const passRung = mpResolvePassingRung(rt, attestMismatch ? null : attestEntry, opts.escapeGatePass);
  if (passRung) return mk(passRung, passRung);
  if (opts.brokenWireContractIds?.has(id)) return mk('DECLARED', 'BROKEN_WIRE', '声明了契约但调用链路断路');
  return rt.allFrozen ? mk('WIRED', 'WIRED') : mk('DECLARED', 'DECLARED');
}

function mpExtractChildWeightAndSum(ch) {
  const w = Number.isFinite(ch.leafWeight)
    ? ch.leafWeight
    : (ch.pct === null || ch.pct === undefined ? 0 : (ch.weight ?? 1));
  if (w <= 0) return { w: 0, sum: 0 };
  const sum = Number.isFinite(ch.leafSum) ? ch.leafSum : (Number(ch.pct || 0) * w);
  return { w, sum };
}

export function rollupMechanicalProgress(children = []) {
  let leafSum = 0;
  let leafWeight = 0;
  let worstStatus = 'SEALED';
  let hasAnyChild = false;
  for (const ch of (Array.isArray(children) ? children : [])) {
    if (!ch) continue;
    hasAnyChild = true;
    worstStatus = mpPickWorstStatus(worstStatus, ch.worstStatus || 'PLANNED');
    const { w, sum } = mpExtractChildWeightAndSum(ch);
    leafWeight += w;
    leafSum += sum;
  }
  if (leafWeight <= 0) {
    const emptyWorst = hasAnyChild ? mpPickWorstStatus('PLANNED', worstStatus) : 'PLANNED';
    return { pct: null, label: '待拆解', rung: 'PLANNED', worstStatus: emptyWorst, leafSum: 0, leafWeight: 0 };
  }
  const pct = Math.floor(leafSum / leafWeight);
  const rung = pct === 100 && worstStatus === 'SEALED' ? 'SEALED' : worstStatus;
  return { pct, label: `${pct}%`, rung, worstStatus, leafSum, leafWeight };
}

function mpAreAnchorsPresentOnDisk(projectRoot, anchors) {
  const rootAbs = resolve(projectRoot);
  for (const raw of anchors) {
    const rel = mpNormRel(String(raw || '').split(':')[0].trim());
    if (!rel) continue;
    const abs = resolve(rootAbs, rel);
    if (!existsSync(abs)) return false;
    const st = statSync(abs);
    if (st.isFile() && st.size === 0) return false;
  }
  return true;
}

export function evaluateLeafStepProgress(projectRoot, step, contractRungs = [], opts = {}) {
  const id = step?.id || 'step';
  const title = step?.title || id;
  const anchors = Array.isArray(step?.anchors) ? step.anchors : [];
  if (anchors.length > 0 && !mpAreAnchorsPresentOnDisk(projectRoot, anchors)) {
    return { id, title, pct: 0, label: '0%', rung: 'PLANNED', worstStatus: 'PLANNED', leafSum: 0, leafWeight: 1 };
  }
  if (opts.brokenWireStepIds?.has(id)) {
    return { id, title, pct: 15, label: '15%', rung: 'DECLARED', worstStatus: 'BROKEN_WIRE', leafSum: 15, leafWeight: 1 };
  }
  if (contractRungs.length === 0) {
    const hasAnchor = anchors.length > 0;
    const pct = hasAnchor ? 15 : 0;
    const st = hasAnchor ? 'DECLARED' : 'PLANNED';
    return { id, title, pct, label: `${pct}%`, rung: st, worstStatus: st, leafSum: pct, leafWeight: 1 };
  }
  const minPct = Math.min(...contractRungs.map((r) => r.pct));
  let worstStatus = 'SEALED';
  let minRung = contractRungs[0].rung;
  for (const r of contractRungs) {
    worstStatus = mpPickWorstStatus(worstStatus, r.worstStatus);
    if (r.pct === minPct) minRung = r.rung;
  }
  return { id, title, pct: minPct, label: `${minPct}%`, rung: minRung, worstStatus, leafSum: minPct, leafWeight: 1 };
}

function mpEvaluateFunctionStage(projectRoot, fn, rungByContractId, opts) {
  const linkedRungs = (Array.isArray(fn.contracts) ? fn.contracts : [])
    .map((cid) => rungByContractId.get(cid))
    .filter(Boolean);
  const subflows = Array.isArray(fn.subflows) ? fn.subflows : [];
  if (subflows.length === 0) {
    const roll = rollupMechanicalProgress(linkedRungs);
    return { id: fn.id, title: fn.title || fn.id, order: fn.order ?? 999, ...roll, subflows: [] };
  }
  const subResults = subflows.map((sf) => {
    const steps = Array.isArray(sf.steps) ? sf.steps : [];
    const stepResults = steps.map((step) => evaluateLeafStepProgress(projectRoot, step, linkedRungs, opts));
    const sfRoll = rollupMechanicalProgress(stepResults);
    return { id: sf.id, title: sf.title || sf.id, workflowSlot: sf.workflowSlot || null, ...sfRoll, steps: stepResults };
  });
  const stageRoll = rollupMechanicalProgress(subResults);
  return { id: fn.id, title: fn.title || fn.id, order: fn.order ?? 999, ...stageRoll, subflows: subResults };
}

export function computeProductMechanicalProgress(projectRoot, st, opts = {}) {
  const rootAbs = resolve(projectRoot);
  const manifest = opts.manifest || loadAttestationManifest(rootAbs);
  const rawContracts = (st?.contracts || []).filter((c) => !c.retired && c.track !== 'explore');
  const summaryById = new Map((st?.contractSummaries || []).map((s) => [s.id, s]));
  const effOpts = {
    ...opts,
    escapeGatePass: opts.escapeGatePass ?? (manifest.present ? manifest.escapeGatePass : true)
  };
  const rungByContractId = new Map();
  for (const rc of rawContracts) {
    const entry = manifest.contracts.get(rc.id) || null;
    rungByContractId.set(rc.id, evaluateContractMechanicalRung(rootAbs, summaryById.get(rc.id), rc, entry, effOpts));
  }
  const functions = [...(st?.functions || [])].sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  const stages = functions.map((fn) => mpEvaluateFunctionStage(rootAbs, fn, rungByContractId, effOpts));
  const infraRungs = rawContracts.filter((c) => isInfraContract(c)).map((c) => rungByContractId.get(c.id)).filter(Boolean);
  const productRoll = functions.length > 0
    ? rollupMechanicalProgress(stages)
    : rollupMechanicalProgress([...rungByContractId.values()]);
  return {
    hasProductFunctions: functions.length > 0,
    manifestPresent: manifest.present,
    manifestValid: manifest.valid,
    totalPct: productRoll.pct,
    label: productRoll.label,
    worstStatus: productRoll.worstStatus,
    leafSum: productRoll.leafSum,
    leafWeight: productRoll.leafWeight,
    stages,
    infra: rollupMechanicalProgress(infraRungs),
    contracts: Object.fromEntries(rungByContractId.entries())
  };
}
