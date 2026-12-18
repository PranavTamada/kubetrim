/**
 * Kubernetes resource quantity helpers.
 *
 * Internally KubeTrim stores:
 *   - CPU in millicores (1 core = 1000m)
 *   - Memory in MiB (1 MiB = 1024 * 1024 bytes)
 *
 * Reference: https://kubernetes.io/docs/reference/kubernetes-api/common-definitions/quantity/
 */

const MIB = 1024 * 1024;

// Binary (power-of-two) and decimal (power-of-ten) suffixes, as byte multipliers.
const MEMORY_SUFFIXES = {
  Ki: 1024,
  Mi: 1024 ** 2,
  Gi: 1024 ** 3,
  Ti: 1024 ** 4,
  Pi: 1024 ** 5,
  Ei: 1024 ** 6,
  k: 1e3,
  K: 1e3, // not in the spec, but common in hand-written manifests
  M: 1e6,
  G: 1e9,
  T: 1e12,
  P: 1e15,
  E: 1e18,
  m: 1e-3, // "milli-bytes": legal but almost always a mistake
};

const QUANTITY_RE = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)([a-zA-Z]*)$/;

class QuantityError extends Error {
  constructor(message) {
    super(message);
    this.name = 'QuantityError';
  }
}

function splitQuantity(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  const text = String(raw).trim();
  const match = QUANTITY_RE.exec(text);
  if (!match) throw new QuantityError(`Invalid quantity "${text}"`);
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value < 0) throw new QuantityError(`Invalid quantity "${text}"`);
  return { value, suffix: match[2] };
}

/** "500m" -> 500, "2" -> 2000, "0.25" -> 250. Returns null for empty input. */
function parseCpu(raw) {
  const parts = splitQuantity(raw);
  if (!parts) return null;
  const { value, suffix } = parts;
  if (suffix === '') return value * 1000;
  if (suffix === 'm') return value;
  if (suffix === 'u') return value / 1000;
  if (suffix === 'n') return value / 1e6;
  throw new QuantityError(`Unsupported CPU unit "${suffix}" in "${raw}"`);
}

/** "128Mi" -> 128, "1Gi" -> 1024, "500M" -> 476.83..., "1073741824" -> 1024. */
function parseMemory(raw) {
  const parts = splitQuantity(raw);
  if (!parts) return null;
  const { value, suffix } = parts;
  if (suffix === '') return value / MIB;
  const multiplier = MEMORY_SUFFIXES[suffix];
  if (multiplier === undefined) throw new QuantityError(`Unsupported memory unit "${suffix}" in "${raw}"`);
  return (value * multiplier) / MIB;
}

/** 250 -> "250m", 2000 -> "2", 1500 -> "1500m". Always whole millicores. */
function formatCpu(millicores) {
  if (millicores === null || millicores === undefined) return null;
  const m = Math.max(1, Math.ceil(millicores));
  return m % 1000 === 0 ? String(m / 1000) : `${m}m`;
}

/** 512 -> "512Mi", 2048 -> "2Gi", 300.2 -> "301Mi". Rounds up so we never under-allocate. */
function formatMemory(mib) {
  if (mib === null || mib === undefined) return null;
  const m = Math.max(1, Math.ceil(mib));
  return m % 1024 === 0 ? `${m / 1024}Gi` : `${m}Mi`;
}

/** Round up to the nearest step, e.g. roundUp(213, 5) -> 215. */
function roundUp(value, step) {
  return Math.ceil(value / step) * step;
}

module.exports = {
  MIB,
  QuantityError,
  parseCpu,
  parseMemory,
  formatCpu,
  formatMemory,
  roundUp,
};
