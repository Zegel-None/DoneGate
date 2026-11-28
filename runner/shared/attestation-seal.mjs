// L0 机械验真封签执行器（in-toto 物料证明原则：先隔离运行态缓存并真跑全套自检，仅当退出码为 0 时才重算物料指纹盖章落盘，<= 155 行）
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { readJsonStrict } from '../../skill/io.mjs';
import {
  computeCriteriaFingerprint,
  computeScopeMaterialFingerprint,
  loadAttestationManifest,
  writeAttestationManifest
} from './mechanical-progress.mjs';

const PRESERVED_DOT_ENTRIES = ['memory', 'workbench-state.json'];

function loadActiveContracts(rootAbs) {
  const cDir = join(rootAbs, 'contracts');
  if (!existsSync(cDir)) return [];
  const out = [];
  for (const entry of readdirSync(cDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const r = readJsonStrict(join(cDir, entry.name, 'contract.json'));
    if (r.ok && r.value && !r.value.retired && r.value.track !== 'explore') {
      out.push({ ...r.value, id: r.value.id || entry.name });
    }
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

export function verifyAttestationFreshness(projectRoot) {
  const rootAbs = resolve(projectRoot);
  const contracts = loadActiveContracts(rootAbs);
  if (contracts.length === 0) {
    return { ok: true, checkedCount: 0, staleIds: [], missingIds: [] };
  }
  const manifest = loadAttestationManifest(rootAbs);
  if (!manifest.valid || !(manifest.contracts instanceof Map)) {
    return { ok: false, checkedCount: contracts.length, staleIds: [], missingIds: contracts.map((c) => c.id) };
  }
  const staleIds = [];
  const missingIds = [];
  for (const c of contracts) {
    const rec = manifest.contracts.get(c.id);
    if (!rec || !rec.scopeFingerprint) {
      missingIds.push(c.id);
      continue;
    }
    const liveFp = computeScopeMaterialFingerprint(rootAbs, c.scope || []).fingerprint;
    const liveCrit = computeCriteriaFingerprint(c.obligations || []);
    const isFresh = rec.scopeFingerprint === liveFp && rec.criteriaFingerprint === liveCrit && rec.sealed === true && manifest.escapeGatePass === true;
    if (!isFresh) staleIds.push(c.id);
  }
  return { ok: staleIds.length === 0 && missingIds.length === 0, checkedCount: contracts.length, staleIds, missingIds };
}

function formatVerifyOutcome(fresh, asJson) {
  const exitCode = fresh.ok ? 0 : 1;
  const payload = { ok: fresh.ok, exitCode, mode: 'verify-only', ...fresh };
  if (asJson) return { exitCode, stdout: JSON.stringify(payload, null, 2) };
  if (fresh.ok) {
    return { exitCode: 0, stdout: `✓ seal --verify-only 通过：全部 ${fresh.checkedCount} 张契约物料指纹与 attestations/manifest.json 完全一致（100% SEALED）` };
  }
  const parts = [];
  if (fresh.missingIds.length) parts.push(`未封签 [${fresh.missingIds.join(', ')}]`);
  if (fresh.staleIds.length) parts.push(`源码已变更待重签 [${fresh.staleIds.join(', ')}]`);
  return { exitCode: 1, stderr: `✗ seal --verify-only 检出封签失步：${parts.join('；')}（请执行 node runner/donegate.mjs seal 真跑验真重签）` };
}

function stashPreservedDotDonegate(rootAbs) {
  const dotDir = join(rootAbs, '.donegate');
  const stashRoot = mkdtempSync(join(tmpdir(), 'dg-seal-stash-'));
  let hadSaved = false;
  if (existsSync(dotDir)) {
    for (const key of PRESERVED_DOT_ENTRIES) {
      const src = join(dotDir, key);
      if (existsSync(src)) {
        cpSync(src, join(stashRoot, key), { recursive: true });
        hadSaved = true;
      }
    }
    rmSync(dotDir, { recursive: true, force: true });
  }
  return { dotDir, stashRoot, hadSaved };
}

function restorePreservedDotDonegate({ dotDir, stashRoot, hadSaved }) {
  rmSync(dotDir, { recursive: true, force: true });
  if (hadSaved) {
    for (const key of PRESERVED_DOT_ENTRIES) {
      const bak = join(stashRoot, key);
      if (existsSync(bak)) cpSync(bak, join(dotDir, key), { recursive: true });
    }
  }
  rmSync(stashRoot, { recursive: true, force: true });
}

export function executeMechanicalSeal(projectRoot, opts = {}) {
  const rootAbs = resolve(projectRoot);
  const asJson = Boolean(opts.json);
  if (opts.verifyOnly) return formatVerifyOutcome(verifyAttestationFreshness(rootAbs), asJson);

  const stash = stashPreservedDotDonegate(rootAbs);
  try {
    const genOverview = join(rootAbs, 'skill/gen-feature-overview.mjs');
    if (!opts.skipOverview && existsSync(genOverview)) {
      const genRes = spawnSync(process.execPath, [genOverview], { cwd: rootAbs, encoding: 'utf8' });
      if (genRes.status !== 0) {
        return { exitCode: 1, stderr: `✗ seal 同步功能总览失败：${(genRes.stderr || genRes.stdout || '').trim()}` };
      }
    }
    const verifyCmd = Array.isArray(opts.verifyCmd)
      ? opts.verifyCmd
      : [process.execPath, join(rootAbs, 'skill/check-escapes.mjs'), '--self-check', '--project', '.'];
    const chk = spawnSync(verifyCmd[0], verifyCmd.slice(1), {
      cwd: rootAbs,
      env: { ...process.env },
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024
    });
    if (chk.status !== 0) {
      const tail = `${chk.stdout || ''}\n${chk.stderr || ''}`.trim().split(/\r?\n/).slice(-12).join('\n');
      const errPayload = { ok: false, exitCode: 1, reason: 'VERIFICATION_FAILED', detail: tail };
      return asJson
        ? { exitCode: 1, stdout: JSON.stringify(errPayload, null, 2) }
        : { exitCode: 1, stderr: `✗ seal 拒绝盖章：机械自检未通过（attestations/manifest.json 保持未更新）\n${tail}` };
    }
    const sealed = writeAttestationManifest(rootAbs, {
      sealedAt: opts.sealedAt || new Date().toISOString(),
      escapeGatePass: true
    });
    const outPayload = { ok: true, exitCode: 0, count: sealed.count, manifestPath: 'attestations/manifest.json' };
    return asJson
      ? { exitCode: 0, stdout: JSON.stringify(outPayload, null, 2) }
      : { exitCode: 0, stdout: `✓ seal 验真封签完成：自检全绿，已写入 ${sealed.count} 张契约物料指纹至 attestations/manifest.json（.donegate 记忆已无损保留）` };
  } finally {
    restorePreservedDotDonegate(stash);
  }
}
