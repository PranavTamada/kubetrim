const Workload = require('../models/Workload');
const ApiError = require('../utils/ApiError');
const { parseManifests } = require('../parsers/manifestParser');
const { parseMetrics } = require('../parsers/metricsParser');
const { demoManifestFiles, generateSamples } = require('../seed/demoGenerator');
const metricsService = require('./metricsService');

/**
 * Replace a cluster's manifests and workloads.
 * Parsing happens first, so a bad upload never leaves the cluster half-updated.
 */
async function saveManifests(cluster, files) {
  if (!files.length) throw ApiError.badRequest('Upload at least one .yaml or .yml file');

  const names = files.map((f) => f.filename);
  const duplicate = names.find((n, i) => names.indexOf(n) !== i);
  if (duplicate) throw ApiError.badRequest(`File "${duplicate}" was uploaded twice`);

  const { workloads, warnings } = parseManifests(files);

  await Workload.deleteMany({ cluster: cluster._id });
  await Workload.insertMany(workloads.map((w) => ({ ...w, cluster: cluster._id })));

  cluster.manifests = files;
  await cluster.save();

  return {
    workloads: workloads.length,
    containers: workloads.reduce((n, w) => n + w.containers.length, 0),
    warnings,
  };
}

async function uploadManifests(cluster, uploadedFiles = []) {
  const files = uploadedFiles.map((f) => ({ filename: f.originalname, content: f.buffer.toString('utf8') }));
  return saveManifests(cluster, files);
}

async function saveSamples(cluster, samples) {
  const summary = await metricsService.replaceSamples(cluster._id, samples);
  cluster.metricsSummary = summary;
  await cluster.save();
  return summary;
}

async function uploadMetrics(cluster, file) {
  if (!file) throw ApiError.badRequest('Upload a .csv or .json metrics file in the "file" field');
  const { samples, warnings, rejected } = parseMetrics(file.buffer, file.originalname);
  const summary = await saveSamples(cluster, samples);
  return { ...summary, rejected, warnings };
}

/** Load the built-in demo dataset (manifests + 7 days of usage) into a cluster. */
async function loadDemo(cluster) {
  const manifests = await saveManifests(cluster, demoManifestFiles());
  const metrics = await saveSamples(cluster, generateSamples({ end: new Date() }));
  return { manifests, metrics };
}

module.exports = { uploadManifests, uploadMetrics, loadDemo };
