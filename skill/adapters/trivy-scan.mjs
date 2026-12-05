// 适配器 · Trivy IaC/Dockerfile/文件系统安全配置与漏洞观测（Adapter Protocol v1.1 · 委托 _shared.mjs）
import { runAdapter } from './_shared.mjs';

const str = (v) => String(v || '');

function mapMisconfig(m) {
  if (m.Status && m.Status !== 'FAIL') return null;
  return { id: str(m.ID), severity: str(m.Severity), title: str(m.Title) };
}

function pushTrivyItems(items, kind, target, mapItem, findings) {
  let count = 0;
  for (const item of items) {
    const entry = mapItem(item);
    if (!entry) continue;
    count++;
    findings.push({ kind, target, ...entry });
  }
  return count;
}

function collectTrivyResults(results) {
  let misconfigCount = 0;
  let vulnCount = 0;
  let secretCount = 0;
  const findings = [];
  for (const res of results) {
    const target = str(res.Target);
    misconfigCount += pushTrivyItems(res.Misconfigurations ?? [], 'misconfig', target, mapMisconfig, findings);
    vulnCount += pushTrivyItems(res.Vulnerabilities ?? [], 'vuln', target, (v) => ({ id: str(v.VulnerabilityID), severity: str(v.Severity), pkg: str(v.PkgName) }), findings);
    secretCount += pushTrivyItems(res.Secrets ?? [], 'secret', target, (s) => ({ id: str(s.RuleID), severity: str(s.Severity), title: str(s.Title) }), findings);
  }
  return { misconfigCount, vulnCount, secretCount, findings };
}

runAdapter({
  tool: 'trivy',
  defaultRole: 'hard',
  degradedTo: '人工审查 Dockerfile、容器配置与 IaC 清单中的高危配置项',
  collect(ctx) {
    let rawText = ctx.readRawOverride('--raw-report');
    if (rawText === null) {
      const r = ctx.runBin(['fs', '--scanners', ctx.arg('--scanners', 'misconfig'), '--format', 'json', '--quiet', ctx.arg('--target', '.')]);
      if (r.error || (r.status !== 0 && r.status !== 1)) ctx.fail(3, 'trivy fs 执行失败：' + (r.stderr || r.error?.message));
      rawText = r.stdout || '';
    }
    const parsed = ctx.parseJsonOrFail(rawText, 'Trivy');
    if (!parsed || typeof parsed !== 'object' || (!Array.isArray(parsed.Results) && typeof parsed.SchemaVersion !== 'number')) {
      ctx.fail(3, 'Trivy 报告缺少 Results / SchemaVersion 字段');
    }
    const results = Array.isArray(parsed.Results) ? parsed.Results : [];
    const { misconfigCount, vulnCount, secretCount, findings } = collectTrivyResults(results);
    const observation = { targetCount: results.length, misconfigCount, vulnCount, secretCount, totalFindings: misconfigCount + vulnCount + secretCount, findings: findings.slice(0, 100) };
    return {
      rawJson: parsed,
      observation,
      claimText: `Trivy 检出配置缺陷 ${misconfigCount}、漏洞 ${vulnCount}、密钥 ${secretCount}，明细见 ${ctx.obsRelPath}`,
      summaryLog: `misconfig=${misconfigCount}, vuln=${vulnCount}`
    };
  }
});
