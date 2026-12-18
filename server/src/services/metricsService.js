const mongoose = require('mongoose');
const Metric = require('../models/Metric');
const { summarise } = require('../utils/stats');

const PERCENTILES = [0.5, 0.95, 0.99];
const INSERT_BATCH = 5000;

function toObjectId(id) {
  return id instanceof mongoose.Types.ObjectId ? id : new mongoose.Types.ObjectId(String(id));
}

function seriesKey(namespace, workload, container) {
  return `${namespace}/${workload}|${container}`;
}

/** Replace all samples of a cluster. Inserts in batches to keep memory and round-trips bounded. */
async function replaceSamples(clusterId, samples) {
  const cluster = toObjectId(clusterId);
  await Metric.deleteMany({ 'meta.cluster': cluster });

  for (let i = 0; i < samples.length; i += INSERT_BATCH) {
    const batch = samples.slice(i, i + INSERT_BATCH).map((s) => ({
      timestamp: s.timestamp,
      meta: { cluster, namespace: s.namespace, workload: s.workload, container: s.container, pod: s.pod },
      cpu: s.cpu,
      memory: s.memory,
    }));
    // ordered:false lets MongoDB insert the rest of a batch even if one document fails.
    await Metric.insertMany(batch, { ordered: false, lean: true });
  }

  const series = new Set(samples.map((s) => seriesKey(s.namespace, s.workload, s.container)));
  // A loop, not Math.min(...array): spreading 100k+ values overflows the call stack.
  let from = Infinity;
  let to = -Infinity;
  for (const s of samples) {
    const t = s.timestamp.getTime();
    if (t < from) from = t;
    if (t > to) to = t;
  }
  return { samples: samples.length, series: series.size, from: new Date(from), to: new Date(to) };
}

function shapeStats(row, cpu, memory) {
  const from = row.from ? new Date(row.from) : null;
  const to = row.to ? new Date(row.to) : null;
  return {
    cpu,
    memory,
    samples: row.samples,
    from,
    to,
    spanHours: from && to ? (to - from) / 3.6e6 : 0,
  };
}

function toPercentileStats(values, max) {
  if (!Array.isArray(values) || values.some((v) => typeof v !== 'number')) return null;
  const [p50, p95, p99] = values;
  return { p50, p95, p99, max };
}

/**
 * Per-container usage statistics for a whole cluster, computed inside MongoDB.
 * `$percentile` (MongoDB 7.0+) runs an approximate percentile algorithm over each group, so
 * the raw samples never leave the database.
 */
async function statsWithPercentileOperator(cluster) {
  const rows = await Metric.aggregate([
    { $match: { 'meta.cluster': cluster } },
    {
      $group: {
        _id: { namespace: '$meta.namespace', workload: '$meta.workload', container: '$meta.container' },
        cpuP: { $percentile: { input: '$cpu', p: PERCENTILES, method: 'approximate' } },
        memoryP: { $percentile: { input: '$memory', p: PERCENTILES, method: 'approximate' } },
        cpuMax: { $max: '$cpu' },
        memoryMax: { $max: '$memory' },
        samples: { $sum: 1 },
        from: { $min: '$timestamp' },
        to: { $max: '$timestamp' },
      },
    },
  ]).allowDiskUse(true);

  return rows.map((row) => ({
    id: row._id,
    stats: shapeStats(row, toPercentileStats(row.cpuP, row.cpuMax), toPercentileStats(row.memoryP, row.memoryMax)),
  }));
}

/** Fallback for MongoDB < 7.0: group in the database, compute percentiles in Node. */
async function statsInNode(cluster) {
  const rows = await Metric.aggregate([
    { $match: { 'meta.cluster': cluster } },
    {
      $group: {
        _id: { namespace: '$meta.namespace', workload: '$meta.workload', container: '$meta.container' },
        cpu: { $push: '$cpu' },
        memory: { $push: '$memory' },
        samples: { $sum: 1 },
        from: { $min: '$timestamp' },
        to: { $max: '$timestamp' },
      },
    },
  ]).allowDiskUse(true);

  return rows.map((row) => ({
    id: row._id,
    stats: shapeStats(row, summarise(row.cpu), summarise(row.memory)),
  }));
}

/**
 * @returns {Promise<Map<string, object>>} key "namespace/workload|container" -> usage stats
 */
async function containerStats(clusterId) {
  const cluster = toObjectId(clusterId);
  const usePercentile = mongoose.connection.get('supportsPercentile') !== false;
  const rows = usePercentile ? await statsWithPercentileOperator(cluster) : await statsInNode(cluster);

  return new Map(rows.map(({ id, stats }) => [seriesKey(id.namespace, id.workload, id.container), stats]));
}

/** Usage over time for one workload, bucketed by hour or day, for charts. */
async function usageSeries(clusterId, { namespace, workload, container, bucket = 'hour' }) {
  const match = {
    'meta.cluster': toObjectId(clusterId),
    'meta.namespace': namespace,
    'meta.workload': workload,
  };
  if (container) match['meta.container'] = container;

  const rows = await Metric.aggregate([
    { $match: match },
    {
      $group: {
        _id: { container: '$meta.container', t: { $dateTrunc: { date: '$timestamp', unit: bucket } } },
        cpuAvg: { $avg: '$cpu' },
        cpuMax: { $max: '$cpu' },
        memoryAvg: { $avg: '$memory' },
        memoryMax: { $max: '$memory' },
      },
    },
    { $sort: { '_id.container': 1, '_id.t': 1 } },
  ]);

  const byContainer = {};
  for (const row of rows) {
    const list = byContainer[row._id.container] || (byContainer[row._id.container] = []);
    list.push({
      t: row._id.t,
      cpuAvg: round1(row.cpuAvg),
      cpuMax: round1(row.cpuMax),
      memoryAvg: round1(row.memoryAvg),
      memoryMax: round1(row.memoryMax),
    });
  }
  return byContainer;
}

function round1(n) {
  return n == null ? null : Math.round(n * 10) / 10;
}

async function deleteForCluster(clusterId) {
  await Metric.deleteMany({ 'meta.cluster': toObjectId(clusterId) });
}

module.exports = { replaceSamples, containerStats, usageSeries, deleteForCluster, seriesKey, toObjectId };
