// 适配器 · zizmor GitHub Actions 工作流供应链与注入安全静态审计观测（Adapter Protocol v1.1 · 委托 _shared.mjs）
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { runAdapter } from './_shared.mjs';

function extractFindingFile(item) {
  const locs = Array.isArray(item.locations) ? item.locations : [];
  for (const loc of locs) {
    const p = loc?.symbolic?.key?.Local?.verbatim_path || loc?.symbolic?.key?.Local?.given_path;
    if (typeof p === 'string' && p.trim()) return p.trim();
  }
  return '';
}

function tallyZizmorFindings(items, fail) {
  const byIdent = {};
  const fileSet = new Set();
  let highCount = 0, mediumCount = 0, lowCount = 0, infoCount = 0;
  for (const item of items) {
    if (!item || typeof item !== 'object' || typeof item.ident !== 'string') {
      fail(3, 'zizmor 报告条目缺少 ident 字段');
    }
    const sev = String(item.determinations?.severity || 'Unknown').toLowerCase();
    if (sev === 'high') highCount++;
    else if (sev === 'medium') mediumCount++;
    else if (sev === 'low') lowCount++;
    else infoCount++;
    byIdent[item.ident] = (byIdent[item.ident] || 0) + 1;
    const f = extractFindingFile(item);
    if (f) fileSet.add(f);
  }
  return {
    errorCount: highCount + mediumCount,
    warningCount: lowCount + infoCount,
    issueCount: items.length,
    highCount,
    mediumCount,
    lowCount,
    workflowFilesWithIssues: fileSet.size,
    byIdent
  };
}

runAdapter({
  tool: 'zizmor',
  defaultRole: 'soft',
  degradedTo: '人工审查 .github/workflows/*.yml 的模板注入、未锁定 SHA 引用与凭证持久化风险',
  collect(ctx) {
    let rawText = ctx.readRawOverride('--raw-report');
    if (rawText === null) {
      const wfDir = join(ctx.rootDir, '.github', 'workflows');
      if (!existsSync(wfDir)) ctx.fail(3, '目标项目不存在 .github/workflows 目录，无法运行 zizmor');
      const r = ctx.runBin(['--offline', '--format', 'json', '.github/workflows']);
      const outTrim = (r.stdout || '').trim();
      if (r.error || (r.status !== 0 && !outTrim.startsWith('['))) {
        ctx.fail(3, 'zizmor 执行失败：' + (r.stderr || r.error?.message));
      }
      rawText = outTrim || '[]';
    }
    const parsed = ctx.parseJsonOrFail(rawText, 'zizmor');
    if (!Array.isArray(parsed)) ctx.fail(3, 'zizmor 报告顶层必须是数组');
    const observation = tallyZizmorFindings(parsed, ctx.fail);
    return {
      rawJson: parsed,
      observation,
      claimText: `zizmor ${ctx.toolVer} 审计 GitHub Actions 检出中高危安全错误 ${observation.errorCount} 处、低危提示 ${observation.warningCount} 处（共 ${observation.issueCount} 项），明细见 ${ctx.obsRelPath}`,
      summaryLog: `errors=${observation.errorCount}, warnings=${observation.warningCount}, issues=${observation.issueCount}`
    };
  }
});
