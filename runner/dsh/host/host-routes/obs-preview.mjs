// DSH HTTP 节点检查观测预览与适配器元数据兜底渲染路由
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeSlashes } from '../../deps/index.mjs';
import { sendJson } from '../http-utils.mjs';

const DONEGATE_INSTALL_ROOT = fileURLToPath(new URL('../../../..', import.meta.url));

const HR_OBS_TOOL_ALIASES = {
  'stryker-js': 'stryker',
  'dependency-cruiser': 'depcruise',
  'gitleaks-secrets': 'gitleaks',
  'gitleaks-scan': 'gitleaks',
  'biome-knip': 'biome',
  'osv-vuln': 'osv-scanner'
};

const HR_OBS_HUMAN_META = {
  gitleaks: ['密钥密码防泄漏', '扫描代码与提交历史，拦截误写进仓库的 API 密钥、私钥与数据库口令。'],
  stryker: ['防假绿破坏性抽检', '故意制造细微代码变异，检验现有测试能否真正抓出错误而非空跑假绿。'],
  codegraph: ['循环引用与波及范围', '分析模块静态引用关系，拦截死循环依赖并列出改动波及的下游模块。'],
  'osv-scanner': ['第三方依赖漏洞排查', '扫描依赖锁文件清单，排查高危与严重已知开源安全漏洞。'],
  depcruise: ['模块跨层乱引拦截', '核验项目目录分层边界，拦截违规跨目录反向引用。'],
  beads: ['任务先后顺序排期', '检查待办任务前置依赖是否无死锁，生成可直接施工的任务顺序。'],
  'fuck-u-code': ['代码臃肿复杂度体检', '统计源码函数嵌套深度与复杂度得分，定位臃肿难维护文件。'],
  jscpd: ['重复粘贴代码排查', '检测大段复制粘贴重复代码块，提示可提取公共函数的位置。'],
  openspec: ['需求规格完整度审校', '在动工前检查需求方案草稿是否存在遗漏或前后冲突。'],
  srclight: ['已有代码索引盘点', '核对项目公共函数索引是否同步最新，避免重复造轮子。'],
  knip: ['废文件与幽灵依赖清理', '排查未声明的幽灵依赖以及无人引用的闲置文件与导出。'],
  'dotenv-linter': ['环境变量配置检查', '检查环境变量配置文件格式、拼写重复键及示例配置一致性。'],
  playwright: ['网页真机点击联调', '启动真实无头浏览器执行关键页面点击流程并捕获控制台报错。'],
  maestro: ['安卓界面交互验收', '驱动移动端模拟器执行核心界面交互流程并捕获闪退步骤。'],
  schemathesis: ['接口异常输入压测', '根据接口文档自动构造边界与异常参数，检验服务端是否零内部崩溃。'],
  trivy: ['容器与部署配置体检', '排查容器镜像漏洞、权限过大与部署配置错漏。'],
  biome: ['代码语法快速检查', '快速扫描前端与脚本源码语法错误及可疑坏味道写法。'],
  'ast-grep': ['危险代码写法扫描', '按语法结构精准匹配并拦截项目禁用的危险代码模式。'],
  ruff: ['后端语法快速检查', '快速检查 Python 源码语法错误、未定义变量与代码规范问题。'],
  pyright: ['跨文件类型核对', '执行跨文件静态类型推导与参数返回类型一致性核验。'],
  typos: ['英文拼写防手滑检查', '扫描代码标识符与文档中的常见英文拼写手误。'],
  actionlint: ['流水线配置语法检查', '静态校验自动化部署流水线配置语法与上下文变量合法性。']
};

function hrObsReadFileMaybe(absPath) {
  if (!existsSync(absPath)) return '';
  try {
    return readFileSync(absPath, 'utf8');
  } catch (err) {
    void err;
    return '';
  }
}

function hrObsParseJsonMaybe(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch (err) {
    void err;
    return null;
  }
}

function hrObsEntryMatchesQuery(adp, capDoc, q, canon) {
  const toolLower = String(adp.tool || '').toLowerCase();
  const idBase = String(adp.id || '').split('@')[0].toLowerCase();
  const entryStem = basename(String(adp.entry || ''), '.mjs').toLowerCase();
  if (toolLower === canon || idBase === canon || entryStem === canon) return true;
  if (q && (toolLower.startsWith(`${q}-`) || q.startsWith(`${toolLower}-`))) return true;
  const repoTail = String(capDoc?.upstream?.repo || '').split('/').pop().toLowerCase();
  const binName = String(capDoc?.cli?.bin || capDoc?.install?.bin || '').toLowerCase();
  return Boolean(q && (repoTail === q || binName === q));
}

function hrObsMatchInstallAdapter(rawTool) {
  const q = String(rawTool || '').trim().toLowerCase().replace(/^tpl-(?:adp-)?/, '');
  const canon = HR_OBS_TOOL_ALIASES[q] || q;
  if (canon === 'anti-slop') {
    const entryRelPath = 'skill/check-commit-hygiene.mjs';
    return {
      toolKey: 'anti-slop', entryStem: 'check-commit-hygiene',
      title: '防 AI 手搓护栏套件',
      summary: '内置四维提交卫生与代码质量护栏：自动拦截空 catch、越界私引、超限复杂度与压行写法。',
      blindSpots: [], capRelPath: '', capText: '',
      entryRelPath, entryText: hrObsReadFileMaybe(join(DONEGATE_INSTALL_ROOT, entryRelPath)).slice(0, 24000)
    };
  }
  const regDoc = hrObsParseJsonMaybe(hrObsReadFileMaybe(join(DONEGATE_INSTALL_ROOT, 'adapters.registry.json')));
  for (const adp of (regDoc?.adapters || [])) {
    const capRelPath = `bricks/${adp.tool}/capabilities.json`;
    const capText = hrObsReadFileMaybe(join(DONEGATE_INSTALL_ROOT, capRelPath));
    const capDoc = hrObsParseJsonMaybe(capText);
    if (!hrObsEntryMatchesQuery(adp, capDoc, q, canon)) continue;
    const entryRelPath = adp.entry || `skill/adapters/${adp.tool}.mjs`;
    const entryText = hrObsReadFileMaybe(join(DONEGATE_INSTALL_ROOT, entryRelPath));
    const hm = HR_OBS_HUMAN_META[adp.tool] || null;
    return {
      toolKey: adp.tool,
      entryStem: basename(entryRelPath, '.mjs'),
      title: capDoc?.card?.title || hm?.[0] || `${adp.tool} 检查节点`,
      summary: capDoc?.card?.summary || hm?.[1] || '按注册表规范执行客观工具检查并生成结构化报告。',
      blindSpots: Array.isArray(adp.blindSpots) ? adp.blindSpots : [],
      capRelPath: capText ? capRelPath : '',
      capText,
      entryRelPath: entryText ? entryRelPath : '',
      entryText: entryText.slice(0, 24000)
    };
  }
  const fallbackHm = HR_OBS_HUMAN_META[canon] || null;
  return {
    toolKey: canon || 'node', entryStem: canon || 'node',
    title: fallbackHm?.[0] || (canon ? `${canon} 检查节点` : '工作流检查节点'),
    summary: fallbackHm?.[1] || '执行该工作流节点的规则校验并记录结构化检查结果。',
    blindSpots: [], capRelPath: '', capText: '', entryRelPath: '', entryText: ''
  };
}

function hrObsFindExistingWorkspaceReport(root, rawTool, spec) {
  const keys = [...new Set([rawTool, spec.toolKey, spec.entryStem]
    .map((x) => String(x || '').replace(/[^a-zA-Z0-9._-]/g, ''))
    .filter((k) => Boolean(k) && k !== '.' && k !== '..' && !k.includes('..')))];
  for (const k of keys) {
    for (const file of ['observation.json', 'claim.json']) {
      const rel = `.donegate/adapters/${k}/${file}`;
      const abs = join(root, rel);
      if (existsSync(abs)) return { sourcePath: rel, content: readFileSync(abs, 'utf8').slice(0, 65536) };
    }
  }
  return null;
}

function hrObsBuildFallbackRecordMd(root, rawTool, nodeId, tel, spec) {
  const rawKey = spec.toolKey || rawTool || nodeId || 'node';
  const safeKey = String(rawKey).replace(/[^a-zA-Z0-9._-]/g, '-').replace(/\.\.+/g, '-').replace(/^-+|-+$/g, '') || 'node';
  const relPreview = `.donegate/previews/${safeKey}-record.md`;

  const lines = [
    `# ${spec.title} · 检查记录`,
    '',
    '## 这个节点是做什么的',
    spec.summary,
    ...spec.blindSpots.map((b) => `- 检查边界说明：${b}`),
    '',
    '## 当前项目的检查状态',
    `- 当前尚未在本项目中运行过「${spec.title}」，因此暂未生成 \`.donegate/adapters/${spec.toolKey}/observation.json\` 正式检查报告。`,
    '- 点击工作台顶栏「▶ 运行检查」或开启「🌙 挂机」执行后，系统会自动在此处展示最近一次真实检查报告。'
  ];
  if (tel) lines.push('', '### 最近一次运行遥测摘要', '```json', JSON.stringify(tel, null, 2), '```');
  if (spec.capText) lines.push('', `## 检查规则配置（${spec.capRelPath}）`, '```json', spec.capText.trim(), '```');
  if (spec.entryText) lines.push('', `## 适配器执行源码（${spec.entryRelPath}）`, '```js', spec.entryText.trim(), '```');

  const content = lines.join('\n') + '\n';
  const previewsBase = resolve(root, '.donegate', 'previews');
  const absPreview = resolve(root, relPreview);
  const relToBase = normalizeSlashes(relative(previewsBase, absPreview));
  if (relToBase && !relToBase.startsWith('..') && !isAbsolute(relative(previewsBase, absPreview))) {
    try {
      mkdirSync(previewsBase, { recursive: true });
      writeFileSync(absPreview, content, 'utf8');
    } catch (err) { void err; }
  }
  return { sourcePath: relPreview, content: content.slice(0, 65536) };
}

export function hrHandleObservationPreviewRoute(req, res, root, hub) {
  const u = new URL(req.url || '/', 'http://127.0.0.1');
  const rawToolParam = String(u.searchParams.get('tool') || '').trim();
  if (rawToolParam && (/[/\\]/.test(rawToolParam) || rawToolParam.includes('..'))) {
    sendJson(res, 400, { ok: false, error: '非法的 tool 参数（禁止路径穿越）' });
    return true;
  }
  const rawTool = rawToolParam.replace(/[^a-zA-Z0-9._-]/g, '');
  const tool = (rawTool === '.' || rawTool === '..' || rawTool.includes('..')) ? '' : rawTool;
  const nodeId = String(u.searchParams.get('nodeId') || '');
  const tel = nodeId ? (hub.nodeTelemetry.get(nodeId) || null) : null;
  const spec = hrObsMatchInstallAdapter(tool);
  const existing = hrObsFindExistingWorkspaceReport(root, tool, spec);
  if (existing) {
    sendJson(res, 200, { ok: true, sourcePath: existing.sourcePath, content: existing.content, telemetry: tel });
    return true;
  }
  const fallback = hrObsBuildFallbackRecordMd(root, tool, nodeId, tel, spec);
  sendJson(res, 200, { ok: true, sourcePath: fallback.sourcePath, content: fallback.content, telemetry: tel });
  return true;
}
