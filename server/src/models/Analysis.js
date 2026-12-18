const mongoose = require('mongoose');

/**
 * A saved snapshot of one analysis run. Results are stored as plain documents (Mixed) because
 * they are produced and consumed as a whole by the engine and never queried field-by-field;
 * keeping snapshots lets users compare runs over time.
 */
const analysisSchema = new mongoose.Schema(
  {
    cluster: { type: mongoose.Schema.Types.ObjectId, ref: 'Cluster', required: true, index: true },
    options: { type: mongoose.Schema.Types.Mixed, default: {} },
    prices: { type: mongoose.Schema.Types.Mixed, required: true },
    window: { from: Date, to: Date },
    totals: { type: mongoose.Schema.Types.Mixed, required: true },
    statusCounts: { type: mongoose.Schema.Types.Mixed, required: true },
    results: { type: [mongoose.Schema.Types.Mixed], default: [] },
    unmatchedSeries: { type: [String], default: [] },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

analysisSchema.index({ cluster: 1, createdAt: -1 });

module.exports = mongoose.model('Analysis', analysisSchema);
