const mongoose = require('mongoose');

const quantitySchema = {
  cpu: { type: Number, default: null }, // millicores
  memory: { type: Number, default: null }, // MiB
};

const containerSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    index: { type: Number, required: true },
    requests: quantitySchema,
    limits: quantitySchema,
  },
  { _id: false },
);

const workloadSchema = new mongoose.Schema(
  {
    cluster: { type: mongoose.Schema.Types.ObjectId, ref: 'Cluster', required: true },
    key: { type: String, required: true }, // "namespace/name"
    namespace: { type: String, required: true },
    name: { type: String, required: true },
    kind: { type: String, required: true },
    replicas: { type: Number, default: 1, min: 0 },
    isDaemonSet: { type: Boolean, default: false },
    // Where this workload lives in the uploaded YAML, so the patcher can write back to it.
    source: {
      filename: { type: String, required: true },
      docIndex: { type: Number, required: true },
      containersPath: { type: [mongoose.Schema.Types.Mixed], required: true },
    },
    containers: { type: [containerSchema], default: [] },
  },
  { timestamps: true },
);

workloadSchema.index({ cluster: 1, key: 1 }, { unique: true });

module.exports = mongoose.model('Workload', workloadSchema);
