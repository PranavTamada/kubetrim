const { HOURS_PER_MONTH } = require('./pricing');
const { round2 } = require('./costModel');

/**
 * Node-count simulation using 2-D First-Fit Decreasing bin packing.
 *
 * Every replica of a workload becomes one "item" with a CPU and a memory size (the sum of its
 * containers' requests, which is what the Kubernetes scheduler uses). Items are sorted by their
 * dominant share of a node (the larger of cpu/nodeCpu and memory/nodeMemory) and each one goes
 * into the first node with room for BOTH dimensions; if none has room, a new node is opened.
 *
 * FFD is a heuristic: it is not guaranteed optimal (bin packing is NP-hard), but for 1-D it is
 * proven to use at most 11/9 OPT + 6/9 bins and in practice lands very close to the lower bound,
 * which we report alongside so the gap is visible.
 *
 * DaemonSets run one pod on every node, so their requests are subtracted from each node's
 * capacity instead of being packed.
 */

function podSize(workload, scenario) {
  return workload.containers.reduce(
    (acc, c) => {
      const req = c[scenario].requests;
      acc.cpu += req.cpu || 0;
      acc.memory += req.memory || 0;
      return acc;
    },
    { cpu: 0, memory: 0 },
  );
}

/**
 * @param {object[]} workloads analysis results (each with containers[].current/recommended.requests)
 * @param {'current'|'recommended'} scenario which requests to pack
 * @param {{name, allocatable: {cpu, memory}, hourly}} nodeType
 */
function packWorkloads(workloads, scenario, nodeType) {
  const daemonOverhead = { cpu: 0, memory: 0 };
  const items = [];

  for (const w of workloads) {
    const size = podSize(w, scenario);
    if (w.isDaemonSet) {
      daemonOverhead.cpu += size.cpu;
      daemonOverhead.memory += size.memory;
      continue;
    }
    for (let i = 0; i < w.replicas; i += 1) {
      items.push({ key: w.key, replica: i, ...size });
    }
  }

  const capacity = {
    cpu: nodeType.allocatable.cpu - daemonOverhead.cpu,
    memory: nodeType.allocatable.memory - daemonOverhead.memory,
  };

  const base = { nodeType: nodeType.name, scenario, daemonOverhead };

  if (capacity.cpu <= 0 || capacity.memory <= 0) {
    return {
      ...base,
      feasible: false,
      reason: 'DaemonSet requests alone exceed this node type',
      nodeCount: null,
      lowerBound: null,
      monthlyCost: null,
      unschedulable: items.map((it) => it.key),
      nodes: [],
    };
  }

  const dominantShare = (it) => Math.max(it.cpu / capacity.cpu, it.memory / capacity.memory);
  items.sort((a, b) => dominantShare(b) - dominantShare(a) || b.cpu - a.cpu || a.key.localeCompare(b.key));

  const nodes = [];
  const unschedulable = [];

  for (const item of items) {
    if (item.cpu > capacity.cpu || item.memory > capacity.memory) {
      unschedulable.push(item.key);
      continue;
    }
    let target = nodes.find((n) => n.cpu + item.cpu <= capacity.cpu && n.memory + item.memory <= capacity.memory);
    if (!target) {
      target = { cpu: 0, memory: 0, pods: [] };
      nodes.push(target);
    }
    target.cpu += item.cpu;
    target.memory += item.memory;
    target.pods.push(item.key);
  }

  // Totals over pods that were actually placed (oversized pods can never fit, so they are reported
  // separately and must not inflate the lower bound).
  const totals = nodes.reduce((acc, n) => ({ cpu: acc.cpu + n.cpu, memory: acc.memory + n.memory }), {
    cpu: 0,
    memory: 0,
  });
  // No packing can beat this: total demand divided by per-node capacity, per dimension.
  const lowerBound = Math.max(1, Math.ceil(Math.max(totals.cpu / capacity.cpu, totals.memory / capacity.memory)));
  const nodeCount = Math.max(nodes.length, 1); // a cluster with only DaemonSets still needs a node

  const allocCpu = nodeCount * nodeType.allocatable.cpu;
  const allocMem = nodeCount * nodeType.allocatable.memory;

  return {
    ...base,
    feasible: unschedulable.length === 0,
    reason: unschedulable.length ? `${unschedulable.length} pod(s) are larger than one node` : null,
    nodeCount,
    lowerBound,
    monthlyCost: round2(nodeCount * nodeType.hourly * HOURS_PER_MONTH),
    requestedUtilization: {
      cpu: round2(((totals.cpu + daemonOverhead.cpu * nodeCount) / allocCpu) * 100),
      memory: round2(((totals.memory + daemonOverhead.memory * nodeCount) / allocMem) * 100),
    },
    unschedulable: [...new Set(unschedulable)],
    nodes: nodes.map((n, i) => ({
      index: i,
      cpuUsed: Math.round(n.cpu + daemonOverhead.cpu),
      memoryUsed: Math.round(n.memory + daemonOverhead.memory),
      podCount: n.pods.length,
    })),
  };
}

/**
 * Run both scenarios on every node type and pick the cheapest feasible recommended layout.
 */
function compareNodeTypes(workloads, nodeTypes) {
  const rows = nodeTypes.map((nodeType) => ({
    nodeType: {
      name: nodeType.name,
      cpu: nodeType.cpu,
      memory: nodeType.memory,
      hourly: nodeType.hourly,
      allocatable: nodeType.allocatable,
    },
    current: packWorkloads(workloads, 'current', nodeType),
    recommended: packWorkloads(workloads, 'recommended', nodeType),
  }));

  const cheapest = (scenario) =>
    rows.filter((r) => r[scenario].feasible).sort((a, b) => a[scenario].monthlyCost - b[scenario].monthlyCost)[0] ||
    null;

  const bestCurrent = cheapest('current');
  const bestRecommended = cheapest('recommended');

  return {
    rows,
    best: {
      current: bestCurrent && { nodeType: bestCurrent.nodeType.name, ...pick(bestCurrent.current) },
      recommended: bestRecommended && { nodeType: bestRecommended.nodeType.name, ...pick(bestRecommended.recommended) },
    },
  };
}

function pick(result) {
  return { nodeCount: result.nodeCount, monthlyCost: result.monthlyCost };
}

module.exports = { packWorkloads, compareNodeTypes, podSize };
