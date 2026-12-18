const { roundUp } = require('../utils/units');
const { monthlyCost, round2 } = require('./costModel');

/**
 * How recommendations are derived (all values are per container, per pod):
 *
 *   CPU request     = p95(cpu)    x cpuHeadroom      CPU is compressible: going over only slows the
 *                                                    container down, so a high percentile is enough.
 *   Memory request  = p99(memory) x memoryHeadroom   Memory is not compressible: exceeding it under node
 *                                                    pressure gets the pod evicted, so we use p99.
 *   Memory limit    = max(memory) x memoryLimitHeadroom, never below the request.
 *                                                    Exceeding a memory limit is an OOM kill.
 *   CPU limit       = kept only if the workload already had one (CPU limits cause throttling,
 *                     so we never introduce them), sized from max(cpu).
 */
const DEFAULT_OPTIONS = {
  cpuHeadroom: 1.15,
  memoryHeadroom: 1.2,
  memoryLimitHeadroom: 1.25,
  cpuLimitHeadroom: 1.2,
  minCpu: 10, // millicores
  minMemory: 32, // MiB
  cpuStep: 5,
  memoryStep: 8,
  // A request is only called oversized if it is at least this many times the recommendation
  // AND the absolute difference is worth changing a manifest for.
  oversizeRatio: 1.3,
  minCpuDelta: 50,
  minMemoryDelta: 64,
  riskThreshold: 0.9, // fraction of a limit that counts as "about to hit it"
  minSamples: 30,
};

const FLAG_INFO = {
  OOM_RISK: { severity: 'critical', label: 'Memory peak near limit (OOM kill risk)' },
  CPU_THROTTLING_RISK: { severity: 'high', label: 'CPU usage near limit (throttling)' },
  UNDER_PROVISIONED_MEMORY: { severity: 'high', label: 'Memory usage above request (eviction risk)' },
  UNDER_PROVISIONED_CPU: { severity: 'medium', label: 'CPU usage above request' },
  NO_MEMORY_REQUEST: { severity: 'medium', label: 'No memory request set' },
  NO_CPU_REQUEST: { severity: 'medium', label: 'No CPU request set' },
  NO_MEMORY_LIMIT: { severity: 'low', label: 'No memory limit set' },
  OVER_PROVISIONED_CPU: { severity: 'info', label: 'CPU request far above usage' },
  OVER_PROVISIONED_MEMORY: { severity: 'info', label: 'Memory request far above usage' },
  LOW_CONFIDENCE: { severity: 'info', label: 'Too little data for a confident recommendation' },
};

const RISK_FLAGS = ['OOM_RISK', 'CPU_THROTTLING_RISK', 'UNDER_PROVISIONED_MEMORY', 'UNDER_PROVISIONED_CPU'];
const UNSET_FLAGS = ['NO_CPU_REQUEST', 'NO_MEMORY_REQUEST'];
const OVERSIZE_FLAGS = ['OVER_PROVISIONED_CPU', 'OVER_PROVISIONED_MEMORY'];

// Worst first; a workload takes the worst status of its containers.
const STATUS_ORDER = ['at-risk', 'oversized', 'unset', 'right-sized', 'no-data'];

function statusFor(flags, hasUsage) {
  if (!hasUsage) return 'no-data';
  if (flags.some((f) => RISK_FLAGS.includes(f))) return 'at-risk';
  if (flags.some((f) => OVERSIZE_FLAGS.includes(f))) return 'oversized';
  if (flags.some((f) => UNSET_FLAGS.includes(f))) return 'unset';
  return 'right-sized';
}

function confidenceFor(usage, opts) {
  if (!usage) return 'none';
  const hours = usage.spanHours || 0;
  if (usage.samples >= 500 && hours >= 24 * 7) return 'high';
  if (usage.samples >= opts.minSamples && hours >= 24) return 'medium';
  return 'low';
}

function isOversized(current, recommended, ratio, minDelta) {
  return current != null && current >= recommended * ratio && current - recommended >= minDelta;
}

/**
 * @param {{requests: {cpu, memory}, limits: {cpu, memory}}} container current settings (m / MiB, null if unset)
 * @param {object|null} usage { cpu: {p50,p95,p99,max}|null, memory: {...}|null, samples, spanHours }
 */
function recommendContainer(container, usage, options = {}) {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const current = {
    requests: { cpu: container.requests.cpu ?? null, memory: container.requests.memory ?? null },
    limits: { cpu: container.limits.cpu ?? null, memory: container.limits.memory ?? null },
  };
  const flags = [];

  if (current.requests.cpu == null) flags.push('NO_CPU_REQUEST');
  if (current.requests.memory == null) flags.push('NO_MEMORY_REQUEST');
  if (current.limits.memory == null) flags.push('NO_MEMORY_LIMIT');

  const cpu = usage && usage.cpu;
  const mem = usage && usage.memory;

  // Start from current values; only overwrite what we have evidence for.
  const recommended = JSON.parse(JSON.stringify(current));

  if (cpu) {
    recommended.requests.cpu = Math.max(opts.minCpu, roundUp(cpu.p95 * opts.cpuHeadroom, opts.cpuStep));
    if (current.limits.cpu != null) {
      recommended.limits.cpu = Math.max(
        recommended.requests.cpu,
        roundUp(cpu.max * opts.cpuLimitHeadroom, opts.cpuStep),
      );
    }
    if (current.requests.cpu != null && cpu.p95 > current.requests.cpu) flags.push('UNDER_PROVISIONED_CPU');
    if (current.limits.cpu != null && cpu.p99 >= current.limits.cpu * opts.riskThreshold)
      flags.push('CPU_THROTTLING_RISK');
    if (isOversized(current.requests.cpu, recommended.requests.cpu, opts.oversizeRatio, opts.minCpuDelta)) {
      flags.push('OVER_PROVISIONED_CPU');
    }
  }

  if (mem) {
    recommended.requests.memory = Math.max(opts.minMemory, roundUp(mem.p99 * opts.memoryHeadroom, opts.memoryStep));
    recommended.limits.memory = Math.max(
      recommended.requests.memory,
      roundUp(mem.max * opts.memoryLimitHeadroom, opts.memoryStep),
    );
    if (current.requests.memory != null && mem.p99 > current.requests.memory) flags.push('UNDER_PROVISIONED_MEMORY');
    if (current.limits.memory != null && mem.max >= current.limits.memory * opts.riskThreshold) flags.push('OOM_RISK');
    if (isOversized(current.requests.memory, recommended.requests.memory, opts.oversizeRatio, opts.minMemoryDelta)) {
      flags.push('OVER_PROVISIONED_MEMORY');
    }
  }

  const confidence = confidenceFor(usage, opts);
  if (usage && confidence === 'low') flags.push('LOW_CONFIDENCE');

  return {
    current,
    recommended,
    flags,
    status: statusFor(flags, Boolean(cpu || mem)),
    confidence,
  };
}

/**
 * @param {object} workload from the manifest parser / Workload model
 * @param {Map<string, object>} usageByContainer container name -> usage stats
 * @param {{cpuCoreHour: number, memoryGibHour: number}} prices
 */
function recommendWorkload(workload, usageByContainer, prices, options = {}) {
  const replicas = workload.replicas ?? 1;
  let currentCost = 0;
  let recommendedCost = 0;

  const containers = workload.containers.map((container) => {
    const usage = usageByContainer.get(container.name) || null;
    const result = recommendContainer(container, usage, options);
    const cost = {
      current: monthlyCost(result.current.requests, prices) * replicas,
      recommended: monthlyCost(result.recommended.requests, prices) * replicas,
    };
    currentCost += cost.current;
    recommendedCost += cost.recommended;
    return {
      name: container.name,
      index: container.index,
      usage,
      ...result,
      monthlyCost: { current: round2(cost.current), recommended: round2(cost.recommended) },
    };
  });

  const status = containers.map((c) => c.status).sort((a, b) => STATUS_ORDER.indexOf(a) - STATUS_ORDER.indexOf(b))[0];

  return {
    key: workload.key,
    namespace: workload.namespace,
    name: workload.name,
    kind: workload.kind,
    replicas,
    isDaemonSet: Boolean(workload.isDaemonSet),
    status,
    flags: [...new Set(containers.flatMap((c) => c.flags))],
    containers,
    monthlyCost: {
      current: round2(currentCost),
      recommended: round2(recommendedCost),
      savings: round2(currentCost - recommendedCost),
    },
  };
}

module.exports = { DEFAULT_OPTIONS, FLAG_INFO, STATUS_ORDER, recommendContainer, recommendWorkload };
