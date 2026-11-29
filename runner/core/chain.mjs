// L1 哈希链与冻结-实现绑定核验（02-规格.md §八 & §8.2.2 + 链尾高水位防截断/防清空锚点，<= 165 行）
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { sha256, sortKeysDeep } from '../../skill/hash.mjs';

export const ZERO_HASH = '0'.repeat(64);
const ANCHOR_FILE = 'chain-anchor.json';

export function chainEntryHash(entry) {
  return sha256(JSON.stringify(sortKeysDeep(entry)));
}

function chReadAnchor(projectRoot) {
  const ap = join(projectRoot, '.donegate', ANCHOR_FILE);
  if (!existsSync(ap)) return null;
  try {
    const obj = JSON.parse(readFileSync(ap, 'utf8'));
    return obj && typeof obj === 'object' ? obj : null;
  } catch {
    return { corrupted: true };
  }
}

function chHasFrozenContractDiskState(projectRoot) {
  const cDir = join(projectRoot, 'contracts');
  if (!existsSync(cDir)) return false;
  try {
    for (const ent of readdirSync(cDir, { withFileTypes: true })) {
      if (!ent.isDirectory()) continue;
      const cp = join(cDir, ent.name, 'contract.json');
      if (!existsSync(cp)) continue;
      const doc = JSON.parse(readFileSync(cp, 'utf8'));
      if (doc && !doc.retired && doc.track !== 'explore' && Array.isArray(doc.obligations) && doc.obligations.some((o) => o && o.frozenHash && o.signedBy)) {
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

function chWriteAnchor(projectRoot, entries, latestEntry) {
  const ap = join(projectRoot, '.donegate', ANCHOR_FILE);
  const prev = chReadAnchor(projectRoot);
  const checkSeqByContract = (prev && !prev.corrupted && prev.checkSeqByContract && typeof prev.checkSeqByContract === 'object')
    ? { ...prev.checkSeqByContract }
    : {};
  for (const e of entries) {
    if (e && e.kind === 'check' && e.contractId) {
      checkSeqByContract[e.contractId] = Math.max(Number(checkSeqByContract[e.contractId] || 0), Number(e.seq || 0));
    }
  }
  const payload = {
    seq: latestEntry.seq,
    headHash: chainEntryHash(latestEntry),
    checkSeqByContract,
    updatedAt: latestEntry.recordedAt
  };
  mkdirSync(dirname(ap), { recursive: true });
  writeFileSync(ap, JSON.stringify(payload, null, 2) + '\n', 'utf8');
}

function chVerifyAgainstAnchor(projectRoot, entries, fileExists, anchor) {
  if (anchor?.corrupted) return { ok: false, exitCode: 2, reason: 'chain-anchor.json 锚点文件损坏', entries };
  const minSeq = Number(anchor?.seq || 0);
  if (minSeq <= 0) return null;
  if (!fileExists) return { ok: false, exitCode: 2, reason: `chain.jsonl 缺失（高水位锚点 seq=${minSeq}）`, entries };
  if (entries.length === 0) return { ok: false, exitCode: 2, reason: `chain.jsonl 已被清空（高水位锚点 seq=${minSeq}）`, entries };
  if (entries.length < minSeq) {
    return { ok: false, exitCode: 2, reason: `chain.jsonl 尾部记录被截断（当前 seq=${entries.length} < 锚定 seq=${minSeq}）`, entries };
  }
  if (entries.length === minSeq && anchor.headHash && chainEntryHash(entries[entries.length - 1]) !== anchor.headHash) {
    return { ok: false, exitCode: 2, reason: 'chain.jsonl 链尾哈希与高水位锚点不符', entries };
  }
  return null;
}

export function readAndVerifyChain(projectRoot) {
  const p = join(projectRoot, '.donegate', 'chain.jsonl');
  const anchor = chReadAnchor(projectRoot);
  if (!existsSync(p)) {
    const missingErr = chVerifyAgainstAnchor(projectRoot, [], false, anchor);
    return missingErr || { ok: true, entries: [], path: p };
  }
  let raw;
  try { raw = readFileSync(p, 'utf8'); } catch (e) { return { ok: false, exitCode: 3, reason: 'chain.jsonl 不可读：' + e.message, entries: [] }; }
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const entries = [];
  for (let i = 0; i < lines.length; i++) {
    let obj;
    try { obj = JSON.parse(lines[i]); } catch { return { ok: false, exitCode: 2, reason: `chain.jsonl 第 ${i + 1} 行 JSON 损坏`, entries }; }
    if (!obj || obj.seq !== i + 1) {
      return { ok: false, exitCode: 2, reason: `chain.jsonl seq 跳号或非 1 起步：第 ${i + 1} 行 seq=${obj && obj.seq}`, entries };
    }
    const expectedPrev = i === 0 ? ZERO_HASH : chainEntryHash(entries[i - 1]);
    if (obj.prevHash !== expectedPrev) {
      return { ok: false, exitCode: 2, reason: `chain.jsonl 第 ${i + 1} 行 prevHash 断裂`, entries };
    }
    entries.push(obj);
  }
  const anchorErr = chVerifyAgainstAnchor(projectRoot, entries, true, anchor);
  return anchorErr || { ok: true, entries, path: p };
}

export function appendChainEntry(projectRoot, fields) {
  const verified = readAndVerifyChain(projectRoot);
  if (!verified.ok) return verified;
  const entries = verified.entries;
  const seq = entries.length + 1;
  const prevHash = entries.length === 0 ? ZERO_HASH : chainEntryHash(entries[entries.length - 1]);
  const entry = { seq, ...fields, prevHash, recordedAt: fields.recordedAt || new Date().toISOString() };
  mkdirSync(dirname(verified.path), { recursive: true });
  appendFileSync(verified.path, JSON.stringify(entry) + '\n', 'utf8');
  const nextEntries = [...entries, entry];
  chWriteAnchor(projectRoot, nextEntries, entry);
  return { ok: true, entry, entries: nextEntries };
}

function chVerifyCheckRecordPresence(projectRoot, contractId, entries) {
  const anchor = chReadAnchor(projectRoot);
  const minCheckSeq = Number(anchor?.checkSeqByContract?.[contractId] || 0);
  if (minCheckSeq <= 0) return null;
  const hasCheck = entries.some((e) => e.kind === 'check' && e.contractId === contractId && Number(e.seq || 0) >= minCheckSeq);
  return hasCheck ? null : { ok: false, exitCode: 2, reason: `契约 ${contractId} 的 check 链记录已被删除（锚定 seq=${minCheckSeq}）` };
}

export function verifyFreezeImplementRun(projectRoot, contractId, runRecord) {
  const verified = readAndVerifyChain(projectRoot);
  if (!verified.ok) return verified;
  const entries = verified.entries;
  if (entries.length === 0 && chHasFrozenContractDiskState(projectRoot)) {
    return { ok: false, exitCode: 2, reason: 'chain.jsonl 已被清空（磁盘存在已签字冻结契约但链记录为空）' };
  }
  const checkErr = chVerifyCheckRecordPresence(projectRoot, contractId, entries);
  if (checkErr) return checkErr;
  const freezes = entries.filter((e) => e.kind === 'freeze' && e.contractId === contractId);
  const impls = entries.filter((e) => e.kind === 'implement' && e.contractId === contractId);
  if (freezes.length === 0) return { ok: false, exitCode: 1, reason: `契约 ${contractId} 无 freeze 记录` };
  const latestImpl = impls[impls.length - 1];
  const latestFreeze = latestImpl?.frozenSeq ? freezes.find((f) => f.seq === latestImpl.frozenSeq) : freezes[freezes.length - 1];
  if (!latestFreeze) return { ok: false, exitCode: 2, reason: 'implement.frozenSeq 未命中有效 freeze' };
  if (latestFreeze.freezeCommit) {
    const gitChk = spawnSync('git', ['-C', projectRoot, 'cat-file', '-e', latestFreeze.freezeCommit + '^{commit}'], { encoding: 'utf8', windowsHide: true });
    if (gitChk.status !== 0) return { ok: false, exitCode: 2, reason: `freezeCommit ${latestFreeze.freezeCommit} 在 git 中不存在` };
  }
  if (latestImpl) {
    if (!latestImpl.versionRange || latestImpl.versionRange.base !== latestFreeze.freezeCommit) {
      return { ok: false, exitCode: 2, reason: `① implement.versionRange.base (${latestImpl.versionRange?.base}) ≠ freeze.freezeCommit (${latestFreeze.freezeCommit})` };
    }
    if (runRecord && runRecord.head !== latestImpl.versionRange.head) {
      return { ok: false, exitCode: 3, reason: `③ run.head (${runRecord.head}) ≠ implement.versionRange.head (${latestImpl.versionRange.head})` };
    }
  }
  const expectedHash = runRecord?.criterionId ? latestFreeze.criteriaHashes?.[runRecord.criterionId] : null;
  if (expectedHash && runRecord.criteriaHash !== expectedHash) {
    return { ok: false, exitCode: 2, reason: '② run.criteriaHash 与独立冻结记录不符' };
  }
  return { ok: true, freeze: latestFreeze, implement: latestImpl || null };
}
