const mongoose = require('mongoose');

/**
 * One usage sample for one container in one pod.
 *
 * Stored in a MongoDB *time-series collection*: MongoDB groups samples that share the same
 * `meta` into compressed buckets, which keeps storage small and makes range + group queries fast.
 * Everything we filter or group on lives inside `meta`.
 */
const metricSchema = new mongoose.Schema(
  {
    timestamp: { type: Date, required: true },
    meta: {
      cluster: { type: mongoose.Schema.Types.ObjectId, required: true },
      namespace: { type: String, required: true },
      workload: { type: String, required: true },
      container: { type: String, required: true },
      pod: { type: String },
    },
    cpu: { type: Number }, // millicores
    memory: { type: Number }, // MiB
  },
  {
    versionKey: false,
    timeseries: {
      timeField: 'timestamp',
      metaField: 'meta',
      granularity: 'minutes',
    },
    autoCreate: true,
  },
);

metricSchema.index({ 'meta.cluster': 1, 'meta.namespace': 1, 'meta.workload': 1, timestamp: 1 });

module.exports = mongoose.model('Metric', metricSchema);
