const mongoose = require('mongoose');

const manifestFileSchema = new mongoose.Schema(
  {
    filename: { type: String, required: true },
    content: { type: String, required: true },
  },
  { _id: false, timestamps: { createdAt: 'uploadedAt', updatedAt: false } },
);

const clusterSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    provider: { type: String, enum: ['aws', 'gcp', 'azure'], default: 'aws' },
    // Optional overrides of the provider's default unit prices (USD).
    pricing: {
      cpuCoreHour: { type: Number, min: 0 },
      memoryGibHour: { type: Number, min: 0 },
    },
    manifests: { type: [manifestFileSchema], default: [] },
    metricsSummary: {
      samples: { type: Number, default: 0 },
      series: { type: Number, default: 0 },
      from: Date,
      to: Date,
    },
    lastAnalysisAt: Date,
  },
  { timestamps: true },
);

clusterSchema.index({ owner: 1, name: 1 }, { unique: true });

clusterSchema.set('toJSON', {
  transform: (_doc, ret) => {
    // Manifest bodies can be large; list endpoints only need the names.
    if (Array.isArray(ret.manifests)) {
      ret.manifests = ret.manifests.map(({ filename, uploadedAt, content }) => ({
        filename,
        uploadedAt,
        bytes: Buffer.byteLength(content || ''),
      }));
    }
    delete ret.__v;
    return ret;
  },
});

module.exports = mongoose.model('Cluster', clusterSchema);
