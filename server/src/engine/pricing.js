/**
 * Approximate on-demand list prices (USD), used for estimates only.
 * They are deliberately easy to override per cluster: see Cluster.pricing.
 *
 * Unit prices are derived from general-purpose instances of each provider
 * (roughly: instance price split between vCPU and memory).
 */

const HOURS_PER_MONTH = 730;

const UNIT_PRICES = {
  aws: { cpuCoreHour: 0.0316, memoryGibHour: 0.0042 },
  gcp: { cpuCoreHour: 0.0219, memoryGibHour: 0.0029 },
  azure: { cpuCoreHour: 0.0316, memoryGibHour: 0.0042 },
};

/**
 * Node types for the packing simulator.
 * `allocatable` reflects capacity left after kubelet / system reservations (~8% CPU, ~15% memory),
 * which is why a 2 vCPU node cannot fit 2000m of pod requests.
 */
const NODE_TYPES = {
  aws: [
    { name: 'm5.large', cpu: 2000, memory: 8 * 1024, hourly: 0.096 },
    { name: 'm5.xlarge', cpu: 4000, memory: 16 * 1024, hourly: 0.192 },
    { name: 'm5.2xlarge', cpu: 8000, memory: 32 * 1024, hourly: 0.384 },
    { name: 'c5.xlarge', cpu: 4000, memory: 8 * 1024, hourly: 0.17 },
    { name: 'r5.large', cpu: 2000, memory: 16 * 1024, hourly: 0.126 },
  ],
  gcp: [
    { name: 'e2-standard-2', cpu: 2000, memory: 8 * 1024, hourly: 0.067 },
    { name: 'e2-standard-4', cpu: 4000, memory: 16 * 1024, hourly: 0.134 },
    { name: 'e2-standard-8', cpu: 8000, memory: 32 * 1024, hourly: 0.268 },
    { name: 'e2-highcpu-4', cpu: 4000, memory: 4 * 1024, hourly: 0.099 },
    { name: 'e2-highmem-2', cpu: 2000, memory: 16 * 1024, hourly: 0.09 },
  ],
  azure: [
    { name: 'D2s_v5', cpu: 2000, memory: 8 * 1024, hourly: 0.096 },
    { name: 'D4s_v5', cpu: 4000, memory: 16 * 1024, hourly: 0.192 },
    { name: 'D8s_v5', cpu: 8000, memory: 32 * 1024, hourly: 0.384 },
    { name: 'F4s_v2', cpu: 4000, memory: 8 * 1024, hourly: 0.169 },
    { name: 'E2s_v5', cpu: 2000, memory: 16 * 1024, hourly: 0.126 },
  ],
};

const ALLOCATABLE_FRACTION = { cpu: 0.92, memory: 0.85 };

function nodeTypesFor(provider) {
  const list = NODE_TYPES[provider] || NODE_TYPES.aws;
  return list.map((node) => ({
    ...node,
    allocatable: {
      cpu: Math.floor(node.cpu * ALLOCATABLE_FRACTION.cpu),
      memory: Math.floor(node.memory * ALLOCATABLE_FRACTION.memory),
    },
  }));
}

/** Effective unit prices: provider defaults, overridden by any custom values on the cluster. */
function unitPricesFor(provider, overrides = {}) {
  const base = UNIT_PRICES[provider] || UNIT_PRICES.aws;
  return {
    cpuCoreHour: overrides.cpuCoreHour ?? base.cpuCoreHour,
    memoryGibHour: overrides.memoryGibHour ?? base.memoryGibHour,
  };
}

module.exports = { HOURS_PER_MONTH, UNIT_PRICES, NODE_TYPES, nodeTypesFor, unitPricesFor };
