// 工作台注水目录装配：适配器注册表模板、本地自包含插件模板与去重加载
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJsonStrict } from '../../../skill/io.mjs';
import { discoverLocalBrickPlugins } from '../../shared/brick-plugin-spec.mjs';
import { WB_PRESET_TEMPLATE_TRAITS } from '../wb-catalog.mjs';

const DG_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const SEC_ADAPTER_TOOLS = new Set(['gitleaks', 'osv-scanner', 'semgrep', 'syft', 'trivy', 'vuln-merge']);
const E2E_ADAPTER_TOOLS = new Set(['playwright', 'maestro', 'vitest']);

const UPSTREAM_GITHUB_MAP = {
  stryker: ['stryker-mutator/stryker-js', 'v8.7.1', 'v8.8.0'], gitleaks: ['gitleaks/gitleaks', 'v8.18.4', 'v8.21.2'],
  'osv-scanner': ['google/osv-scanner', 'v1.9.1', 'v1.9.2'], depcruise: ['sverweij/dependency-cruiser', 'v16.8.0', 'v16.9.0'],
  knip: ['webpro-nl/knip', 'v5.39.0', 'v5.41.0'], biome: ['biomejs/biome', 'v1.9.4', 'v1.9.4'],
  playwright: ['microsoft/playwright', 'v1.48.0', 'v1.49.1'], semgrep: ['semgrep/semgrep', 'v1.99.0', 'v1.101.0'],
  ruff: ['astral-sh/ruff', 'v0.8.2', 'v0.8.4'], pyright: ['microsoft/pyright', 'v1.1.389', 'v1.1.390'],
  vitest: ['vitest-dev/vitest', 'v2.1.6', 'v2.1.8'], shellcheck: ['koalaman/shellcheck', 'v0.10.0', 'v0.10.0'],
  hadolint: ['hadolint/hadolint', 'v2.12.0', 'v2.12.0'], actionlint: ['rhysd/actionlint', 'v1.7.4', 'v1.7.4'],
  sqlfluff: ['sqlfluff/sqlfluff', 'v3.2.5', 'v3.3.0'], maestro: ['mobile-dev-inc/Maestro', 'v1.38.1', 'v1.39.0'],
  openspec: ['Fission-AI/OpenSpec', 'v0.2.4', 'v0.3.0'], syft: ['anchore/syft', 'v1.18.0', 'v1.18.0'],
  trivy: ['aquasecurity/trivy', 'v0.58.0', 'v0.58.0'], schemathesis: ['schemathesis/schemathesis', 'v4.0.0', 'v4.0.0'],
  jscpd: ['kucherenko/jscpd', 'v4.0.5', 'v4.0.5'], typos: ['crate-ci/typos', 'v1.28.0', 'v1.28.0'],
  'dotenv-linter': ['dotenv-linter/dotenv-linter', 'v4.0.0', 'v4.0.0'], 'ast-grep': ['ast-grep/ast-grep', 'v0.32.0', 'v0.32.0'],
  beads: ['steveyegge/beads', 'v0.1.0', 'v0.1.0'], srclight: ['srclight/srclight', 'v0.25.0', 'v0.25.0'],
  codegraph: ['codegraph/codegraph', 'v1.6.0', 'v1.6.0']
};

const ADAPTER_HUMAN_META = {
  stryker: { title: '防假绿破坏性抽检', inName: '受测代码与单测', outSig: '测试能否抓出真错', outObs: '漏抓错误位置清单', slots: ['故意改坏代码看测试能否抓出', '汇总未测到与超时行号'] },
  codegraph: { title: '循环引用与波及范围', inName: '项目代码快照', outSig: '是否无死循环引用', outObs: '受波及模块清单', slots: ['模块间零死循环引用检查', '列出受本次改动影响的模块'] },
  gitleaks: { title: '密钥密码防泄漏', inName: '代码与提交历史', outSig: '是否零密码泄漏', outObs: '疑似泄漏打码位置', slots: ['拦截误写进代码的密码私钥', '导出打码后的疑似泄漏行号'] },
  'osv-scanner': { title: '第三方依赖漏洞排查', inName: '依赖锁文件清单', outSig: '是否无高危漏洞', outObs: '依赖漏洞详情表', slots: ['高危与严重依赖漏洞清零', '汇总中低风险待升级依赖'] },
  depcruise: { title: '模块跨层乱引拦截', inName: '模块引用关系', outSig: '分层边界是否合规', outObs: '违规跨层引用清单', slots: ['严禁跨目录违规互相调用', '导出违规引用调用路径'] },
  beads: { title: '任务先后顺序排期', inName: '待办任务清单', outSig: '排期是否无死锁', outObs: '推荐施工顺序表', slots: ['检查任务前置依赖无卡死', '生成可直接开工的任务队列'] },
  'fuck-u-code': { title: '代码臃肿复杂度体检', inName: '业务源码目录', outSig: '复杂度是否可控', outObs: '难懂臃肿文件清单', slots: ['揪出嵌套过深的绕脑函数', '统计扫描文件与复杂度得分'] },
  jscpd: { title: '重复粘贴代码排查', inName: '项目源码目录', outSig: '重复率是否达标', outObs: '大段重复代码位置', slots: ['拦截大段复制粘贴重复代码', '列出可提取公共函数的位置'] },
  openspec: { title: '需求规格完整度审校', inName: '需求方案草稿', outSig: '规格是否齐全', outObs: '遗漏与冲突清单', slots: ['检查需求方案有无缺项冲突'] },
  srclight: { title: '已有代码索引盘点', inName: '项目代码快照', outSig: '索引是否最新', outObs: '公共模块索引表', slots: ['核对代码索引是否同步最新', '导出可复用公共函数目录'] },
  knip: { title: '废文件与幽灵依赖清理', inName: '工程配置与源码', outSig: '是否无幽灵依赖', outObs: '废文件与闲置包表', slots: ['拦截漏写进配置的幽灵依赖', '列出无人引用的废文件与导出'] },
  'dotenv-linter': { title: '环境变量配置检查', inName: '环境配置文件', outSig: '配置格式是否合规', outObs: '漏配与重复项清单', slots: ['排查环境变量拼写与重复键', '核对示例配置与正式配置一致'] },
  playwright: { title: '网页真机点击联调', inName: '待测网页入口', outSig: '页面流程是否走通', outObs: '页面报错与闪烁项', slots: ['核心页面点击流程零报错', '排查偶发失灵的不稳定操作'] },
  maestro: { title: '安卓界面交互验收', inName: '待测安卓安装包', outSig: '点击验收是否通过', outObs: '失败步骤与闪退表', slots: ['核心界面点击流程走通检查', '记录失败与跳过的交互步骤'] },
  schemathesis: { title: '接口异常输入压测', inName: '接口文档与服务', outSig: '接口是否扛住异常', outObs: '崩溃报错复现样本', slots: ['异常参数压测零内部崩溃', '提取触发报错的请求样本'] },
  trivy: { title: '容器与部署配置体检', inName: '容器与部署文件', outSig: '部署配置是否安全', outObs: '配置风险与漏洞表', slots: ['排查容器权限过大与配置错漏', '汇总镜像漏洞与敏感信息风险'] },
  biome: { title: '代码语法快速检查', inName: '前端与脚本源码', outSig: '语法是否零报错', outObs: '语法与格式问题单', slots: ['代码语法错误数清零检查', '汇总格式警告与问题分类'] },
  'ast-grep': { title: '危险代码写法扫描', inName: '项目业务源码', outSig: '是否无禁用写法', outObs: '命中位置与代码段', slots: ['按结构精准拦截禁用写法', '导出命中行号与代码片段'] },
  ruff: { title: '后端语法快速检查', inName: '后端脚本源码', outSig: '语法是否零报错', outObs: '未定义变量与问题单', slots: ['语法错误与未定义变量清零', '汇总代码坏味道违规位置'] },
  pyright: { title: '跨文件类型核对', inName: '后端业务源码', outSig: '类型是否全部对齐', outObs: '类型不匹配行号表', slots: ['跨文件调用类型错误清零', '汇总类型警告与已查文件数'] },
  typos: { title: '英文拼写防手滑检查', inName: '代码与文档目录', outSig: '是否无拼写错词', outObs: '疑似拼错词文件表', slots: ['代码与文档英文拼写零错词', '列出含错别字的文件清单'] },
  actionlint: { title: '流水线配置语法检查', inName: '自动化流水线配置', outSig: '配置语法是否合规', outObs: '配置报错行号清单', slots: ['自动化部署脚本零语法错误', '按错误类别汇总修复提示'] }
};

function hydWbResolveAdapterUpstream(tool, adp, capDoc, upCfg) {
  const isZeroBin = (capDoc.archetype === 'knowledge-skill' || capDoc.archetype === 'aggregator') && !upCfg.repo;
  let up = UPSTREAM_GITHUB_MAP[tool];
  if (!up) {
    const range = isZeroBin ? '' : (adp.testedToolRange || 'v1.0.0');
    const fallbackRepo = isZeroBin ? '' : (upCfg.repo || `opensource/${tool}`);
    up = [fallbackRepo, range, range];
  }
  const repoSlug = isZeroBin ? '' : (upCfg.repo || up[0]);
  const repoUrl = upCfg.homepage || (repoSlug ? `https://github.com/${repoSlug}` : '');
  return { repoSlug, repoUrl, pinnedVersion: up[1], latestUpstream: up[2] };
}

function hydWbResolveAdapterCategory(tool, cardCfg) {
  if (cardCfg.category) return cardCfg.category;
  if (SEC_ADAPTER_TOOLS.has(tool)) return '安全与运维';
  if (E2E_ADAPTER_TOOLS.has(tool)) return '端侧与构建';
  return '代码护栏';
}

function hydWbResolveAdapterIoAndSlots(cardCfg, hm) {
  const inputs = Array.isArray(cardCfg.inputs) && cardCfg.inputs.length > 0
    ? cardCfg.inputs
    : [{ id: 'in_src', name: hm?.inName || '待查代码或产物', type: 'ARTIFACT' }];
  const outputs = Array.isArray(cardCfg.outputs) && cardCfg.outputs.length > 0
    ? cardCfg.outputs
    : [
        { id: 'out_sig', name: hm?.outSig || '是否通过检查', type: 'SIGNAL' },
        { id: 'out_obs', name: hm?.outObs || '问题详情报告', type: 'TEXT' }
      ];
  let slots = cardCfg.slots;
  if (!Array.isArray(slots) || slots.length === 0) {
    if (hm && Array.isArray(hm.slots)) {
      slots = hm.slots.map((lbl, i) => ({ id: `ob_${i}`, label: lbl, wired: true, boundOut: outputs[Math.min(i, outputs.length - 1)].id }));
    } else {
      slots = [{ id: 'ob_0', label: '自动执行规则检查', wired: true, boundOut: outputs[0].id }];
    }
  }
  return { inputs, outputs, slots };
}

function hydWbBuildAdapterTemplate(projectRoot, adp, tool) {
  const localCap = join(resolve(projectRoot), 'bricks', tool, 'capabilities.json');
  const capPath = existsSync(localCap) ? localCap : join(DG_ROOT, 'bricks', tool, 'capabilities.json');
  const capDoc = readJsonStrict(capPath).value || {};
  const cardCfg = (capDoc.card && typeof capDoc.card === 'object') ? capDoc.card : {};
  const upCfg = (capDoc.upstream && typeof capDoc.upstream === 'object') ? capDoc.upstream : {};
  const hm = ADAPTER_HUMAN_META[tool] || null;
  const upstream = hydWbResolveAdapterUpstream(tool, adp, capDoc, upCfg);
  const ioSlots = hydWbResolveAdapterIoAndSlots(cardCfg, hm);
  const blindTip = adp.blindSpots?.[0] ? `自动检查边界说明：${adp.blindSpots[0]}` : '外部开源规则检查节点';
  return {
    tplId: `tpl-adp-${tool}`,
    category: hydWbResolveAdapterCategory(tool, cardCfg),
    title: cardCfg.title || hm?.title || '外部工具规则检查',
    archetype: capDoc.archetype || 'scanner',
    uiExternalUrl: upCfg.uiExternalUrl || null,
    ...upstream,
    entryPath: adp.entry || `skill/adapters/${tool}.mjs`,
    brickDir: `bricks/${tool}/`,
    tip: cardCfg.summary || blindTip,
    ...ioSlots
  };
}

function hydWbSeedSeenCatalogTraits() {
  const slugs = new Set();
  const titles = new Set();
  for (const t of WB_PRESET_TEMPLATE_TRAITS) {
    if (t.repoSlug) slugs.add(t.repoSlug.toLowerCase());
    if (t.title) titles.add(t.title.trim());
  }
  return { slugs, titles };
}

function hydWbIsDuplicateTemplate(tpl, seenTraits) {
  const slug = String(tpl.repoSlug || '').trim().toLowerCase();
  const title = String(tpl.title || '').trim();
  if ((slug && seenTraits.slugs.has(slug)) || (title && seenTraits.titles.has(title))) return true;
  if (slug) seenTraits.slugs.add(slug);
  if (title) seenTraits.titles.add(title);
  return false;
}

function hydWbBuildLocalPluginTemplate(lp) {
  const cardCfg = lp.capDoc.card || {};
  const upCfg = lp.capDoc.upstream || {};
  const ioSlots = hydWbResolveAdapterIoAndSlots(cardCfg, null);
  const blindHint = lp.capDoc.blindSpots?.[0] ? `边界：${lp.capDoc.blindSpots[0]}` : '项目本地自包含开源插件';
  return {
    tplId: `tpl-adp-${lp.tool}`,
    category: hydWbResolveAdapterCategory(lp.tool, cardCfg),
    title: cardCfg.title || `${lp.tool} 本地插件`,
    archetype: lp.capDoc.archetype || 'scanner',
    uiExternalUrl: upCfg.uiExternalUrl || null,
    repoSlug: upCfg.repo || '',
    repoUrl: upCfg.homepage || (upCfg.repo ? `https://github.com/${upCfg.repo}` : ''),
    pinnedVersion: lp.capDoc.testedToolRange || 'local',
    latestUpstream: 'local',
    entryPath: lp.entryRel,
    brickDir: lp.brickDirRel,
    isLocalPlugin: true,
    tip: cardCfg.summary || blindHint,
    ...ioSlots
  };
}

function hydWbCollectRegistryTemplates(projectRoot, adapters, seenTools, seenTraits, templates) {
  for (const adp of adapters) {
    const tool = String(adp.tool || '').trim();
    if (!tool || seenTools.has(tool)) continue;
    seenTools.add(tool);
    const tpl = hydWbBuildAdapterTemplate(projectRoot, adp, tool);
    if (!hydWbIsDuplicateTemplate(tpl, seenTraits)) templates.push(tpl);
  }
}

function hydWbCollectLocalPluginTemplates(projectRoot, seenTools, seenTraits, templates) {
  for (const lp of discoverLocalBrickPlugins(projectRoot)) {
    if (!lp.tool || seenTools.has(lp.tool)) continue;
    seenTools.add(lp.tool);
    const tpl = hydWbBuildLocalPluginTemplate(lp);
    if (!hydWbIsDuplicateTemplate(tpl, seenTraits)) templates.push(tpl);
  }
}

export function loadRegisteredAdapterTemplates(projectRoot) {
  const localReg = join(resolve(projectRoot), 'adapters.registry.json');
  const regPath = existsSync(localReg) ? localReg : join(DG_ROOT, 'adapters.registry.json');
  const regRes = readJsonStrict(regPath);
  if (!regRes.ok || !Array.isArray(regRes.value?.adapters)) return [];

  const seenTools = new Set();
  const seenTraits = hydWbSeedSeenCatalogTraits();
  const templates = [];
  hydWbCollectRegistryTemplates(projectRoot, regRes.value.adapters, seenTools, seenTraits, templates);
  hydWbCollectLocalPluginTemplates(projectRoot, seenTools, seenTraits, templates);
  return templates;
}
