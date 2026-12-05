// 工作台注水工作区扫描：相邻只读参考工作区发现与声明式 .workflow.json 包加载
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJsonStrict } from '../../../skill/io.mjs';

const DG_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

export function scanSiblingWorkspaces(projectRoot) {
  const absRoot = resolve(projectRoot);
  const parentDir = dirname(absRoot);
  const out = [];
  try {
    for (const ent of readdirSync(parentDir, { withFileTypes: true })) {
      if (!ent.isDirectory() || ent.name.startsWith('.') || ent.name.startsWith('_')) continue;
      const full = join(parentDir, ent.name);
      if (resolve(full) === absRoot) continue;
      const hasMarker = existsSync(join(full, 'contracts')) || existsSync(join(full, '.donegate')) ||
        existsSync(join(full, 'package.json')) || existsSync(join(full, 'pyproject.toml'));
      if (!hasMarker) continue;
      out.push({
        id: `sib-${ent.name.replace(/[^A-Za-z0-9_-]/g, '-')}`,
        name: `相邻仓：${ent.name}`,
        repoSlug: `sibling/${ent.name}`,
        isHost: false,
        readonly: true,
        tip: `同级目录只读参考工作区（../${ent.name}）：可作为汇总节点引入或复制卡片结构`,
        nodes: [{
          id: `sib-n-${ent.name.slice(0, 8)}`, step: '外仓', title: `${ent.name} 核心入口`,
          tip: `位于 ../${ent.name}/ 的相邻工程目录`, scopePaths: [`../${ent.name}/`],
          bypassed: false, collapsed: false, expanded: true, x: 80, y: 120, w: 252, h: null, nextIds: [],
          modules: [{ name: `${ent.name} 工程根目录`, role: '外仓', state: 'ok', path: `../${ent.name}/package.json` }]
        }]
      });
      if (out.length >= 3) break;
    }
  } catch (err) {
    void err;
  }
  return out;
}

function hydWbReadWorkflowDirInto(wfDir, packs) {
  if (!existsSync(wfDir)) return;
  try {
    for (const f of readdirSync(wfDir).filter((x) => x.endsWith('.workflow.json'))) {
      const r = readJsonStrict(join(wfDir, f));
      if (r.ok && r.value && r.value.id && Array.isArray(r.value.nodes)) {
        packs[r.value.id] = { group: r.value.group || '项目声明式工作流', ...r.value, links: r.value.links || [], groups: r.value.groups || [] };
      }
    }
  } catch (err) {
    void err;
  }
}

export function loadDeclarativeWorkflowPacks(projectRoot) {
  const packs = {};
  for (const base of [DG_ROOT, resolve(projectRoot)]) {
    hydWbReadWorkflowDirInto(join(base, 'workflows'), packs);
    hydWbReadWorkflowDirInto(join(base, 'workflows', 'defaults'), packs);
  }
  return packs;
}
