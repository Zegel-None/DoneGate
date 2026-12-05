// 静态源码外联出站主机候选扫描器（供出口白名单审校提取 URL 与 http/https request 目标）
import { resolve } from 'node:path';
import { readMaybe } from '../../../../skill/io.mjs';
import { isPrivateNetworkAddress, validateEgressAllowlist } from '../egress-allowlist-proxy.mjs';

const DEFAULT_HTTPS_PORT = 443, DEFAULT_HTTP_PORT = 80;
const EGRESS_URL_CALL_RE = /\b(?:fetch|got|ky|urlopen|(?:axios|undici|requests|httpx)\s*\.\s*[a-zA-Z]+|https?\s*\.\s*(?:request|get)|new\s+(?:URL|WebSocket|EventSource))\s*\(\s*(['""`])((?:https?|wss?):\/\/[^'""`\s]+)\1/g;
const NODE_HTTP_OBJ_RE = /\b(https?)\s*\.\s*(?:request|get)\s*\(\s*\{([\s\S]{1,360}?)\}/g;

function wfcStripCommentsKeepStrings(code) {
  return String(code || '').replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (m) => (m.startsWith('/') ? ' ' : m));
}

function wfcRecordCandidateHost(map, rawHost, rawPort, scheme, fileLabel, callKind, includeLoopback) {
  if (!rawHost || rawHost.includes('${') || rawHost.includes('*')) return;
  const cleanHost = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!includeLoopback && (cleanHost === 'localhost' || cleanHost.endsWith('.localhost') || isPrivateNetworkAddress(cleanHost))) return;
  const port = rawPort ? Number(rawPort) : ((scheme === 'http' || scheme === 'ws') ? DEFAULT_HTTP_PORT : DEFAULT_HTTPS_PORT);
  const hostPort = `${cleanHost}:${port}`;
  if (!validateEgressAllowlist([hostPort]).ok) return;
  const cur = map.get(hostPort) || { hostPort, host: cleanHost, port, sources: new Set(), callKinds: new Set() };
  cur.sources.add(fileLabel);
  cur.callKinds.add(callKind);
  map.set(hostPort, cur);
}

function wfcScanSingleSourceFile(fileLabel, rawCode, map, includeLoopback) {
  const code = wfcStripCommentsKeepStrings(rawCode);
  for (const m of code.matchAll(EGRESS_URL_CALL_RE)) {
    try {
      const u = new URL(m[2].split('${')[0]);
      wfcRecordCandidateHost(map, u.hostname, u.port, u.protocol.replace(/:$/, '').toLowerCase(), fileLabel, 'url-literal', includeLoopback);
    } catch (err) { void err; }
  }
  for (const m of code.matchAll(NODE_HTTP_OBJ_RE)) {
    const hostMatch = m[2].match(/\b(?:hostname|host)\s*:\s*(['""])([^'"\s]+)\1/);
    if (!hostMatch) continue;
    const portMatch = m[2].match(/\bport\s*:\s*(\d{1,5})\b/);
    const [hPart, inlinePort] = hostMatch[2].split(':');
    wfcRecordCandidateHost(map, hPart, portMatch ? portMatch[1] : inlinePort, m[1].toLowerCase(), fileLabel, `${m[1].toLowerCase()}.request`, includeLoopback);
  }
}

export function extractStaticEgressHostCandidates(sourceFiles = [], opts = {}) {
  if (!Array.isArray(sourceFiles) || sourceFiles.length === 0) return { hosts: [], candidates: [], requiresHumanReview: true, fileCount: 0 };
  const baseRoot = resolve(opts.projectRoot || process.cwd()), includeLoopback = opts.includeLoopback === true, map = new Map();
  let fileCount = 0;
  for (const item of sourceFiles) {
    if (typeof item === 'string') {
      const txt = readMaybe(resolve(baseRoot, item));
      if (txt !== null) { fileCount++; wfcScanSingleSourceFile(item, txt, map, includeLoopback); }
    } else if (item && typeof item === 'object') {
      fileCount++;
      wfcScanSingleSourceFile(String(item.path || item.file || `inline-${fileCount}`), String(item.content ?? item.code ?? item.source ?? ''), map, includeLoopback);
    }
  }
  const candidates = [...map.values()].sort((a, b) => a.hostPort.localeCompare(b.hostPort))
    .map((c) => ({ hostPort: c.hostPort, host: c.host, port: c.port, sources: [...c.sources].sort(), callKinds: [...c.callKinds].sort() }));
  return { hosts: candidates.map((c) => c.hostPort), candidates, requiresHumanReview: true, fileCount };
}
