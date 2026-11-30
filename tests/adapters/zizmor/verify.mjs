// zizmor 适配器必红夹具（离线版本桩直测解析 + 退出码与 stderr 原因双重断言）
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createChecks } from '../../../skill/assert.mjs';
import { createVersionStub, finishAdapterSuite, hasRealBinary } from '../fixture-stub.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const ADAPTER = join(REPO, 'skill/adapters/zizmor-audit.mjs');
const c = createChecks();
const tmp = mkdtempSync(join(tmpdir(), 'adp-zizmor-'));
const hasBin = hasRealBinary('zizmor', ['--version']);

try {
  const stubBin = createVersionStub(tmp, 'zizmor', 'zizmor 1.33.1');
  const d = join(tmp, 'proj');
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, '.gitignore'), '.donegate/\nraw-*\n');
  writeFileSync(join(d, 'adapters.registry.json'), readFileSync(join(REPO, 'adapters.registry.json'), 'utf8'));
  spawnSync('git', ['-C', d, 'init', '-q']);
  spawnSync('git', ['-C', d, 'config', 'user.email', 'a@local']);
  spawnSync('git', ['-C', d, 'config', 'user.name', 'A']);
  spawnSync('git', ['-C', d, 'add', '.']);
  spawnSync('git', ['-C', d, '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'init']);

  // 1. 正样本与字段映射校验
  const dirtySample = JSON.stringify([
    {
      ident: 'unpinned-uses',
      determinations: { severity: 'High', confidence: 'High' },
      locations: [{ symbolic: { key: { Local: { verbatim_path: '.github/workflows/ci.yml' } } } }]
    },
    {
      ident: 'artipacked',
      determinations: { severity: 'Medium', confidence: 'Low' },
      locations: [{ symbolic: { key: { Local: { verbatim_path: '.github/workflows/ci.yml' } } } }]
    }
  ]);
  writeFileSync(join(d, 'raw-dirty.json'), dirtySample);
  const rOk = spawnSync(process.execPath, [ADAPTER, '--root', d, '--registry-id', 'zizmor@stage4', '--bin', stubBin, '--raw-report', 'raw-dirty.json'], { encoding: 'utf8' });
  const claim = rOk.status === 0 ? JSON.parse(readFileSync(join(d, '.donegate/adapters/zizmor/claim.json'), 'utf8')) : null;
  const obs = rOk.status === 0 ? JSON.parse(readFileSync(join(d, '.donegate/adapters/zizmor/observation.json'), 'utf8')) : null;
  c.check('zizmor 解析落盘严格九字段且高/中危 errorCount 计数映射准确',
    rOk.status === 0 && claim && Object.keys(claim).length === 9 &&
    Boolean(obs && obs.errorCount === 2 && obs.issueCount === 2 && obs.highCount === 1 && obs.mediumCount === 1 && obs.workflowFilesWithIssues === 1),
    rOk.stderr);

  // 2. 缺失上游二进制退 3
  const rMiss = spawnSync(process.execPath, [ADAPTER, '--root', d, '--registry-id', 'zizmor@stage4', '--bin', '__no_zizmor_bin__'], { encoding: 'utf8' });
  c.check('missing-bin 退 3 且点名原因', rMiss.status === 3 && /zizmor 不可用/.test(rMiss.stderr), `status=${rMiss.status} err=${rMiss.stderr}`);

  // 3. 损坏/截断产物退 3
  writeFileSync(join(d, 'raw-bad.json'), '[{"ident":"unpinned-uses"');
  const rBadRaw = spawnSync(process.execPath, [ADAPTER, '--root', d, '--registry-id', 'zizmor@stage4', '--bin', stubBin, '--dry-run', '--raw-report', 'raw-bad.json'], { encoding: 'utf8' });
  c.check('bad-raw 退 3 且点名损坏原因', rBadRaw.status === 3 && /截断或损坏/.test(rBadRaw.stderr), `status=${rBadRaw.status} err=${rBadRaw.stderr}`);

  // 4. 未登记 registry-id 退 2
  const rBadId = spawnSync(process.execPath, [ADAPTER, '--root', d, '--registry-id', 'bad@stage4'], { encoding: 'utf8' });
  c.check('invalid-registry-id 退 2 且点名 registry-id', rBadId.status === 2 && /registry-id/.test(rBadId.stderr), `status=${rBadId.status} err=${rBadId.stderr}`);

  // 5. 映射反转对偶：空数组报告零风险
  writeFileSync(join(d, 'raw-clean.json'), '[]');
  const rClean = spawnSync(process.execPath, [ADAPTER, '--root', d, '--registry-id', 'zizmor@stage4', '--bin', stubBin, '--dry-run', '--raw-report', 'raw-clean.json'], { encoding: 'utf8' });
  const cleanObs = rClean.status === 0 ? JSON.parse(rClean.stdout).observation : null;
  c.check('映射反转对偶：干净报告 errorCount===0', rClean.status === 0 && Boolean(cleanObs && cleanObs.errorCount === 0 && cleanObs.issueCount === 0), rClean.stderr);

  // 6. 越权传 --stage 退 2
  const rStage = spawnSync(process.execPath, [ADAPTER, '--root', d, '--registry-id', 'zizmor@stage4', '--stage', '4'], { encoding: 'utf8' });
  c.check('越权传 --stage 退 2 且点名禁止传入', rStage.status === 2 && /禁止传入/.test(rStage.stderr), rStage.stderr);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
finishAdapterSuite(c, 'zizmor 适配器夹具', !hasBin);
