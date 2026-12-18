/** Display helpers. Internal units: CPU in millicores, memory in MiB, money in USD. */

export function fmtCpu(m) {
  if (m === null || m === undefined) return '—';
  if (m >= 1000) return `${(m / 1000).toFixed(m % 1000 === 0 ? 0 : 2)} cores`;
  return `${Math.round(m)}m`;
}

export function fmtMem(mib) {
  if (mib === null || mib === undefined) return '—';
  if (mib >= 1024) return `${(mib / 1024).toFixed(mib % 1024 === 0 ? 0 : 2)} Gi`;
  return `${Math.round(mib)} Mi`;
}

export function fmtUsd(n, digits = 0) {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  const sign = n < 0 ? '−' : '';
  return `${sign}$${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

export function fmtPct(n) {
  if (n === null || n === undefined) return '—';
  return `${Math.round(n)}%`;
}

export function fmtDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/** Percentage change from current to recommended, e.g. 1000 -> 250 = -75. */
export function delta(current, recommended) {
  if (!current || recommended === null || recommended === undefined) return null;
  return ((recommended - current) / current) * 100;
}

export const STATUS_META = {
  'at-risk': { label: 'At risk', tone: 'danger', hint: 'Likely to be killed or throttled' },
  oversized: { label: 'Oversized', tone: 'warn', hint: 'Reserving far more than it uses' },
  unset: { label: 'No requests', tone: 'muted', hint: 'Scheduler cannot account for it' },
  'right-sized': { label: 'Right-sized', tone: 'ok', hint: 'Requests match real usage' },
  'no-data': { label: 'No data', tone: 'ghost', hint: 'No usage samples for this workload' },
};
