// 模块度社团发现：语义亲和度评分、耦合矩阵构建与 Blondel et al. (2008) 多尺度 Louvain 聚类
function hasSharedContract(na, nb) {
  const ca = new Set(na.contractIds || []);
  return ca.size > 0 && (nb.contractIds || []).some((c) => ca.has(c));
}

function computePathAffinity(na, nb) {
  const pa = String(na.sublinePath || '').replace(/^\.\//, '').split('/').filter(Boolean);
  const pb = String(nb.sublinePath || '').replace(/^\.\//, '').split('/').filter(Boolean);
  if (pa.length === 0 || pb.length === 0 || pa[0] !== pb[0]) return 0;
  return (pa.length >= 2 && pb.length >= 2 && pa[1] === pb[1]) ? 5.4 : 2.6;
}

function computeSemanticAffinity(na, nb) {
  const isGrillRoot = (na.id === 'host-dom-grill-me' && nb.id === 'host-dom-root')
    || (nb.id === 'host-dom-grill-me' && na.id === 'host-dom-root');
  if (isGrillRoot) return 8.0;
  return computePathAffinity(na, nb) + (hasSharedContract(na, nb) ? 3.0 : 0);
}

function addDirectedCouplingEdges(nodes, idxById, symW, dirW) {
  for (let i = 0; i < nodes.length; i++) {
    for (const tid of (nodes[i].nextIds || [])) {
      const j = idxById.get(tid);
      if (j === undefined || i === j) continue;
      dirW[i][j] += 1;
      if (nodes[i].id !== 'host-dom-grill-me') {
        symW[i][j] += 1.4;
        symW[j][i] += 1.4;
      }
    }
  }
}

function addSemanticCouplingEdges(nodes, symW) {
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const sem = computeSemanticAffinity(nodes[i], nodes[j]);
      if (sem <= 0) continue;
      symW[i][j] += sem;
      symW[j][i] += sem;
    }
  }
}

function buildCouplingMatrices(nodes) {
  const n = nodes.length;
  const idxById = new Map(nodes.map((nd, i) => [nd.id, i]));
  const symW = Array.from({ length: n }, () => Array.from({ length: n }, () => 0));
  const dirW = Array.from({ length: n }, () => Array.from({ length: n }, () => 0));
  addDirectedCouplingEdges(nodes, idxById, symW, dirW);
  addSemanticCouplingEdges(nodes, symW);
  return { symW, dirW };
}

function computeCommEdgeSum(nodeIdx, targetComm, commOf, symW) {
  let sum = 0;
  for (let j = 0; j < commOf.length; j++) {
    if (j !== nodeIdx && commOf[j] === targetComm) sum += symW[nodeIdx][j];
  }
  return sum;
}

function findBestCommunityMove(i, commOf, commSize, sigmaTot, deg, symW, twoM, gamma) {
  const n = commOf.length;
  const curC = commOf[i];
  const ki = deg[i];
  const kiOut = computeCommEdgeSum(i, curC, commOf, symW);
  const sigmaOldWithout = sigmaTot[curC] - ki;
  const tested = new Set([curC]);
  let bestC = curC;
  let bestDeltaQ = 1e-6;

  for (let j = 0; j < n; j++) {
    if (symW[i][j] <= 0) continue;
    const candC = commOf[j];
    if (tested.has(candC)) continue;
    tested.add(candC);
    if (commSize[candC] + 1 >= n) continue;
    const kiIn = computeCommEdgeSum(i, candC, commOf, symW);
    const deltaEdge = (2 * (kiIn - kiOut)) / twoM;
    const deltaNull = gamma * ((2 * ki * (sigmaTot[candC] - sigmaOldWithout)) / (twoM * twoM));
    const deltaQ = deltaEdge - deltaNull;
    if (deltaQ > bestDeltaQ) {
      bestDeltaQ = deltaQ;
      bestC = candC;
    }
  }
  return bestC;
}

export function partitionByLouvainModularity(nodes, depth = 0) {
  const n = nodes.length;
  if (n <= 3) return nodes.map((_, i) => [i]);
  const { symW, dirW } = buildCouplingMatrices(nodes);
  const deg = symW.map((row) => row.reduce((a, b) => a + b, 0));
  const twoM = deg.reduce((a, b) => a + b, 0);
  if (twoM <= 0 || twoM / Math.max(1, n) <= 2.9) {
    return { groups: nodes.map((_, i) => [i]), dirW };
  }

  const gamma = 1 + depth * 0.42;
  const commOf = nodes.map((_, i) => i);
  const commSize = Array.from({ length: n }, () => 1);
  const sigmaTot = [...deg];

  for (let pass = 0; pass < 16; pass++) {
    let moved = false;
    for (let i = 0; i < n; i++) {
      const prevC = commOf[i];
      const nextC = findBestCommunityMove(i, commOf, commSize, sigmaTot, deg, symW, twoM, gamma);
      if (nextC !== prevC) {
        commOf[i] = nextC;
        commSize[prevC] -= 1;
        commSize[nextC] += 1;
        sigmaTot[prevC] -= deg[i];
        sigmaTot[nextC] += deg[i];
        moved = true;
      }
    }
    if (!moved) break;
  }

  const bucketMap = new Map();
  commOf.forEach((c, idx) => {
    if (!bucketMap.has(c)) bucketMap.set(c, []);
    bucketMap.get(c).push(idx);
  });
  return { groups: [...bucketMap.values()], dirW };
}
