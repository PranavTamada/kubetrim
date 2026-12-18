/**
 * Small statistics helpers.
 *
 * Production stats are computed inside MongoDB with `$percentile` (see services/metricsService.js).
 * These pure versions are used as a fallback for MongoDB < 7.0 and as the reference
 * implementation in unit tests.
 */

/** Linear-interpolation percentile (same definition as numpy's default). `p` is in [0, 1]. */
function percentile(sortedValues, p) {
  if (!sortedValues.length) return null;
  if (sortedValues.length === 1) return sortedValues[0];
  const rank = p * (sortedValues.length - 1);
  const lower = Math.floor(rank);
  const upper = Math.ceil(rank);
  if (lower === upper) return sortedValues[lower];
  const weight = rank - lower;
  return sortedValues[lower] * (1 - weight) + sortedValues[upper] * weight;
}

/** Summarise a list of numbers into the percentiles the recommender needs. */
function summarise(values) {
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  return {
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    p99: percentile(sorted, 0.99),
    max: sorted[sorted.length - 1],
  };
}

module.exports = { percentile, summarise };
