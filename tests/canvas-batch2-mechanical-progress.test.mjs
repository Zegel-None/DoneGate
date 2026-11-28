import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeProjectStatus, computeProgressSnapshot } from '../runner/core/index.mjs';
import { buildDashboardPayload } from '../runner/atlas/dashboard.mjs';
import {
  PROGRESS_RUNGS,
  computeProductMechanicalProgress,
  rollupMechanicalProgress,
  writeAttestationManifest
} from '../runner/shared/mechanical-progress.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

describe('Canvas-Batch 2: 5-rung mechanical progress ladder, Math.floor rollup & versioned attestations', () => {
  it('enforces Math.floor homomorphic rollup (never rounding 98.5% to 100%), null label on 0-leaf subgraphs, and worst-status propagation', () => {
    const emptyRoll = rollupMechanicalProgress([]);
    expect(emptyRoll.pct).toBeNull();
    expect(emptyRoll.label).toBe('待拆解');
    expect(emptyRoll.worstStatus).toBe('PLANNED');

    const nineSealedOneHardened = [
      ...Array.from({ length: 9 }, () => ({ pct: 100, worstStatus: 'SEALED', leafSum: 100, leafWeight: 1 })),
      { pct: 85, worstStatus: 'HARDENED', leafSum: 85, leafWeight: 1 }
    ];
    const roll98 = rollupMechanicalProgress(nineSealedOneHardened);
    expect(roll98.pct).toBe(98);
    expect(roll98.worstStatus).toBe('HARDENED');

    const withBlocked = [
      ...Array.from({ length: 9 }, () => ({ pct: 100, worstStatus: 'SEALED', leafSum: 100, leafWeight: 1 })),
      { pct: 0, worstStatus: 'BLOCKED', leafSum: 0, leafWeight: 1 }
    ];
    const rollBlocked = rollupMechanicalProgress(withBlocked);
    expect(rollBlocked.pct).toBe(90);
    expect(rollBlocked.worstStatus).toBe('BLOCKED');

    const subA = rollupMechanicalProgress([
      { pct: 100, worstStatus: 'SEALED', leafSum: 100, leafWeight: 1 },
      { pct: 100, worstStatus: 'SEALED', leafSum: 100, leafWeight: 1 },
      { pct: 100, worstStatus: 'SEALED', leafSum: 100, leafWeight: 1 }
    ]);
    const subB = rollupMechanicalProgress([
      { pct: 30, worstStatus: 'STALE', leafSum: 30, leafWeight: 1 }
    ]);
    const parent = rollupMechanicalProgress([subA, subB]);
    expect(parent.pct).toBe(Math.floor(330 / 4));
    expect(parent.worstStatus).toBe('STALE');
  });

  it('transitions mechanically across 0% PLANNED -> 15% DECLARED -> 30% WIRED -> 100% SEALED -> 30% STALE on code edit, with zero 4-brain split', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'dg-cb2-prog-'));
    try {
      writeFileSync(join(tmp, 'INTENT.md'), '# 意图\n做一个门店预约产品。\n', 'utf8');
      writeFileSync(join(tmp, 'CONSTRAINTS.md'), '# 约束\n零外部依赖。\n', 'utf8');
      mkdirSync(join(tmp, 'contracts/booking-api'), { recursive: true });
      mkdirSync(join(tmp, 'functions'), { recursive: true });

      const cPath = join(tmp, 'contracts/booking-api/contract.json');
      const baseContract = {
        id: 'booking-api',
        title: '预约下单接口',
        why: '支撑客户提交预约',
        scope: ['src/booking.mjs'],
        owner: '业主',
        provisional: true,
        obligations: []
      };
      writeFileSync(cPath, JSON.stringify(baseContract, null, 2), 'utf8');
      writeFileSync(
        join(tmp, 'functions/f01-booking.json'),
        JSON.stringify({
          id: 'f01-booking',
          title: '客户在线预约',
          order: 1,
          source: '业主原话：客户选好时段点确认就预约成功。',
          contracts: ['booking-api'],
          subflows: [
            {
              id: 's1-create',
              title: '提交预约单并校验余量',
              initialStepId: 'k1',
              steps: [
                { id: 'k1', title: '写入预约时段记录', kind: 'store', anchors: ['src/booking.mjs'], next: [] }
              ]
            }
          ]
        }, null, 2),
        'utf8'
      );

      // 1) 0% PLANNED when src/booking.mjs does not exist yet
      const snap0a = computeProgressSnapshot(tmp);
      const snap0b = computeProgressSnapshot(tmp, computeProjectStatus(tmp));
      const dash0 = buildDashboardPayload(tmp);
      expect(snap0a.totalPct).toBe(PROGRESS_RUNGS.PLANNED);
      expect(snap0b.totalPct).toBe(snap0a.totalPct);
      expect(dash0.totalPct).toBe(snap0a.totalPct);

      // 2) 15% DECLARED once source file exists on disk
      mkdirSync(join(tmp, 'src'), { recursive: true });
      writeFileSync(join(tmp, 'src/booking.mjs'), 'export const book = (slot) => ({ ok: Boolean(slot) });\n', 'utf8');
      const snap15 = computeProgressSnapshot(tmp);
      expect(snap15.totalPct).toBe(PROGRESS_RUNGS.DECLARED);
      expect(buildDashboardPayload(tmp).totalPct).toBe(15);

      // 3) 30% WIRED once contract obligations are frozen & signed
      const frozenContract = {
        ...baseContract,
        obligations: [
          {
            id: 'ob-book',
            kind: 'command',
            command: 'node -e "process.exit(0)"',
            expect: { exitCode: 0 },
            required: true,
            frozenHash: 'a'.repeat(64),
            signedBy: '业主',
            claim: '可正常创建预约',
            observable: 'exit 0',
            scope: 'src/booking.mjs',
            inputClasses: ['正常'],
            servesSuccessCriterion: 's'
          }
        ]
      };
      writeFileSync(cPath, JSON.stringify(frozenContract, null, 2), 'utf8');
      const snap30 = computeProgressSnapshot(tmp);
      expect(snap30.totalPct).toBe(PROGRESS_RUNGS.WIRED);

      // 4) 100% SEALED once versioned attestation seals current scope fingerprint (proving 90% ceiling bug is gone!)
      writeAttestationManifest(tmp, { escapeGatePass: true });
      const snap100a = computeProgressSnapshot(tmp);
      const snap100b = computeProgressSnapshot(tmp, computeProjectStatus(tmp));
      const dash100 = buildDashboardPayload(tmp);
      expect(snap100a.totalPct).toBe(100);
      expect(snap100b.totalPct).toBe(100);
      expect(dash100.totalPct).toBe(100);
      expect(dash100.project.totalPct).toBe(100);
      expect(snap100a.mechanical.worstStatus).toBe('SEALED');

      // 5) Modifying 1 byte of source immediately downgrades 100% SEALED -> 30% STALE
      writeFileSync(join(tmp, 'src/booking.mjs'), 'export const book = (slot) => ({ ok: Boolean(slot), v: 2 });\n', 'utf8');
      const snapStale = computeProgressSnapshot(tmp);
      expect(snapStale.totalPct).toBe(PROGRESS_RUNGS.STALE);
      expect(snapStale.mechanical.worstStatus).toBe('STALE');
      expect(buildDashboardPayload(tmp).totalPct).toBe(30);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('seals DoneGate mother repo 6-stage product map at 100% SEALED with exact 4-endpoint parity when attestations/manifest.json is present', () => {
    if (!existsSync(join(REPO_ROOT, 'contracts')) || !existsSync(join(REPO_ROOT, 'attestations/manifest.json'))) {
      return;
    }
    const st = computeProjectStatus(REPO_ROOT);
    const snapNoArg = computeProgressSnapshot(REPO_ROOT);
    const snapWithSt = computeProgressSnapshot(REPO_ROOT, st);
    const mech = computeProductMechanicalProgress(REPO_ROOT, st);
    const dash = buildDashboardPayload(REPO_ROOT, { statusData: st });

    expect(mech.totalPct).toBe(100);
    expect(mech.worstStatus).toBe('SEALED');
    expect(mech.stages.length).toBe(6);
    expect(snapNoArg.totalPct).toBe(100);
    expect(snapWithSt.totalPct).toBe(100);
    expect(dash.totalPct).toBe(100);
    expect(dash.project.totalPct).toBe(100);
  });
});
