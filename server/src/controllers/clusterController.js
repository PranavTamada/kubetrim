const clusterService = require('../services/clusterService');
const ingestService = require('../services/ingestService');
const analysisService = require('../services/analysisService');
const simulationService = require('../services/simulationService');
const exportService = require('../services/exportService');
const metricsService = require('../services/metricsService');
const ApiError = require('../utils/ApiError');
const { nodeTypesFor } = require('../engine/pricing');
const { FLAG_INFO } = require('../engine/recommender');

// Every route below has already validated :id; this loads the cluster and checks ownership.
const owned = (req) => clusterService.getOwned(req.userId, req.params.id);

async function list(req, res) {
  res.json({ clusters: await clusterService.list(req.userId) });
}

async function create(req, res) {
  res.status(201).json({ cluster: await clusterService.create(req.userId, req.body) });
}

async function get(req, res) {
  const cluster = await owned(req);
  res.json({ cluster, nodeTypes: nodeTypesFor(cluster.provider), flagInfo: FLAG_INFO });
}

async function update(req, res) {
  res.json({ cluster: await clusterService.update(req.userId, req.params.id, req.body) });
}

async function remove(req, res) {
  await clusterService.remove(req.userId, req.params.id);
  res.status(204).end();
}

async function uploadManifests(req, res) {
  const cluster = await owned(req);
  res.status(201).json(await ingestService.uploadManifests(cluster, req.files));
}

async function uploadMetrics(req, res) {
  const cluster = await owned(req);
  res.status(201).json(await ingestService.uploadMetrics(cluster, req.file));
}

async function loadDemo(req, res) {
  const cluster = await owned(req);
  res.status(201).json(await ingestService.loadDemo(cluster));
}

async function workloads(req, res) {
  const cluster = await owned(req);
  res.json({ workloads: await clusterService.listWorkloads(cluster._id) });
}

async function analyze(req, res) {
  const cluster = await owned(req);
  res.status(201).json({ analysis: await analysisService.analyze(cluster, req.body) });
}

async function listAnalyses(req, res) {
  const cluster = await owned(req);
  res.json({ analyses: await analysisService.listForCluster(cluster._id) });
}

async function getAnalysis(req, res) {
  const cluster = await owned(req);
  const id = req.params.analysisId === 'latest' ? undefined : req.params.analysisId;
  res.json({ analysis: await analysisService.getForCluster(cluster._id, id) });
}

async function usage(req, res) {
  const cluster = await owned(req);
  const { workload, container, bucket } = req.validatedQuery;
  const [namespace, name] = workload.split('/');
  const series = await metricsService.usageSeries(cluster._id, { namespace, workload: name, container, bucket });
  if (!Object.keys(series).length) throw ApiError.notFound(`No usage data for ${workload}`);
  res.json({ workload, bucket, series });
}

async function simulate(req, res) {
  const cluster = await owned(req);
  res.json({ simulation: await simulationService.simulate(cluster, req.body) });
}

async function exportPreview(req, res) {
  const cluster = await owned(req);
  res.json(await exportService.buildExport(cluster, req.validatedQuery));
}

async function exportDownload(req, res) {
  const cluster = await owned(req);
  const bundle = await exportService.buildBundle(cluster, req.validatedQuery);
  const safeName = cluster.name.replace(/[^\w.-]+/g, '-');
  res.setHeader('Content-Type', 'application/yaml; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}-rightsized.yaml"`);
  res.send(bundle);
}

module.exports = {
  list,
  create,
  get,
  update,
  remove,
  uploadManifests,
  uploadMetrics,
  loadDemo,
  workloads,
  analyze,
  listAnalyses,
  getAnalysis,
  usage,
  simulate,
  exportPreview,
  exportDownload,
};
