const YAML = require('yaml');
const { formatCpu, formatMemory } = require('../utils/units');

/**
 * Writes recommended resources back into the original manifest text.
 *
 * Design goals:
 *  1. Keep comments and formatting. We edit the YAML document model (not a plain JS object),
 *     so comments attached to nodes survive.
 *  2. Keep the diff minimal. Documents we did not change are copied byte-for-byte from the
 *     original text instead of being re-serialised.
 */

const FIELDS = [
  { path: ['requests', 'cpu'], format: formatCpu, pick: (r) => r.requests.cpu },
  { path: ['requests', 'memory'], format: formatMemory, pick: (r) => r.requests.memory },
  { path: ['limits', 'cpu'], format: formatCpu, pick: (r) => r.limits.cpu },
  { path: ['limits', 'memory'], format: formatMemory, pick: (r) => r.limits.memory },
];

/** Split the source into one text segment per document, matching parseAllDocuments' order. */
function documentSegments(source, docs) {
  const starts = docs.map((doc, i) => (i === 0 ? 0 : doc.range[0]));
  return starts.map((start, i) => [start, i + 1 < starts.length ? starts[i + 1] : source.length]);
}

/**
 * @param {string} source original file content
 * @param {object[]} patches [{ docIndex, containersPath, containers: [{index, name, current, recommended}], key }]
 * @returns {{ content: string, changes: object[] }}
 */
function patchFile(source, patches) {
  const parsed = YAML.parseAllDocuments(source);
  const docs = Array.isArray(parsed) ? parsed : [];
  const changes = [];
  const modified = new Set();

  for (const patch of patches) {
    const doc = docs[patch.docIndex];
    if (!doc) continue;

    for (const container of patch.containers) {
      for (const field of FIELDS) {
        const nextValue = field.pick(container.recommended);
        if (nextValue == null) continue;

        const fieldPath = [...patch.containersPath, container.index, 'resources', ...field.path];
        const formatted = field.format(nextValue);
        const existing = doc.getIn(fieldPath);
        const existingText = existing == null ? null : String(existing);
        if (existingText === formatted) continue;

        doc.setIn(fieldPath, formatted);
        modified.add(patch.docIndex);
        changes.push({
          workload: patch.key,
          container: container.name,
          field: field.path.join('.'),
          from: existingText,
          to: formatted,
        });
      }
    }
  }

  if (!modified.size) return { content: source, changes };

  const content = documentSegments(source, docs)
    .map(([start, end], i) => (modified.has(i) ? docs[i].toString() : source.slice(start, end)))
    .join('');

  return { content, changes };
}

/**
 * Patch every manifest file of a cluster using an analysis.
 * @param {{filename, content}[]} files
 * @param {object[]} workloads Workload documents (they carry `source` location info)
 * @param {object[]} results analysis results (recommendations), keyed by workload key
 * @param {{ statuses?: string[] }} options which workload statuses to patch
 */
function patchManifests(files, workloads, results, options = {}) {
  const statuses = options.statuses || ['at-risk', 'oversized', 'unset', 'right-sized'];
  const resultByKey = new Map(results.map((r) => [r.key, r]));
  const patchesByFile = new Map();

  for (const workload of workloads) {
    const result = resultByKey.get(workload.key);
    if (!result || !statuses.includes(result.status)) continue;
    const list = patchesByFile.get(workload.source.filename) || [];
    list.push({
      key: workload.key,
      docIndex: workload.source.docIndex,
      containersPath: workload.source.containersPath,
      containers: result.containers.filter((c) => c.status !== 'no-data'),
    });
    patchesByFile.set(workload.source.filename, list);
  }

  return files.map((file) => {
    const { content, changes } = patchFile(file.content, patchesByFile.get(file.filename) || []);
    return { filename: file.filename, original: file.content, patched: content, changes };
  });
}

module.exports = { patchFile, patchManifests };
