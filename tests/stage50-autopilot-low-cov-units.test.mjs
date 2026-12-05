// Stage 50 单测：governance-summary / ratchet-selector / campaign-routing / cdp-probe 单元测试
import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { buildGovernanceSummaryPayload } from '../runner/dsh/autopilot/governance-summary.mjs';
import {
  REJECTED_PATCHES_SCHEMA,
  captureGitWorkingTreeSha,
  detectWorkingTreeSyntaxCrash,
  evaluateAndApplyRatchetStep,
  extractAttemptGateScore,
  formatRejectedPatchesHandoff,
  loadRejectedPatchesLedger,
  recordRejectedPatchEntry,
  restoreGitWorkingTreeFromSha,
  summarizeTreeDiff
} from '../runner/dsh/autopilot/ratchet-selector.mjs';
import {
  AUTOPILOT_DEFAULT_MAX_SELF_HEAL_ROUNDS,
  AUTOPILOT_MAX_SUBAGENT_TOOLS,
  crComputeDependencyWaves,
  crLoadAutopilotLimits,
  crPruneSubagentToolList,
  planCampaignExecutionStrategy
} from '../runner/dsh/autopilot/campaign-routing.mjs';
import {
  FORGED_DEEPSEEK_IMAGE_TOKEN,
  FORGED_VISION_TOKEN_REPLACEMENT,
  buildBrowserDomVisualProbeScript,
  createCdpJsonRpcSession,
  findLocalChromeBinary,
  parseDevToolsActivePort,
  sanitizeVisionSpecialTokens,
  uleExecuteCdpFallbackSession
} from '../runner/dsh/autopilot/ui-live-evaluator/cdp-probe.mjs';
import { wfcCreateProposal, wfcSaveProjectOverlay } from '../runner/dsh/autopilot/workflow-compiler.mjs';

const tempDirs = [];

function makeTempDir(prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function initGitSandbox(prefix) {
  const repo = makeTempDir(prefix);
  spawnSync('git', ['init'], { cwd: repo, encoding: 'utf8', windowsHide: true });
  spawnSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repo, encoding: 'utf8', windowsHide: true });
  spawnSync('git', ['config', 'user.name', 'Test'], { cwd: repo, encoding: 'utf8', windowsHide: true });
  writeFileSync(join(repo, 'mod.mjs'), 'export const value = 1;\n', 'utf8');
  spawnSync('git', ['add', 'mod.mjs'], { cwd: repo, encoding: 'utf8', windowsHide: true });
  spawnSync('git', ['commit', '-m', 'init'], { cwd: repo, encoding: 'utf8', windowsHide: true });
  return repo;
}

function makeMockCdpSocket(rpcHandler) {
  const listeners = new Map();
  const emit = (ev, data) => {
    for (const fn of listeners.get(ev) || []) fn(data);
  };
  return {
    closed: false,
    on(ev, fn) {
      if (!listeners.has(ev)) listeners.set(ev, []);
      listeners.get(ev).push(fn);
    },
    send(raw) {
      const msg = JSON.parse(raw);
      queueMicrotask(() => {
        const reply = rpcHandler(msg, emit);
        if (!reply) return;
        if (reply.error) {
          emit('message', JSON.stringify({ id: msg.id, error: reply.error }));
        } else {
          emit('message', JSON.stringify({ id: msg.id, result: reply.result ?? {} }));
        }
      });
    },
    close() {
      this.closed = true;
      emit('close');
    },
    emitEvent(ev, payload) {
      emit(ev, payload);
    }
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop(), { recursive: true, force: true });
  }
});

describe('Stage 50 · runner/dsh/autopilot/governance-summary.mjs', () => {
  it('builds sorted governance summary with overrides, disabled integrity disclosure, proposals, and new official nodes', () => {
    const repo = makeTempDir('dg-s50-gov-');
    mkdirSync(join(repo, 'workflows', 'defaults'), { recursive: true });

    writeFileSync(join(repo, 'workflows', 'defaults', 'dg-second.workflow.json'), JSON.stringify({
      id: 'dg-second',
      stageOrder: 2,
      timing: 'pre-commit',
      name: 'Second Flow',
      tip: 'Commit flow',
      presetVersion: '1.0.0',
      nodes: [
        {
          id: 'n-integrity',
          title: 'Integrity Gate',
          tier: 'integrity',
          slot: 'gate:heldout',
          config: { strict: true }
        },
        {
          id: 'n-opt',
          title: 'Optional Lint',
          slot: 'gate:lint-edit',
          activeBrick: 'builtin-lint-edit'
        }
      ]
    }), 'utf8');

    writeFileSync(join(repo, 'workflows', 'defaults', 'dg-first.workflow.json'), JSON.stringify({
      id: 'dg-first',
      stageOrder: 1,
      name: 'First Flow',
      presetVersion: '1.0.0',
      nodes: [
        { id: 'n-doc', title: 'Doc Budget', tier: 'recommended', slot: 'gate:doc-budget' }
      ]
    }), 'utf8');

    wfcSaveProjectOverlay(repo, 'dg-second', {
      toggleNodes: { 'n-integrity': { bypassed: true, reason: 'local test override' } }
    }, { actorRole: 'human', confirmedByHuman: true });

    wfcCreateProposal(repo, 'dg-first', {
      patchConfig: { 'n-doc': { rootAgentsMaxBytes: 10240 } }
    }, { proposedBy: 'agent', summary: 'relax doc budget' });

    writeFileSync(join(repo, 'workflows', 'defaults', 'dg-second.workflow.json'), JSON.stringify({
      id: 'dg-second',
      stageOrder: 2,
      timing: 'pre-commit',
      name: 'Second Flow',
      presetVersion: '1.1.0',
      nodes: [
        { id: 'n-integrity', title: 'Integrity Gate', tier: 'integrity', slot: 'gate:heldout' },
        { id: 'n-opt', title: 'Optional Lint', slot: 'gate:lint-edit', activeBrick: 'builtin-lint-edit' },
        { id: 'n-added', title: 'New Official Gate', tier: 'recommended', slot: 'gate:terminology' }
      ]
    }), 'utf8');

    const summary = buildGovernanceSummaryPayload(repo);
    expect(summary.ok).toBe(true);
    expect(summary.flows.map((f) => f.id)).toEqual(['dg-first', 'dg-second']);
    expect(summary.flows[1].customized).toBe(true);
    expect(summary.flows[1].nodes[0]).toMatchObject({ id: 'n-integrity', bypassed: true });
    expect(summary.flows[1].nodes[1].availableBricks).toContain('builtin-lint-edit');
    expect(summary.disclosure.hasDisabledIntegrity).toBe(true);
    expect(summary.disclosureBanner).toContain('Integrity Gate');
    expect(summary.pendingProposals).toHaveLength(1);
    expect(summary.newOfficialNodes.map((n) => n.id)).toEqual(['n-added']);
    expect(summary.seamCatalog['gate:lint-edit']).toContain('builtin-lint-edit');
  });
});

describe('Stage 50 · runner/dsh/autopilot/ratchet-selector.mjs', () => {
  it('extracts attempt gate scores, detects syntax crashes, and manages rejected-patches ledger', () => {
    expect(extractAttemptGateScore({
      checkpoint: {
        completedNodes: [
          { diagSummary: 'node A passed=2/3' },
          { diagSummary: '{"passed": 3}' }
        ]
      }
    })).toBe(5);
    expect(extractAttemptGateScore({ handoff: 'summary passed=4/5' })).toBe(4);
    expect(extractAttemptGateScore({ checkpoint: { passedGates: 7 } })).toBe(7);
    expect(extractAttemptGateScore({ ok: true })).toBe(1);
    expect(extractAttemptGateScore({ ok: false })).toBe(0);

    const tmp = makeTempDir('dg-s50-syn-');
    mkdirSync(join(tmp, '.donegate'), { recursive: true });
    writeFileSync(join(tmp, 'bad.mjs'), 'export function broken( {\n', 'utf8');
    writeFileSync(join(tmp, 'bad.json'), '{"a":\n', 'utf8');
    writeFileSync(join(tmp, '.donegate', 'ignored.mjs'), 'broken((\n', 'utf8');

    expect(detectWorkingTreeSyntaxCrash(tmp, ['bad.mjs']).crashed).toBe(true);
    expect(detectWorkingTreeSyntaxCrash(tmp, ['bad.json']).crashed).toBe(true);
    expect(detectWorkingTreeSyntaxCrash(tmp, ['.donegate/ignored.mjs']).crashed).toBe(false);
    expect(detectWorkingTreeSyntaxCrash(tmp, [], { reason: 'M1 JS/ESM 语法错误 at line 1' }).crashed).toBe(true);

    const emptyLedger = loadRejectedPatchesLedger(tmp, 'camp:1');
    expect(emptyLedger.schema).toBe(REJECTED_PATCHES_SCHEMA);
    expect(emptyLedger.entries).toEqual([]);

    const rec1 = recordRejectedPatchEntry(tmp, 'camp:1', {
      componentId: 'comp-a',
      round: 1,
      bestTreeSha: 'a'.repeat(40),
      rejectedTreeSha: 'b'.repeat(40),
      bestPassedGates: 3,
      candidatePassedGates: 1,
      syntaxCrash: false,
      reason: '通过数下降',
      diffSummary: 'mod.mjs | 2 +- \n-a\n+b'
    });
    const rec2 = recordRejectedPatchEntry(tmp, 'camp:1', {
      componentId: 'comp-a',
      round: 2,
      bestTreeSha: 'a'.repeat(40),
      rejectedTreeSha: 'b'.repeat(40),
      bestPassedGates: 3,
      candidatePassedGates: 1,
      syntaxCrash: false,
      reason: '通过数下降',
      diffSummary: 'mod.mjs | 2 +- \n-a\n+b'
    });
    expect(rec2.stateHash).toBe(rec1.stateHash);
    expect(loadRejectedPatchesLedger(tmp, 'camp:1').entries[0].occurrences).toBe(2);

    recordRejectedPatchEntry(tmp, 'camp:1', {
      componentId: 'comp-a',
      round: 3,
      bestTreeSha: 'a'.repeat(40),
      rejectedTreeSha: 'c'.repeat(40),
      bestPassedGates: 3,
      candidatePassedGates: 0,
      syntaxCrash: true,
      reason: 'SyntaxError',
      diffSummary: 'mod.mjs | 1 +'
    });
    const handoff = formatRejectedPatchesHandoff(loadRejectedPatchesLedger(tmp, 'camp:1').entries);
    expect(handoff).toContain('棘轮错题本');
    expect(handoff).toContain('通过数退化 3->1');
    expect(handoff).toContain('语法崩盘');
    expect(formatRejectedPatchesHandoff([])).toBe('');
  });

  it('captures, diffs, restores, keeps improvements, and rolls back regressions in a git sandbox', () => {
    const nonGit = makeTempDir('dg-s50-nongit-');
    expect(captureGitWorkingTreeSha(nonGit)).toBeNull();
    expect(restoreGitWorkingTreeFromSha(nonGit, 'invalid')).toEqual({ ok: false, restoredCount: 0 });

    const repo = initGitSandbox('dg-s50-ratchet-');
    const baseSha = captureGitWorkingTreeSha(repo);
    expect(baseSha).toMatch(/^[0-9a-f]{40}$/);
    expect(summarizeTreeDiff(repo, baseSha, baseSha)).toBe('(working tree unchanged)');

    const ratchet = { bestTreeSha: baseSha, bestPassedGates: 2, rollbacks: 0, lastRollback: null };
    writeFileSync(join(repo, 'mod.mjs'), 'export const value = 2;\n', 'utf8');
    const kept = evaluateAndApplyRatchetStep({
      projectRoot: repo,
      campaignId: 'camp-ratchet',
      componentId: 'comp-a',
      workCwd: repo,
      ratchet,
      round: 1,
      touchedFiles: ['mod.mjs'],
      subOut: { checkpoint: { passedGates: 3 } }
    });
    expect(kept.action).toBe('kept');
    expect(ratchet.bestPassedGates).toBe(3);
    expect(ratchet.bestTreeSha).not.toBe(baseSha);

    writeFileSync(join(repo, 'mod.mjs'), 'export const value = (\n', 'utf8');
    writeFileSync(join(repo, 'extra.mjs'), 'export const tmp = 1;\n', 'utf8');
    const rolled = evaluateAndApplyRatchetStep({
      projectRoot: repo,
      campaignId: 'camp-ratchet',
      componentId: 'comp-a',
      workCwd: repo,
      ratchet,
      round: 2,
      touchedFiles: ['mod.mjs', 'extra.mjs'],
      subOut: { checkpoint: { passedGates: 5 } }
    });
    expect(rolled.action).toBe('rolled_back');
    expect(rolled.syntaxCrash).toBe(true);
    expect(ratchet.rollbacks).toBe(1);
    expect(readFileSync(join(repo, 'mod.mjs'), 'utf8')).toBe('export const value = 2;\n');
    expect(existsSync(join(repo, 'extra.mjs'))).toBe(false);
    expect(existsSync(rolled.ledgerPath)).toBe(true);
  });
});

describe('Stage 50 · runner/dsh/autopilot/campaign-routing.mjs', () => {
  it('loads autopilot limits and prunes subagent tool lists', () => {
    const tmp = makeTempDir('dg-s50-route-');
    expect(crLoadAutopilotLimits(tmp)).toEqual({
      maxSelfHealRounds: AUTOPILOT_DEFAULT_MAX_SELF_HEAL_ROUNDS,
      maxSubagentTools: AUTOPILOT_MAX_SUBAGENT_TOOLS
    });

    writeFileSync(join(tmp, 'thresholds.json'), JSON.stringify({
      autopilotLimits: { maxSelfHealRounds: 4, maxSubagentTools: 3 }
    }), 'utf8');
    expect(crLoadAutopilotLimits(tmp)).toEqual({ maxSelfHealRounds: 4, maxSubagentTools: 3 });

    const pruned = crPruneSubagentToolList(['read', ' read ', 'edit', 'test', 'lint'], 3);
    expect(pruned).toEqual({
      tools: ['read', 'edit', 'test'],
      pruned: true,
      droppedCount: 1,
      droppedTools: ['lint'],
      limit: 3
    });
  });

  it('computes dependency waves with scope conflicts, resource locks, and cycles', () => {
    const nodes = [
      { id: 'a', scopePaths: ['src/a.mjs'], nextIds: ['c'] },
      { id: 'b', scopePaths: ['src/b.mjs'] },
      { id: 'c', scopePaths: ['src/c.mjs'] },
      { id: 'skip-me', bypassed: true, scopePaths: ['src/x.mjs'] },
      { id: 'cyc1', scopePaths: ['src/cyc1.mjs'], nextIds: ['cyc2'] },
      { id: 'cyc2', scopePaths: ['src/cyc2.mjs'], nextIds: ['cyc1'] }
    ];
    const waves = crComputeDependencyWaves(nodes, [{ fromNode: 'b', toNode: 'c' }]);
    expect(waves).toHaveLength(3);
    expect(waves[0]).toMatchObject({ waveIndex: 0, nodeIds: ['a', 'b'], hasScopeConflict: false, parallelizable: true });
    expect(waves[1]).toMatchObject({ waveIndex: 1, nodeIds: ['c'], parallelizable: false });
    expect(waves[2]).toMatchObject({ waveIndex: 2, nodeIds: ['cyc1', 'cyc2'], hasScopeConflict: true, parallelizable: false });
  });

  it('selects execution strategies across parallel, sequential, host-serial, and hybrid modes', () => {
    const repo = makeTempDir('dg-s50-strat-');
    mkdirSync(join(repo, 'contracts', 'host-c'), { recursive: true });
    writeFileSync(join(repo, 'contracts', 'host-c', 'contract.json'), JSON.stringify({
      id: 'host-c',
      scope: ['src/host/'],
      dependsOn: [],
      execution: { sandbox: 'host-local', resourceLocks: ['gpu-0'], operatorVisualCheck: true },
      obligations: [{ id: 'ob-h', kind: 'human', command: 'echo ok' }]
    }), 'utf8');

    const par = planCampaignExecutionStrategy([
      { id: 'n1', scopePaths: ['src/one.mjs'] },
      { id: 'n2', scopePaths: ['src/two.mjs'] },
      { id: 'n3', scopePaths: ['src/three.mjs'] }
    ], [], { maxConcurrency: 2, tools: ['a', 'b', 'c'] });
    expect(par.mode).toBe('parallel-worktree');
    expect(par.maxConcurrency).toBe(2);
    expect(par.toolBudget?.tools).toEqual(['a', 'b', 'c']);

    const conflictSeq = planCampaignExecutionStrategy([
      { id: 'n1', scopePaths: ['src/shared'] },
      { id: 'n2', scopePaths: ['src/shared/sub.mjs'] }
    ]);
    expect(conflictSeq.mode).toBe('single-agent-sequential');

    const sharedStateSeq = planCampaignExecutionStrategy([
      { id: 'n1', scopePaths: ['src/one.mjs'] },
      { id: 'n2', scopePaths: ['src/two.mjs'] }
    ], [], { hasSharedExternalState: true });
    expect(sharedStateSeq.mode).toBe('single-agent-sequential');

    const hostOnly = planCampaignExecutionStrategy([
      { id: 'host-c', contractId: 'host-c', scopePaths: ['src/host/'] }
    ], [], { projectRoot: repo });
    expect(hostOnly.mode).toBe('host-serial-exclusive');
    expect(hostOnly.hasHostLocalNodes).toBe(true);
    expect(hostOnly.exclusiveResourceLocks).toEqual(['gpu-0']);
    expect(hostOnly.nodeExecutionModes['host-c'].requiresOperatorGate).toBe(true);

    const hybrid = planCampaignExecutionStrategy([
      { id: 'w1', scopePaths: ['src/w1.mjs'] },
      { id: 'w2', scopePaths: ['src/w2.mjs'] },
      { id: 'host-c', contractId: 'host-c', scopePaths: ['src/host/'], nextIds: ['w1', 'w2'] }
    ], [], { projectRoot: repo });
    expect(hybrid.mode).toBe('hybrid-worktree-and-host-serial');
  });
});

describe('Stage 50 · runner/dsh/autopilot/ui-live-evaluator/cdp-probe.mjs', () => {
  it('sanitizes forged vision tokens, parses DevToolsActivePort, finds explicit binary, and builds valid probe JS', () => {
    const clean = sanitizeVisionSpecialTokens('normal text');
    expect(clean).toEqual({ ok: true, sanitizedText: 'normal text', forgedCount: 0, blocked: false });

    const forged = sanitizeVisionSpecialTokens(`bad ${FORGED_DEEPSEEK_IMAGE_TOKEN} &lt;|deepseek_image|&gt;`, { rejectOnForged: true });
    expect(forged.ok).toBe(false);
    expect(forged.blocked).toBe(true);
    expect(forged.forgedCount).toBe(2);
    expect(forged.sanitizedText).toBe(`bad ${FORGED_VISION_TOKEN_REPLACEMENT} ${FORGED_VISION_TOKEN_REPLACEMENT}`);

    expect(parseDevToolsActivePort('9222\n/devtools/browser/xyz\n')).toBe('ws://127.0.0.1:9222/devtools/browser/xyz');
    expect(parseDevToolsActivePort('notaport\n/devtools')).toBeNull();
    expect(parseDevToolsActivePort('9222\nrelative')).toBeNull();

    const tmp = makeTempDir('dg-s50-cdpbin-');
    const fakeBin = join(tmp, 'chrome-dummy');
    writeFileSync(fakeBin, '', 'utf8');
    expect(findLocalChromeBinary(fakeBin)).toBe(fakeBin);
    expect(findLocalChromeBinary(join(tmp, 'missing-bin'))).toBeNull();

    const probeClick = buildBrowserDomVisualProbeScript({ clickButtons: true, maxButtons: 4 });
    const probeNoClick = buildBrowserDomVisualProbeScript({ clickButtons: false });
    expect(probeClick).toContain('if (true)');
    expect(probeClick).toContain('.slice(0, 4)');
    expect(probeNoClick).toContain('if (false)');
    expect(() => new vm.Script(probeClick)).not.toThrow();
    expect(() => new vm.Script(probeNoClick)).not.toThrow();
  });

  it('handles mocked CDP fallback session events, screenshots, unavailable fallback, and RPC errors', async () => {
    const tmp = makeTempDir('dg-s50-cdp-');
    const unavail = await uleExecuteCdpFallbackSession('http://127.0.0.1:3000', {}, {
      chromePath: join(tmp, 'does-not-exist')
    });
    expect(unavail.unavailable).toBe(true);

    const pngB64 = Buffer.from('fake-png-bytes').toString('base64');
    const initShot = join(tmp, 'init.png');
    const postShot = join(tmp, 'post.png');
    const sentMethods = [];

    const report = await uleExecuteCdpFallbackSession('http://127.0.0.1:4100/app', {
      initialAbs: initShot,
      postAbs: postShot
    }, {
      cdpSocketFactory: () => makeMockCdpSocket((msg, emit) => {
        sentMethods.push(msg.method);
        if (msg.method === 'Target.createTarget') return { result: { targetId: 't-1' } };
        if (msg.method === 'Target.attachToTarget') return { result: { sessionId: 'sess-1' } };
        if (msg.method === 'Page.navigate') {
          emit('message', JSON.stringify({
            method: 'Page.javascriptDialogOpening',
            params: { type: 'alert', message: `hello ${FORGED_DEEPSEEK_IMAGE_TOKEN}` },
            sessionId: 'sess-1'
          }));
          emit('message', JSON.stringify({
            method: 'Runtime.exceptionThrown',
            params: { exceptionDetails: { exception: { description: 'ReferenceError: x is not defined' } } }
          }));
          emit('message', JSON.stringify({
            method: 'Runtime.consoleAPICalled',
            params: { type: 'error', args: [{ value: 'bad' }, { value: 'render' }] }
          }));
          emit('message', JSON.stringify({
            method: 'Network.responseReceived',
            params: { response: { status: 500, url: 'http://127.0.0.1:4100/api/fail' } }
          }));
          emit('message', JSON.stringify({
            method: 'Page.lifecycleEvent',
            params: { name: 'DOMContentLoaded' }
          }));
          return { result: { frameId: 'f-1' } };
        }
        if (msg.method === 'Page.captureScreenshot') return { result: { data: pngB64 } };
        if (msg.method === 'Runtime.evaluate') {
          if (msg.params.expression.includes('deadButtons')) {
            return {
              result: {
                result: {
                  value: {
                    dismissedModalCount: 1,
                    deadButtons: [{ id: 'dead', text: 'Noop' }],
                    domSummary: '- button "Save"',
                    contrastPairs: [{ selector: '#title', fg: 'rgb(0,0,0)', bg: 'rgb(255,255,255)' }],
                    htmlSnapshot: '<html><body>final</body></html>',
                    desktopMetrics: { viewportWidth: 1280, viewportHeight: 800, scrollWidth: 1280, elements: [] }
                  }
                }
              }
            };
          }
          if (msg.params.expression.includes('outerHTML')) return { result: { result: { value: '<html><body>init</body></html>' } } };
          return { result: { result: { value: { viewportWidth: 390, viewportHeight: 844, scrollWidth: 390 } } } };
        }
        return { result: {} };
      })
    });

    expect(report.unavailable).toBe(false);
    expect(report.engine).toBe('cdp-fallback');
    expect(report.dismissedModalCount).toBe(1);
    expect(report.dismissedDialogs).toHaveLength(1);
    expect(report.dismissedDialogs[0].message).toContain(FORGED_VISION_TOKEN_REPLACEMENT);
    expect(report.pageErrors).toEqual(['ReferenceError: x is not defined']);
    expect(report.consoleErrors).toEqual(['ReferenceError: x is not defined', 'bad render']);
    expect(report.httpErrors).toEqual([{ status: 500, url: 'http://127.0.0.1:4100/api/fail' }]);
    expect(report.deadButtons).toEqual([{ id: 'dead', text: 'Noop' }]);
    expect(readFileSync(initShot).toString('utf8')).toBe('fake-png-bytes');
    expect(readFileSync(postShot).toString('utf8')).toBe('fake-png-bytes');
    expect(sentMethods).toContain('Page.handleJavaScriptDialog');
    expect(sentMethods).toContain('Browser.close');

    const errSock = makeMockCdpSocket(() => null);
    const rpc = createCdpJsonRpcSession(errSock, { timeoutMs: 2000 });
    const pendingCall = rpc.send('Page.enable');
    errSock.emitEvent('error', new Error('ws dropped'));
    await expect(pendingCall).rejects.toThrow('Page.enable failed: ws dropped');

    const navFailPromise = uleExecuteCdpFallbackSession('http://127.0.0.1:4100/fail', {}, {
      cdpSocketFactory: () => makeMockCdpSocket((msg) => {
        if (msg.method === 'Target.createTarget') return { result: { targetId: 't-1' } };
        if (msg.method === 'Target.attachToTarget') return { result: { sessionId: 's-1' } };
        if (msg.method === 'Page.navigate') return { result: { errorText: 'net::ERR_CONNECTION_REFUSED' } };
        return { result: {} };
      })
    });
    await expect(navFailPromise).rejects.toThrow('net::ERR_CONNECTION_REFUSED');
  });
});
