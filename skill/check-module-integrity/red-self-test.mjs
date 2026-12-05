// 零依赖模块完整性门禁 — 7 组小模型断链与手搓必红夹具伴生模块
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

function cmiMakeFixtureProject(tmp, name, files) {
  const d = join(tmp, name);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, 'package.json'), JSON.stringify({ name: 'fixture', type: 'module', dependencies: { 'allowed-pkg': '^1.0.0' } }));
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(dirname(join(d, rel)), { recursive: true });
    writeFileSync(join(d, rel), body, 'utf8');
  }
  return d;
}

export function buildModuleIntegrityRedResults(rootDir, auditModuleIntegrity) {
  const live = auditModuleIntegrity(rootDir);
  const tmp = mkdtempSync(join(tmpdir(), 'dg-mod-red-'));
  const mkProj = (name, files) => cmiMakeFixtureProject(tmp, name, files);
  try {
    const r1 = auditModuleIntegrity(mkProj('syntax', { 'src/broken.mjs': 'export function f(a, { return a;\n' }));
    const r2 = auditModuleIntegrity(mkProj('case', {
      'src/util.mjs': 'export const add = (a, b) => a + b;\n',
      'src/main.mjs': 'import { add } from "./Util.mjs";\nexport const v = add(1, 2);\n'
    }));
    const r3 = auditModuleIntegrity(mkProj('named', {
      'src/util.mjs': 'export const realFn = () => 1;\n',
      'src/main.mjs': 'import { hallucinatedFn } from "./util.mjs";\nexport const v = hallucinatedFn();\n'
    }));
    const r4 = auditModuleIntegrity(mkProj('ghost-pkg', {
      'src/main.mjs': 'import magic from "ai-slopsquat-helper";\nexport const v = magic();\n'
    }));
    const r5 = auditModuleIntegrity(mkProj('ghost-node', {
      'src/main.mjs': 'import extra from "node:fs/extra-magic";\nexport const v = extra;\n'
    }));
    const r6 = auditModuleIntegrity(mkProj('bad-json', {
      'contracts/c1/contract.json': '{\n  "id": "c1",\n  /' + '/ invalid comment\n  "scope": ["src/",]\n}\n'
    }));
    const r7 = auditModuleIntegrity(mkProj('handroll', {
      'skill/adapters/_shared.mjs': 'export function runAdapter() {}\n',
      'skill/adapters/rogue.mjs': 'import { spawnSync } from "node:child_process";\nexport const x = spawnSync;\n',
      'runner/dup-hash.mjs': 'import { createHash } from "node:crypto";\nexport const h = (s) => create' + 'Hash("sha256").update(s).digest("hex");\n'
    }));
    return {
      live,
      ok1: r1.exitCode === 1 && r1.fails.some((x) => x.startsWith('M1')),
      ok2: r2.exitCode === 1 && r2.fails.some((x) => x.startsWith('M2')),
      ok3: r3.exitCode === 1 && r3.fails.some((x) => x.startsWith('M3') && x.includes('hallucinatedFn')),
      ok4: r4.exitCode === 1 && r4.fails.some((x) => x.startsWith('M4') && x.includes('ai-slopsquat-helper')),
      ok5: r5.exitCode === 1 && r5.fails.some((x) => x.startsWith('M4') && x.includes('node:fs/extra-magic')),
      ok6: r6.exitCode === 1 && r6.fails.some((x) => x.startsWith('M5')),
      ok7: r7.exitCode === 1 && r7.fails.some((x) => x.includes('未调用公共底座')) && r7.fails.some((x) => x.includes('越权直引底层模块')) && r7.fails.some((x) => x.includes('重复手搓 SHA-256'))
    };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
