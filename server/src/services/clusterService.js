const Cluster = require('../models/Cluster');
const Workload = require('../models/Workload');
const Analysis = require('../models/Analysis');
const ApiError = require('../utils/ApiError');
const metricsService = require('./metricsService');

function list(ownerId) {
  return Cluster.find({ owner: ownerId }).sort({ updatedAt: -1 });
}

function create(ownerId, data) {
  return Cluster.create({ ...data, owner: ownerId });
}

/** Loads a cluster and enforces ownership. Returns 404 (not 403) so ids can't be probed. */
async function getOwned(ownerId, clusterId) {
  const cluster = await Cluster.findOne({ _id: clusterId, owner: ownerId });
  if (!cluster) throw ApiError.notFound('Cluster not found');
  return cluster;
}

async function update(ownerId, clusterId, data) {
  const cluster = await getOwned(ownerId, clusterId);
  if (data.name !== undefined) cluster.name = data.name;
  if (data.provider !== undefined) cluster.provider = data.provider;
  if (data.pricing !== undefined) cluster.pricing = data.pricing;
  await cluster.save();
  return cluster;
}

async function remove(ownerId, clusterId) {
  const cluster = await getOwned(ownerId, clusterId);
  await Promise.all([
    Workload.deleteMany({ cluster: cluster._id }),
    Analysis.deleteMany({ cluster: cluster._id }),
    metricsService.deleteForCluster(cluster._id),
  ]);
  await cluster.deleteOne();
}

function listWorkloads(clusterId) {
  return Workload.find({ cluster: clusterId }).sort({ namespace: 1, name: 1 }).lean();
}

module.exports = { list, create, getOwned, update, remove, listWorkloads };
