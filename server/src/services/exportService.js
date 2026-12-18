const Workload = require('../models/Workload');
const ApiError = require('../utils/ApiError');
const { patchManifests } = require('../engine/yamlPatcher');
const analysisService = require('./analysisService');

async function buildExport(cluster, { analysisId, statuses } = {}) {
  if (!cluster.manifests.length) throw ApiError.unprocessable('No manifests uploaded');
  const analysis = await analysisService.getForCluster(cluster._id, analysisId);
  const workloads = await Workload.find({ cluster: cluster._id }).lean();

  const files = patchManifests(
    cluster.manifests.map((m) => ({ filename: m.filename, content: m.content })),
    workloads,
    analysis.results,
    { statuses },
  );

  return {
    analysisId: analysis._id,
    totalChanges: files.reduce((n, f) => n + f.changes.length, 0),
    files,
  };
}

/** All patched files concatenated into one multi-document YAML, ready to `kubectl apply -f`. */
async function buildBundle(cluster, options) {
  const { files } = await buildExport(cluster, options);
  return files
    .map((f) => `# ---- ${f.filename} (rightsized by KubeTrim) ----\n${f.patched.replace(/\s*$/, '\n')}`)
    .join('---\n');
}

module.exports = { buildExport, buildBundle };
