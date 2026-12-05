// 工作流依赖条目解析、路径推导与共享底座补齐提示词构造
import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJsonStrict } from '../../../../skill/io.mjs';

export const DG_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

const BUILTIN_ZERO_DEP_TPLS = new Set([
  'tpl-blank', 'tpl-router-rule', 'tpl-router-ai', 'tpl-deai-polish', 'tpl-prompt-gen', 'tpl-anti-slop', 'tpl-human-gate'
]);
const KNOWN_TEMPLATE_BINS = {
  'tpl-openspec': { id: 'openspec', bin: 'openspec', repo: 'Fission-AI/OpenSpec', kind: 'npm-cli', pkg: '@fission-ai/openspec' },
  'tpl-biome-knip': { id: 'biome', bin: 'biome', repo: 'biomejs/biome', kind: 'npm-cli', pkg: '@biomejs/biome' },
  'tpl-gradle': { id: 'gradle', bin: 'gradle', repo: 'gradle/gradle', kind: 'archive-bin' },
  'tpl-maestro': { id: 'maestro', bin: 'maestro', repo: 'mobile-dev-inc/Maestro', kind: 'archive-bin' },
  'tpl-playwright': { id: 'playwright', bin: 'playwright', repo: 'microsoft/playwright', kind: 'npm-cli', pkg: '@playwright/test' },
  'tpl-gitleaks': { id: 'gitleaks', bin: 'gitleaks', repo: 'gitleaks/gitleaks', kind: 'archive-bin' }
};
export const BUILTIN_CATALOG_PACK_SPECS = {
  'pack-core-logic': { id: 'pack-core-logic', name: '核心纯逻辑工作流', nodes: [{ id: 'cl-1', tplId: 'tpl-anti-slop' }, { id: 'cl-2', tplId: 'tpl-router-rule' }, { id: 'cl-3', tplId: 'tpl-prompt-gen' }] },
  'pack-api-guard': { id: 'pack-api-guard', name: '接口与密钥工作流', nodes: [{ id: 'ag-1', tplId: 'tpl-anti-slop' }, { id: 'ag-2', tplId: 'tpl-gitleaks', title: '密钥密码防泄漏', repoSlug: 'gitleaks/gitleaks', pinnedVersion: 'v8.18.4' }, { id: 'ag-3', tplId: 'tpl-router-rule' }] },
  'pack-android': { id: 'pack-android', name: '安卓应用工作流', nodes: [{ id: 'n-guard', tplId: 'tpl-anti-slop' }, { id: 'n-gradle', tplId: 'tpl-gradle', title: '安卓安装包构建', repoSlug: 'gradle/gradle', pinnedVersion: 'v8.10.2' }, { id: 'n-maestro', tplId: 'tpl-maestro', title: '安卓界面交互验收', repoSlug: 'mobile-dev-inc/Maestro', pinnedVersion: 'v1.38.1' }] },
  'pack-polish-loop': { id: 'pack-polish-loop', name: '去 AI 味润色工作流', nodes: [{ id: 'p-spec', tplId: 'tpl-openspec', title: '需求规格审校', repoSlug: 'Fission-AI/OpenSpec', pinnedVersion: 'v0.2.4' }, { id: 'p-loop', tplId: 'tpl-deai-polish' }, { id: 'p-final', tplId: 'tpl-prompt-gen' }] },
  'pack-web': { id: 'pack-web', name: '网页全栈工作流', nodes: [{ id: 'w-1', tplId: 'tpl-anti-slop' }, { id: 'w-2', tplId: 'tpl-biome-knip', title: '语法与死代码检查', repoSlug: 'biomejs/biome', pinnedVersion: 'v1.9.4' }, { id: 'w-3', tplId: 'tpl-router-rule' }, { id: 'w-4', tplId: 'tpl-playwright', title: '网页真机点击联调', repoSlug: 'microsoft/playwright', pinnedVersion: 'v1.48.0' }, { id: 'w-5', tplId: 'tpl-prompt-gen' }] },
  'pack-release': { id: 'pack-release', name: '上线安全工作流', nodes: [{ id: 'r-1', tplId: 'tpl-gitleaks', title: '密钥密码防泄漏', repoSlug: 'gitleaks/gitleaks', pinnedVersion: 'v8.18.4' }, { id: 'r-2', tplId: 'tpl-router-ai' }] }
};

export const sanitizeId = (s) => String(s || 'default').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'default';
export const normalizeDepVer = (v) => String(v || '').trim().replace(/^v/i, '');
export const versionsMatch = (want, have) => {
  const w = normalizeDepVer(want), h = normalizeDepVer(have);
  return !w || !h || w === h;
};
export const isNpmLibItem = (it) => Boolean(it && it.pkg && (it.kind === 'npm-lib' || (it.kind === 'npm' && !it.bin)));
export const isNpmCliItem = (it) => Boolean(it && it.pkg && (it.kind === 'npm-cli' || (it.kind === 'npm' && it.bin)));

export function getWorkflowDepsPaths(projectRoot, packId, platform = process.platform) {
  const root = resolve(projectRoot);
  const safeId = sanitizeId(packId);
  const relDir = `workflows/.deps/${safeId}`;
  const absDir = join(root, 'workflows', '.deps', safeId);
  return {
    safeId, relDir, absDir,
    manifestPath: join(absDir, 'manifest.json'),
    planPath: join(absDir, 'PROVISION-PLAN.json'),
    refreshStampPath: join(absDir, '.refresh-stamp.json'),
    binDir: join(absDir, '.bin'),
    distsDir: join(absDir, 'dists'),
    gradleHomeDir: join(absDir, '.gradle-home'),
    npmBinDir: join(absDir, 'npm', 'node_modules', '.bin'),
    venvBinDir: platform === 'win32' ? join(absDir, 'venv', 'Scripts') : join(absDir, 'venv', 'bin'),
    reposDir: join(absDir, 'repos')
  };
}

export function getSharedWorkflowDepsPaths(projectRoot, platform = process.platform) {
  return getWorkflowDepsPaths(projectRoot, '_shared', platform);
}

export function findExecutableInDirs(binName, searchDirs, platform = process.platform) {
  if (!binName) return null;
  const exts = platform === 'win32'
    ? (/\.(exe|cmd|bat|com|ps1)$/i.test(binName) ? [''] : ['.exe', '.cmd', '.bat', '.com', '.ps1'])
    : [''];
  for (const dir of searchDirs) {
    if (!dir || !existsSync(dir)) continue;
    for (const ext of exts) {
      const p = join(dir, binName + ext);
      if (existsSync(p)) return p;
    }
  }
  return null;
}

export function isNonEmptyRepoDir(dir) {
  if (!dir || !existsSync(dir)) return false;
  try {
    if (!statSync(dir).isDirectory()) return false;
    return existsSync(join(dir, '.git')) || readdirSync(dir).length > 0;
  } catch (err) {
    void err;
    return false;
  }
}

function readBrickMeta(projectRoot, toolName) {
  if (!toolName) return null;
  const localCap = join(resolve(projectRoot), 'bricks', toolName, 'capabilities.json');
  const capPath = existsSync(localCap) ? localCap : join(DG_ROOT, 'bricks', toolName, 'capabilities.json');
  if (!existsSync(capPath)) return null;
  const r = readJsonStrict(capPath);
  return r.ok && r.value ? r.value : null;
}

function wfdInferDepKind(rawKind, pkg, bin) {
  if (rawKind) return String(rawKind);
  if (!pkg) return 'git';
  return bin ? 'npm-cli' : 'npm-lib';
}

function wfdBuildNormalizedDepEntry(id, raw, nodeId) {
  const repo = String(raw.repo || raw.repoSlug || '').trim();
  const pkg = String(raw.pkg || raw.package || '').trim();
  const bin = raw.kind === 'npm-lib' ? '' : String(raw.bin || '').trim();
  const defaultRepoUrl = repo ? `https://github.com/${repo}` : '';
  return {
    id,
    title: String(raw.title || id),
    nodeIds: nodeId ? [nodeId] : [],
    repo,
    repoUrl: String(raw.repoUrl || defaultRepoUrl),
    version: String(raw.version || raw.pinnedVersion || '').trim(),
    kind: wfdInferDepKind(raw.kind, pkg, bin),
    bin,
    pkg,
    installCmd: String(raw.installCmd || '').trim(),
    allowHostEnv: raw.allowHostEnv !== false
  };
}

function wfdAddDepRecord(byId, raw, nodeId = null) {
  if (!raw || typeof raw !== 'object') return;
  const id = String(raw.id || raw.tool || raw.bin || '').trim();
  if (!id) return;
  const existing = byId.get(id);
  if (existing) {
    if (nodeId && !existing.nodeIds.includes(nodeId)) existing.nodeIds.push(nodeId);
    return;
  }
  byId.set(id, wfdBuildNormalizedDepEntry(id, raw, nodeId));
}

function wfdResolveToolBrickDep(root, nd, toolName) {
  const cap = readBrickMeta(root, toolName);
  if (cap && (cap.archetype === 'knowledge-skill' || cap.archetype === 'aggregator') && !cap.install) {
    return null;
  }
  const inst = (cap && cap.install && typeof cap.install === 'object') ? cap.install : {};
  const up = (cap && cap.upstream && typeof cap.upstream === 'object') ? cap.upstream : {};
  return {
    id: toolName,
    title: nd.title || cap?.card?.title || toolName,
    repo: inst.repo || up.repo || nd.repoSlug || '',
    version: inst.version || nd.pinnedVersion || '',
    kind: inst.kind || 'archive-bin',
    bin: inst.bin !== undefined ? inst.bin : toolName,
    pkg: inst.pkg || inst.package || '',
    installCmd: inst.installCmd || '',
    allowHostEnv: inst.allowHostEnv !== false
  };
}

function wfdCollectFallbackNodeDep(root, nd, byId) {
  const known = KNOWN_TEMPLATE_BINS[nd.tplId];
  if (known) {
    wfdAddDepRecord(byId, { ...known, title: nd.title || known.id, version: nd.pinnedVersion || '' }, nd.id);
    return;
  }
  const adpMatch = typeof nd.tplId === 'string' ? nd.tplId.match(/^tpl-adp-(.+)$/) : null;
  const toolName = nd.tool || nd.exec?.tool || (adpMatch ? adpMatch[1] : '');
  if (toolName) {
    const brickDep = wfdResolveToolBrickDep(root, nd, toolName);
    if (brickDep) wfdAddDepRecord(byId, brickDep, nd.id);
    return;
  }
  if (nd.requiresDep !== true && (!nd.repoSlug || nd.requiresDep === false)) return;
  const slugId = (nd.repoSlug ? nd.repoSlug.split('/').pop() : nd.id).toLowerCase();
  wfdAddDepRecord(byId, {
    id: slugId, title: nd.title || slugId, repo: nd.repoSlug || '',
    repoUrl: nd.repoUrl || '', version: nd.pinnedVersion || '', kind: 'git', bin: nd.bin || ''
  }, nd.id);
}

function wfdCollectNodeDepItems(root, nd, byId) {
  if (!nd || nd.bypassed || nd.isBlank || nd.isBoundary) return;
  if (nd.isSubgraph && nd.subgraph && Array.isArray(nd.subgraph.nodes)) {
    for (const sub of resolveWorkflowDepItems(root, nd.subgraph)) wfdAddDepRecord(byId, sub, nd.id);
    return;
  }
  if (BUILTIN_ZERO_DEP_TPLS.has(nd.tplId) && !nd.installSpec && !Array.isArray(nd.deps)) return;
  if (Array.isArray(nd.deps)) {
    for (const d of nd.deps) wfdAddDepRecord(byId, d, nd.id);
    return;
  }
  if (nd.installSpec && typeof nd.installSpec === 'object') {
    wfdAddDepRecord(byId, {
      id: nd.installSpec.id || nd.id, title: nd.title,
      repoSlug: nd.repoSlug, pinnedVersion: nd.pinnedVersion, ...nd.installSpec
    }, nd.id);
    return;
  }
  wfdCollectFallbackNodeDep(root, nd, byId);
}

export function resolveWorkflowDepItems(projectRoot, pack) {
  if (!pack || typeof pack !== 'object') return [];
  const root = resolve(projectRoot || process.cwd());
  const byId = new Map();
  if (Array.isArray(pack.deps)) {
    for (const d of pack.deps) wfdAddDepRecord(byId, d, null);
  }
  const nodes = Array.isArray(pack.nodes) ? pack.nodes : [];
  for (const nd of nodes) wfdCollectNodeDepItems(root, nd, byId);
  return [...byId.values()];
}

function wfdFormatMissingDepHint(m, packId, sharedRelDir, cliRel, cleanVer) {
  if (m.installCmd) return `执行 \`${m.installCmd}\``;
  const verFlag = cleanVer ? ` --version ${cleanVer}` : '';
  if (isNpmLibItem(m)) {
    return `[npm-lib 纯库] 一键执行 \`node ${cliRel} install-npm --project . --workflow ${packId} --id ${m.id} --kind npm-lib --pkg ${m.pkg}${verFlag}\`（自动以 --save-exact 装入 ${sharedRelDir}/npm 并校验落盘，严禁手敲 --no-save 或生成 dists/*.bat）`;
  }
  if (isNpmCliItem(m)) {
    return `[npm-cli 独立工具舱] 一键执行 \`node ${cliRel} install-npm --project . --workflow ${packId} --id ${m.id} --kind npm-cli --pkg ${m.pkg}${verFlag} --bin ${m.bin || m.id}\`（自动装入独立隔离舱 ${sharedRelDir}/npm-cells/${sanitizeId(m.id)}/ 避免 vite 等 peer 冲突、自愈 esbuild、生成带 NODE_PATH 的 .bin 启动器并完成验真）`;
  }
  if (m.repoUrl) return `落盘至 \`${sharedRelDir}/repos/${m.id}\` 并生成 \`${sharedRelDir}/.bin\` 启动器`;
  return `补齐可执行工具 \`${m.bin || m.id}\``;
}

export function buildProvisionAgentPrompt(pack, relDepsDir, sharedRelDir, missing) {
  const packId = sanitizeId((pack && pack.id) || 'default');
  const name = (pack && pack.name) || packId || '当前工作流';
  const cliRel = `${sharedRelDir}/dg-deps-cli.mjs`;
  if (!missing.length) {
    return `工作流「${name}」所需的外部项目与环境依赖已全部就位（共享池：${sharedRelDir}，工作流目录：${relDepsDir}）。`;
  }
  const lines = [
    `请为工作流「${name}」在后台补齐以下 ${missing.length} 项开源项目与运行环境依赖，统一装入跨工作流共享底座池 \`${sharedRelDir}/\`（已预置零外部依赖自包含 CLI \`${cliRel}\`，自动维护 \`${sharedRelDir}/{.bin,dists,repos,npm}\` 四大目录，一次安装全局复用）：`
  ];
  for (const m of missing) {
    const ver = m.version ? ` (${m.version})` : '';
    const src = m.repoUrl ? ` · ${m.repoUrl}` : '';
    const hint = wfdFormatMissingDepHint(m, packId, sharedRelDir, cliRel, normalizeDepVer(m.version));
    lines.push(`- **${m.title}** (\`${m.id}\`${ver})${src} → ${hint}`);
  }
  const sample = missing.find((x) => !isNpmLibItem(x)) || missing[0];
  const sampleBin = sample.bin || sample.id;
  const sampleVer = normalizeDepVer(sample.version) || 'latest';
  lines.push(
    '',
    '### Windows 11 共享池防坑硬规约（必读 · 统一调用工作区自包含 CLI）',
    `1. **禁用原生 curl/Invoke-WebRequest，规避 Schannel 与脏 Git 索引**：Windows Schannel 易报 \`SEC_E_NO_CREDENTIALS\` 且大仓完整 clone 易断连残留 24000+ 条 \`D \` 脏记录与 \`.git/index.lock\`。Git 命令统一加 \`-c core.longpaths=true -c http.sslBackend=openssl\`（有代理时显式加 \`-c http.proxy=... -c https.proxy=...\`）；优先下载 tag tarball 解压，随后执行 \`node ${cliRel} repair-git --repo ${sharedRelDir}/repos/${sample.id}\` 清理陈旧 \`index.lock\` 并仅执行 \`read-tree --reset HEAD\`（严禁 \`git add -A\`）确保零 \`D \` 脏记录。`,
    `2. **大体积压缩包 1 MiB HTTP Range 分块断点续传**：下载大体积发行包（如 Gradle zip）须运行 \`node ${cliRel} download --url <url> --dest ${sharedRelDir}/dists/<file>\` 或导入 \`./${cliRel}\` 的 \`downloadWithRangeResume\`（默认 \`1 MiB = 1048576\` 字节 \`Range\` 分块、支持 302/307 跳转、\`.part\` 断点续传、单块最多 8 次指数退避重试、字节长度与 SHA-256 校验通过后原子重命名）。`,
    `3. **严禁 --no-save，按 npm-lib / npm-cli 独立工具舱 / archive-bin 分舱隔离**：严禁手敲 \`npm install --no-save\`（会导致共享目录已装包被卸载清空！）；\`npm-lib\` 与 \`npm-cli\` 统一调用 \`node ${cliRel} install-npm\`（\`npm-cli\` 自动装入 \`${sharedRelDir}/npm-cells/<id>/\` 独立隔离舱彻底杜绝 vite 6/8 等 peer 冲突并自动注入 \`NODE_PATH\`）；独立发行包执行 \`node ${cliRel} write-launchers --project . --bin ${sampleBin} --dist <dist-dir>\` 生成 100% 纯 ASCII + CRLF 三入口启动器（\`%~dp0\` 相对解析，Gradle 自动绑定可写 \`GRADLE_USER_HOME\` 至 \`${sharedRelDir}/.gradle-home\`）。`,
    `4. **双层 \`manifest.json\` 落盘与免 401 本地 CLI 刷新**：严禁直接请求 \`http://127.0.0.1:3200/\`（会撞 \`401 Unauthorized\`）。自检通过后运行免鉴权本地命令 \`node ${cliRel} mark-ready --project . --workflow ${packId} --id ${sample.id} --version ${sampleVer} --detected-version ${sampleVer}\`（单包名称用 \`--label\` 仅写条目自身，绝不覆盖工作流顶层 \`label\`；亦可执行 \`node ${cliRel} refresh --project . --workflow ${packId}\`），原子更新双层 \`manifest.json\` 与 \`.refresh-stamp.json\`。`
  );
  return lines.join('\n');
}
