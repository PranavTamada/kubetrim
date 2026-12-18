const ApiError = require('../utils/ApiError');
const { compareNodeTypes } = require('../engine/binpack');
const { nodeTypesFor } = require('../engine/pricing');
const analysisService = require('./analysisService');

async function simulate(cluster, { analysisId, nodeTypes } = {}) {
  const analysis = await analysisService.getForCluster(cluster._id, analysisId);
  const catalog = nodeTypesFor(cluster.provider);

  let selected = catalog;
  if (nodeTypes) {
    const unknown = nodeTypes.filter((name) => !catalog.some((n) => n.name === name));
    if (unknown.length) {
      throw ApiError.badRequest(`Unknown node type(s) for ${cluster.provider}: ${unknown.join(', ')}`);
    }
    selected = catalog.filter((n) => nodeTypes.includes(n.name));
  }

  // Workloads without usage data keep their current requests in both scenarios.
  const comparison = compareNodeTypes(analysis.results, selected);
  return { analysisId: analysis._id, provider: cluster.provider, ...comparison };
}

module.exports = { simulate };
