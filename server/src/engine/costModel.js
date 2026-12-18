const { HOURS_PER_MONTH } = require('./pricing');

/**
 * Monthly cost of *reserving* resources.
 *
 * Kubernetes schedules on requests, so requests (not usage) are what occupy nodes
 * and therefore what you pay for. Unset requests cost nothing here, which is also
 * why the recommender flags them: the scheduler cannot account for them at all.
 */
function monthlyCost({ cpu, memory }, prices) {
  const cores = (cpu || 0) / 1000;
  const gib = (memory || 0) / 1024;
  return (cores * prices.cpuCoreHour + gib * prices.memoryGibHour) * HOURS_PER_MONTH;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

/**
 * Roll per-workload costs up into cluster and namespace totals.
 * @param {{namespace: string, monthlyCost: {current: number, recommended: number}}[]} workloads
 */
function summariseCosts(workloads) {
  const byNamespace = new Map();
  let current = 0;
  let recommended = 0;

  for (const w of workloads) {
    current += w.monthlyCost.current;
    recommended += w.monthlyCost.recommended;
    const ns = byNamespace.get(w.namespace) || { namespace: w.namespace, current: 0, recommended: 0, workloads: 0 };
    ns.current += w.monthlyCost.current;
    ns.recommended += w.monthlyCost.recommended;
    ns.workloads += 1;
    byNamespace.set(w.namespace, ns);
  }

  const namespaces = [...byNamespace.values()]
    .map((ns) => ({
      ...ns,
      current: round2(ns.current),
      recommended: round2(ns.recommended),
      savings: round2(ns.current - ns.recommended),
    }))
    .sort((a, b) => b.savings - a.savings);

  return {
    currentMonthly: round2(current),
    recommendedMonthly: round2(recommended),
    monthlySavings: round2(current - recommended),
    savingsPercent: current > 0 ? round2(((current - recommended) / current) * 100) : 0,
    byNamespace: namespaces,
  };
}

module.exports = { monthlyCost, summariseCosts, round2 };
