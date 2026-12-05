// 工作流运行事件总线（RunEventHub）、遥测状态归并、Dock 条目更新与 JSONL 运行日志器
import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { normalizeWinDriveKey } from '../../deps/index.mjs';

const HUB_MAP = new Map();

function wfrResolveGateTelemetryState(record) {
  if (record.cacheHit) return 'cached';
  if (record.exitCode === 0) return 'pass';
  if (record.exitCode === 1) return 'fail';
  return 'fault';
}

function wfrUpsertDockItem(dockItems, item) {
  const idx = dockItems.findIndex((x) => x.id === item.id);
  if (idx >= 0) dockItems[idx] = item;
  else dockItems.unshift(item);
  if (dockItems.length > 16) dockItems.pop();
}

function wfrApplyHubRecord(hubState, record) {
  const { recentEvents, activeCards, nodeTelemetry, dockItems } = hubState;
  recentEvents.push(record);
  if (recentEvents.length > 200) recentEvents.shift();
  if (record.type === 'micro_card_ready' && record.card?.targetUri) {
    activeCards.set(record.card.targetUri, record.card);
  }
  if (record.type === 'node_enter' && record.nodeId) {
    nodeTelemetry.set(record.nodeId, { nodeId: record.nodeId, state: 'running', updatedAt: record.ts });
  }
  if (record.type === 'gate_settled' && record.nodeId) {
    nodeTelemetry.set(record.nodeId, {
      nodeId: record.nodeId,
      state: wfrResolveGateTelemetryState(record),
      exitCode: record.exitCode,
      durationMs: record.durationMs || 0,
      cacheHit: Boolean(record.cacheHit),
      diagSummary: record.diagSummary || '',
      humanReason: record.humanReason || '',
      updatedAt: record.ts
    });
  }
  if (record.type === 'dock_item' && record.item) {
    wfrUpsertDockItem(dockItems, record.item);
  }
}

function wfrCreateHubInstance() {
  const listeners = new Set();
  const recentEvents = [];
  const activeCards = new Map();
  const nodeTelemetry = new Map();
  const dockItems = [];
  const hubState = { listeners, recentEvents, activeCards, nodeTelemetry, dockItems };
  return {
    listeners,
    recentEvents,
    activeCards,
    nodeTelemetry,
    dockItems,
    emit(evt) {
      const record = { seq: recentEvents.length + 1, ts: Date.now(), ...evt };
      wfrApplyHubRecord(hubState, record);
      for (const fn of listeners) {
        try {
          fn(record);
        } catch (err) {
          void err;
        }
      }
      return record;
    }
  };
}

export function getRunEventHub(projectRoot) {
  const key = normalizeWinDriveKey(resolve(projectRoot));
  if (!HUB_MAP.has(key)) {
    HUB_MAP.set(key, wfrCreateHubInstance());
  }
  return HUB_MAP.get(key);
}

export function wfrCreateRunLogger(hub, runId, journalPath) {
  return (payload) => {
    const rec = hub.emit({ runId, ...payload });
    appendFileSync(journalPath, JSON.stringify(rec) + '\n', 'utf8');
    return rec;
  };
}
