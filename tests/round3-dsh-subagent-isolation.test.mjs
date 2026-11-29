// 第三轮子代理会话界面隔离与移除冗余 UI 看板路由防回潮单测
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { buildWbDshBridge } from '../runner/atlas/wb-dsh-bridge.mjs';
import { buildWbDshShell } from '../runner/atlas/wb-dsh-shell.mjs';
import { renderDshClientBundleJs } from '../runner/dsh/host/client-bundle-gen.mjs';
import { buildDshBundleDirectory } from '../runner/dsh/host/install-dsh-web.mjs';

const REPO_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

function loadClientPluginInSandbox() {
  const clientCode = renderDshClientBundleJs();
  let loadedMod = null;
  const registeredSlots = [];
  const activatedViews = [];
  let mockViewMode = 'donegate';
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(spec) {
          loadedMod = spec;
        }
      },
      addEventListener() {},
      removeEventListener() {}
    },
    encodeURIComponent,
    Boolean,
    String,
    Array,
    Map,
    Set
  };
  vm.runInNewContext(clientCode, sandbox);
  const plugin = loadedMod.factory((modName) => {
    if (modName === 'react') {
      return {
        createElement: (...args) => args,
        useRef: () => ({ current: null }),
        useEffect() {}
      };
    }
    throw new Error('Unexpected require: ' + modName);
  });
  plugin.apply({
    effect(fn) {
      fn();
    },
    locale: {
      register() {
        return () => {};
      },
      bind() {
        return (k) => k;
      }
    },
    slots: {
      inject(_slot, cb) {
        cb();
      },
      register(opts, comp) {
        registeredSlots.push({ opts, comp });
        return () => {};
      }
    },
    get(svc) {
      if (svc === 'uiConversation') {
        return {
          binding(sid) {
            return {
              store: { getSnapshot: () => ({ view: mockViewMode }) },
              activate(v) {
                mockViewMode = v;
                activatedViews.push({ sid, view: v });
              }
            };
          }
        };
      }
      return null;
    }
  });
  return {
    clientCode,
    registeredSlots,
    activatedViews,
    setViewMode(v) {
      mockViewMode = v;
    }
  };
}

function mountWorkbenchInVm(searchQuery = '', extraAtlas = {}) {
  const appendedBodyIds = [];
  const byId = new Map();
  const makeEl = (tag, id = '') => {
    const attrs = {};
    const el = {
      id,
      tagName: tag,
      textContent: '',
      innerHTML: '',
      className: '',
      style: {},
      parentElement: null,
      classList: {
        classes: new Set(),
        add(c) {
          this.classes.add(c);
        },
        remove(c) {
          this.classes.delete(c);
        },
        toggle(c, force) {
          if (force === undefined) {
            if (this.classes.has(c)) this.classes.delete(c);
            else this.classes.add(c);
          } else if (force) {
            this.classes.add(c);
          } else {
            this.classes.delete(c);
          }
        }
      },
      setAttribute(k, v) {
        attrs[k] = String(v);
      },
      getAttribute(k) {
        return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null;
      },
      hasAttribute(k) {
        return Object.prototype.hasOwnProperty.call(attrs, k);
      },
      appendChild(child) {
        if (child && child.id) {
          byId.set(child.id, child);
          appendedBodyIds.push(child.id);
        }
      },
      addEventListener() {},
      querySelectorAll: () => [],
      closest: () => null
    };
    if (id) byId.set(id, el);
    return el;
  };
  const bodyEl = makeEl('BODY', 'body');
  const stageParent = makeEl('MAIN', 'main-row');
  const canvasStage = makeEl('DIV', 'canvas-stage');
  canvasStage.parentElement = stageParent;
  const postedToParent = [];
  const docClicks = [];
  const vmCtx = vm.createContext({
    window: null,
    location: { search: searchQuery, protocol: 'http:' },
    document: {
      body: bodyEl,
      documentElement: makeEl('HTML'),
      getElementById: (id) => byId.get(id) || null,
      createElement: (t) => makeEl(String(t).toUpperCase()),
      addEventListener(ev, fn) {
        if (ev === 'click') docClicks.push(fn);
      }
    },
    URLSearchParams,
    Map,
    Set,
    Date,
    Math,
    Object,
    String,
    Number,
    Array,
    Boolean,
    JSON,
    Function,
    encodeURIComponent,
    decodeURIComponent,
    fetch: null,
    setTimeout: () => 0,
    clearTimeout() {},
    requestAnimationFrame() {},
    esc: (s) => String(s ?? ''),
    showToast() {},
    renderAll() {},
    renderLeftDrawer() {},
    fitCanvas() {},
    closeCascadingMenus() {},
    applyThemeClasses() {},
    applyAllControlStyleOverrides() {},
    flyCanvasToNode() {},
    state: {
      page: 'sandbox',
      leftOpen: true,
      leftTab: 'workflows',
      theme: 'light',
      activePackId: 'pack-web',
      hostWorkspaceId: 'host-workspace',
      viewingRepoId: 'host-workspace',
      selectedNodeIds: new Set(),
      controlStyleOverrides: {}
    },
    WORKFLOW_PACKS: { 'pack-web': { id: 'pack-web', name: '网页工作流', nodes: [] } },
    REPO_SANDBOXES: {
      'host-workspace': {
        id: 'host-workspace',
        name: '测试主仓',
        isHost: true,
        nodes: [{ id: 'host-dom-core', step: '01', title: '核心模块', scopePaths: ['src/'] }]
      }
    },
    ATLAS: { project: { name: 'DoneGate' }, workbench: { savedState: {} }, ...extraAtlas },
    getActiveNodesList: () => [],
    getActiveGroupsList: () => [],
    getSelectionInfo: () => ({ kind: 'none' })
  });
  vmCtx.window = vmCtx;
  vmCtx.innerWidth = 1280;
  vmCtx.addEventListener = () => {};
  vmCtx.parent = {
    postMessage(msg) {
      postedToParent.push(msg);
    }
  };
  vm.runInContext([buildWbDshBridge(), buildWbDshShell()].join('\n'), vmCtx);
  return { vmCtx, byId, bodyEl, appendedBodyIds, postedToParent, docClicks };
}

describe('问题 #5 与问题 #9：精简输入栏完结门小框 + 严禁子代理/内嵌会话出现完结门抽屉与画布', () => {
  it('彻底移除 conversation.input.left 完结门小框，仅保留顶部会话视图标签与主对话抽屉', () => {
    const { clientCode, registeredSlots } = loadClientPluginInSandbox();
    const slotIds = registeredSlots.map((s) => `${s.opts.name}:${s.opts.id}`);
    expect(slotIds).toEqual(['conversation.view:donegate', 'conversation.input.dock:donegate-dock', 'conversation.composer:donegate-subagent-readonly']);
    expect(slotIds).not.toContain('conversation.input.left:donegate-switch');
    expect(clientCode).not.toContain('DoneGateQuickSwitch');
    expect(clientCode).not.toContain('conversation.input.left');
  });

  it('子代理会话 4 类信号下 DoneGateInputDock 立即返回 null，DoneGateCanvasView 自动切回 chat 并返回 null', () => {
    const { clientCode, registeredSlots, activatedViews, setViewMode } = loadClientPluginInSandbox();
    expect(clientCode).toContain('[data-sidebar-chat] [data-donegate-dock-wrap], [data-sidebar-chat] [data-donegate-overlay] { display: none !important; }');

    const viewEntry = registeredSlots.find((s) => s.opts.id === 'donegate');
    const dockEntry = registeredSlots.find((s) => s.opts.id === 'donegate-dock');
    const dockInjected = dockEntry.opts.inject();
    const viewInjected = viewEntry.opts.inject();

    const subagentCases = [
      { label: 'props.session.subagent', props: { sessionId: 'sub-1', session: { id: 'sub-1', subagent: { parentId: 'main-1' } } } },
      { label: 'props.useSession', props: { sessionId: 'sub-2', useSession: (fn) => fn({ id: 'sub-2', subagent: { role: 'worker' } }) } },
      { label: 'props.useSessions', props: { sessionId: 'sub-3', useSessions: (fn) => fn({ byId: { 'sub-3': { id: 'sub-3', origin: 'subagent' } } }) } },
      { label: 'variant=embedded', props: { sessionId: 'sub-4', variant: 'embedded' } },
      { label: 'sidebar-chat container', props: { sessionId: 'sub-5', containerEl: { closest: (sel) => (sel === '[data-sidebar-chat]' ? {} : null) } } }
    ];

    for (const c of subagentCases) {
      setViewMode('donegate');
      const dockRes = dockEntry.comp({ ...dockInjected, ...c.props });
      expect(dockRes, `DoneGateInputDock 必须在 ${c.label} 下返回 null`).toBeNull();

      const viewRes = viewEntry.comp({ ...viewInjected, ...c.props });
      expect(viewRes, `DoneGateCanvasView 必须在 ${c.label} 下返回 null`).toBeNull();
    }
    expect(activatedViews.map((x) => `${x.sid}:${x.view}`)).toEqual([
      'sub-1:chat', 'sub-2:chat', 'sub-3:chat', 'sub-4:chat', 'sub-5:chat'
    ]);
  });

  it('wb-dsh-shell 在独立打开时挂载底部对话框，在 embed=uiboard 或 subagent=1 时严禁挂载 #dg-dsh-standalone-dock', () => {
    const standalone = mountWorkbenchInVm('');
    expect(standalone.byId.has('dsh-composer-shell')).toBe(true);
    expect(standalone.byId.get('dsh-composer-shell').innerHTML).toContain('id="dg-dsh-standalone-dock"');

    const subagentWb = mountWorkbenchInVm('?subagent=1');
    expect(subagentWb.byId.has('dsh-composer-shell')).toBe(false);
    expect(subagentWb.byId.has('dg-dsh-standalone-dock')).toBe(false);
  });
});

describe('UI 看板物理退役防回潮核验', () => {
  it('DSH 宿主包完全移除 /donegate/api/uiboard/* 路由并返回 404，保留 /donegate/api/canvas 正常工作', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'dg-r3-sub-'));
    const bundleDir = join(tmp, 'bundle');
    buildDshBundleDirectory(REPO_ROOT, bundleDir);
    const hostMod = await import(pathToFileURL(join(bundleDir, 'lib', 'index.js')).href);
    let hostHandler = null;
    await hostMod.apply({
      webServer: { register(spec) { hostHandler = spec.handler; return () => {}; } },
      effect() {},
      get() { return null; }
    }, { projectRoot: REPO_ROOT });
    const server = createServer(async (req, res) => {
      const ok = await hostHandler(req, res);
      if (!ok && !res.writableEnded) { res.writeHead(404); res.end('Not Found'); }
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    try {
      const uibRes = await fetch(`${baseUrl}/donegate/api/uiboard/status`);
      expect(uibRes.status).toBe(404);
      const canvasHtml = await (await fetch(`${baseUrl}/donegate/api/canvas`)).text();
      expect(canvasHtml).toContain('id="snaplines-svg"');
      expect(canvasHtml).not.toContain('id="uiboard-stage"');
      expect(canvasHtml).not.toContain('btn-review-annotate');
    } finally {
      server.close();
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
