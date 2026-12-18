const Analysis = require('../models/Analysis');
const Workload = require('../models/Workload');
const ApiError = require('../utils/ApiError');
const { recommendWorkload, DEFAULT_OPTIONS, STATUS_ORDER } = require('../engine/recommender');
const { summariseCosts } = require('../engine/costModel');
const { unitPricesFor } = require('../engine/pricing');
const metricsService = require('./metricsService');

/**
 * Run an analysis: join workloads (what is reserved) with usage stats (what is used),
 * produce per-container recommendations, roll up costs, and save the snapshot.
 */
async function analyze(cluster, options = {}) {
  const workloads = await Workload.find({ cluster: cluster._id }).lean();
  if (!workloads.length) {
    throw ApiError.unprocessable('Upload manifests (or load the demo data) before running an analysis');
  }
  if (!cluster.metricsSummary || !cluster.metricsSummary.samples) {
    throw ApiError.unprocessable('Upload usage metrics (or load the demo data) before running an analysis');
  }

  const stats = await metricsService.containerStats(cluster._id);
  const overrides = cluster.pricing || {};
  const prices = unitPricesFor(cluster.provider, {
    cpuCoreHour: overrides.cpuCoreHour,
    memoryGibHour: overrides.memoryGibHour,
  });
  const matched = new Set();

  const results = workloads.map((workload) => {
    const usageByContainer = new Map();
    for (const container of workload.containers) {
      const key = metricsService.seriesKey(workload.namespace, workload.name, container.name);
      if (stats.has(key)) {
        usageByContainer.set(container.name, stats.get(key));
        matched.add(key);
      }
    }
    return recommendWorkload(workload, usageByContainer, prices, options);
  });

  // Series in the metrics that matched no container usually mean a naming mismatch; surface them.
  const unmatchedSeries = [...stats.keys()].filter((k) => !matched.has(k)).sort();

  results.sort(
    (a, b) =>
      STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || b.monthlyCost.savings - a.monthlyCost.savings,
  );

  const statusCounts = Object.fromEntries(STATUS_ORDER.map((s) => [s, 0]));
  for (const r of results) statusCounts[r.status] += 1;

  const analysis = await Analysis.create({
    cluster: cluster._id,
    options: { ...DEFAULT_OPTIONS, ...options },
    prices,
    window: { from: cluster.metricsSummary.from, to: cluster.metricsSummary.to },
    totals: summariseCosts(results),
    statusCounts,
    results,
    unmatchedSeries,
  });

  cluster.lastAnalysisAt = analysis.createdAt;
  await cluster.save();
  return analysis;
}

function listForCluster(clusterId) {
  return Analysis.find({ cluster: clusterId })
    .select('createdAt totals statusCounts options')
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();
}

/** A specific analysis, or the latest one when analysisId is omitted. */
async function getForCluster(clusterId, analysisId) {
  const query = analysisId
    ? Analysis.findOne({ _id: analysisId, cluster: clusterId })
    : Analysis.findOne({ cluster: clusterId }).sort({ createdAt: -1 });
  const analysis = await query.lean();
  if (!analysis) {
    throw ApiError.notFound(analysisId ? 'Analysis not found' : 'No analysis yet: run one first');
  }
  return analysis;
}

module.exports = { analyze, listForCluster, getForCluster };
