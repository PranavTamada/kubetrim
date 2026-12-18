const { parse: parseCsv } = require('csv-parse/sync');
const ApiError = require('../utils/ApiError');
const { MIB } = require('../utils/units');

/**
 * Accepted metric columns. Each sample is one container in one pod at one point in time.
 *
 *   timestamp            ISO-8601 string, or unix time in seconds / milliseconds
 *   namespace            defaults to "default"
 *   workload             Deployment / StatefulSet / ... name
 *   container            container name
 *   pod                  optional, informational
 *   cpu_millicores  OR  cpu_cores        (Prometheus reports cores)
 *   memory_mib      OR  memory_bytes     (Prometheus reports bytes)
 */

const MAX_ROW_ERRORS_REPORTED = 10;
const MAX_INVALID_RATIO = 0.5;

function parseTimestamp(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'number' || /^\d+(\.\d+)?$/.test(String(value))) {
    const n = Number(value);
    // Heuristic: anything below 1e11 is seconds (1e11 s is the year 5138).
    const date = new Date(n < 1e11 ? n * 1000 : n);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function toNumber(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : NaN;
}

function normaliseRow(row, rowNumber) {
  const timestamp = parseTimestamp(row.timestamp);
  if (!timestamp) return { error: `row ${rowNumber}: invalid or missing timestamp` };

  const workload = row.workload && String(row.workload).trim();
  const container = row.container && String(row.container).trim();
  if (!workload) return { error: `row ${rowNumber}: missing workload` };
  if (!container) return { error: `row ${rowNumber}: missing container` };

  let cpu = toNumber(row.cpu_millicores);
  if (cpu === null) {
    const cores = toNumber(row.cpu_cores);
    cpu = cores === null ? null : cores * 1000;
  }
  let memory = toNumber(row.memory_mib);
  if (memory === null) {
    const bytes = toNumber(row.memory_bytes);
    memory = bytes === null ? null : bytes / MIB;
  }

  if (cpu === null && memory === null) {
    return { error: `row ${rowNumber}: needs cpu_millicores/cpu_cores or memory_mib/memory_bytes` };
  }
  if (Number.isNaN(cpu) || Number.isNaN(memory) || cpu < 0 || memory < 0) {
    return { error: `row ${rowNumber}: cpu and memory must be non-negative numbers` };
  }

  return {
    sample: {
      timestamp,
      namespace: (row.namespace && String(row.namespace).trim()) || 'default',
      workload,
      container,
      pod: row.pod ? String(row.pod).trim() : undefined,
      cpu,
      memory,
    },
  };
}

function readRows(buffer, filename) {
  const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
  const isJson = /\.json$/i.test(filename) || /^\s*[[{]/.test(text);

  if (isJson) {
    let data;
    try {
      data = JSON.parse(text);
    } catch (err) {
      throw ApiError.badRequest(`Invalid JSON in ${filename}: ${err.message}`);
    }
    const rows = Array.isArray(data) ? data : data.samples;
    if (!Array.isArray(rows)) {
      throw ApiError.badRequest('JSON metrics must be an array of samples or { "samples": [...] }');
    }
    return rows;
  }

  try {
    return parseCsv(text, {
      columns: (header) => header.map((h) => h.trim().toLowerCase()),
      skip_empty_lines: true,
      trim: true,
    });
  } catch (err) {
    throw ApiError.badRequest(`Invalid CSV in ${filename}: ${err.message}`);
  }
}

/**
 * @param {Buffer} buffer file contents
 * @param {string} filename used to choose CSV vs JSON and for error messages
 * @returns {{samples: object[], warnings: string[], rejected: number}}
 */
function parseMetrics(buffer, filename = 'metrics') {
  const rows = readRows(buffer, filename);
  if (!rows.length) throw ApiError.badRequest(`${filename} contains no samples`);

  const samples = [];
  const errors = [];
  rows.forEach((row, i) => {
    const result = normaliseRow(row || {}, i + 2); // +2: 1-based and header line
    if (result.error) errors.push(result.error);
    else samples.push(result.sample);
  });

  if (errors.length / rows.length > MAX_INVALID_RATIO) {
    throw ApiError.unprocessable(
      `${errors.length} of ${rows.length} rows are invalid; check the column names and units`,
      { errors: errors.slice(0, MAX_ROW_ERRORS_REPORTED) },
    );
  }

  const warnings = errors.slice(0, MAX_ROW_ERRORS_REPORTED);
  if (errors.length > MAX_ROW_ERRORS_REPORTED) {
    warnings.push(`...and ${errors.length - MAX_ROW_ERRORS_REPORTED} more invalid rows skipped`);
  }
  return { samples, warnings, rejected: errors.length };
}

module.exports = { parseMetrics, parseTimestamp };
