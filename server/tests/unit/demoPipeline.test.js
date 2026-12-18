/**
 * Runs the whole engine on the demo dataset without a database, using the JS percentile
 * implementation. Guards the "story" the demo tells: each showcase workload must land in the
 * status it was designed to demonstrate.
 */
const { parseManifests } = require('../../src/parsers/manifestParser');
const { demoManifestFiles, generateSamples, samplesToCsv } = require('../../src/seed/demoGenerator');
const { parseMetrics } = require('../../src/parsers/metricsParser');
const { summarise } = require('../../src/utils/stats');
const { recommendWorkload } = require('../../src/engine/recommender');
const { summariseCosts } = require('../../src/engine/costModel');
const { unitPricesFor, nodeTypesFor } = require('../../src/engine/pricing');
const { compareNodeTypes } = require('../../src/engine/binpack');
const { workloadFromPod } = require('../../scripts/exportPrometheus');

function analyse(samples) {
  const { workloads } = parseManifests(demoManifestFiles());
  const groups = new Map();
  for (const s of samples) {
    const key = `${s.namespace}/${s.workload}|${s.container}`;
    const g = groups.get(key) || { cpu: [], memory: [], from: Infinity, to: -Infinity };
    g.cpu.push(s.cpu);
    g.memory.push(s.memory);
    g.from = Math.min(g.from, s.timestamp.getTime());
    g.to = Math.max(g.to, s.timestamp.getTime());
    groups.set(key, g);
  }
  const prices = unitPricesFor('aws');
  return workloads.map((w) => {
    const usage = new Map();
    for (const c of w.containers) {
      const g = groups.get(`${w.key}|${c.name}`);
      if (g)
        usage.set(c.name, {
          cpu: summarise(g.cpu),
          memory: summarise(g.memory),
          samples: g.cpu.length,
          spanHours: (g.to - g.from) / 3.6e6,
        });
    }
    return recommendWorkload(w, usage, prices);
  });
}

const END = new Date('2026-12-16T00:00:00Z');

describe('demo dataset end-to-end', () => {
  const samples = generateSamples({ end: END });
  const results = analyse(samples);
  const byKey = Object.fromEntries(results.map((r) => [r.key, r]));

  test('is deterministic for a fixed seed and end time', () => {
    expect(generateSamples({ end: END }).slice(0, 5)).toEqual(samples.slice(0, 5));
  });

  test.each([
    ['shop/storefront', 'oversized'],
    ['data/redis', 'oversized'],
    ['shop/checkout', 'at-risk'],
    ['platform/grafana', 'at-risk'],
    ['data/etl-worker', 'unset'],
    ['shop/payments-api', 'right-sized'],
    ['data/report-builder', 'no-data'],
  ])('%s is %s', (key, status) => {
    expect(byKey[key].status).toBe(status);
  });

  test('checkout is flagged for OOM risk', () => {
    expect(byKey['shop/checkout'].flags).toContain('OOM_RISK');
  });

  test('shows meaningful savings overall', () => {
    const totals = summariseCosts(results);
    expect(totals.savingsPercent).toBeGreaterThan(25);
    expect(totals.byNamespace[0].namespace).toBe('shop');
  });

  test('recommended requests need fewer nodes', () => {
    const { best } = compareNodeTypes(results, nodeTypesFor('aws'));
    expect(best.recommended.monthlyCost).toBeLessThan(best.current.monthlyCost);
  });

  test('CSV export of the demo round-trips through the metrics parser', () => {
    const subset = samples.slice(0, 500);
    const { samples: parsed, rejected } = parseMetrics(Buffer.from(samplesToCsv(subset)), 'demo.csv');
    expect(rejected).toBe(0);
    expect(parsed[10]).toMatchObject({ workload: subset[10].workload, cpu: subset[10].cpu, memory: subset[10].memory });
  });
});

describe('workloadFromPod (Prometheus export helper)', () => {
  test.each([
    ['cart-api-7d9f8b6c5-x2k4q', 'cart-api'],
    ['redis-0', 'redis'],
    ['my-cache-0', 'my-cache'],
    ['fluent-bit-x7k2p', 'fluent-bit'],
    ['standalone', 'standalone'],
  ])('%s -> %s', (pod, workload) => {
    expect(workloadFromPod(pod)).toBe(workload);
  });
});
