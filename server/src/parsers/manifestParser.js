const YAML = require('yaml');
const ApiError = require('../utils/ApiError');
const { parseCpu, parseMemory, QuantityError } = require('../utils/units');

/**
 * Where the pod template lives for each supported workload kind.
 * Paths are relative to the resource object.
 */
const POD_SPEC_PATHS = {
  Deployment: ['spec', 'template', 'spec'],
  StatefulSet: ['spec', 'template', 'spec'],
  DaemonSet: ['spec', 'template', 'spec'],
  ReplicaSet: ['spec', 'template', 'spec'],
  Job: ['spec', 'template', 'spec'],
  CronJob: ['spec', 'jobTemplate', 'spec', 'template', 'spec'],
  Pod: ['spec'],
};

const SUPPORTED_KINDS = Object.keys(POD_SPEC_PATHS);

function getIn(obj, path) {
  return path.reduce((acc, key) => (acc == null ? undefined : acc[key]), obj);
}

function workloadKey(namespace, name) {
  return `${namespace}/${name}`;
}

function parseResources(resources = {}, location, warnings) {
  const read = (parser, value, field) => {
    try {
      return parser(value);
    } catch (err) {
      if (err instanceof QuantityError) {
        warnings.push(`${location}: ${field} ${err.message}; treated as unset`);
        return null;
      }
      throw err;
    }
  };
  const requests = resources.requests || {};
  const limits = resources.limits || {};
  return {
    requests: {
      cpu: read(parseCpu, requests.cpu, 'requests.cpu'),
      memory: read(parseMemory, requests.memory, 'requests.memory'),
    },
    limits: {
      cpu: read(parseCpu, limits.cpu, 'limits.cpu'),
      memory: read(parseMemory, limits.memory, 'limits.memory'),
    },
  };
}

/**
 * Turn one Kubernetes resource object into a workload description,
 * or return null (with a warning) if it is not something we can size.
 */
function toWorkload(resource, { filename, docIndex, basePath }, warnings) {
  if (!resource || typeof resource !== 'object') return null;
  const { kind } = resource;
  const name = resource.metadata && resource.metadata.name;
  const location = `${filename} (document ${docIndex + 1}${kind ? `, ${kind}` : ''}${name ? ` "${name}"` : ''})`;

  if (!kind) {
    warnings.push(`${location}: missing "kind"; skipped`);
    return null;
  }
  if (!SUPPORTED_KINDS.includes(kind)) return null; // Services, ConfigMaps etc. are silently ignored
  if (!name) {
    warnings.push(`${location}: missing metadata.name; skipped`);
    return null;
  }

  const podSpecPath = POD_SPEC_PATHS[kind];
  const podSpec = getIn(resource, podSpecPath);
  const containers = podSpec && Array.isArray(podSpec.containers) ? podSpec.containers : [];
  if (!containers.length) {
    warnings.push(`${location}: no containers found; skipped`);
    return null;
  }

  const namespace = (resource.metadata.namespace || 'default').trim();
  let replicas = 1;
  if (['Deployment', 'StatefulSet', 'ReplicaSet'].includes(kind)) {
    const declared = resource.spec && resource.spec.replicas;
    replicas = Number.isInteger(declared) && declared >= 0 ? declared : 1;
  }

  return {
    key: workloadKey(namespace, name),
    namespace,
    name,
    kind,
    replicas,
    isDaemonSet: kind === 'DaemonSet',
    source: {
      filename,
      docIndex,
      containersPath: [...basePath, ...podSpecPath, 'containers'],
    },
    containers: containers.map((container, index) => ({
      name: container.name || `container-${index}`,
      index,
      ...parseResources(container.resources, `${location} container "${container.name}"`, warnings),
    })),
  };
}

/**
 * Parse one or more manifest files (multi-document YAML).
 * @param {{filename: string, content: string}[]} files
 * @returns {{workloads: object[], warnings: string[]}}
 */
function parseManifests(files) {
  const warnings = [];
  const workloads = [];
  const seen = new Map();

  for (const { filename, content } of files) {
    const docs = YAML.parseAllDocuments(content, { prettyErrors: true });
    // parseAllDocuments returns an EmptyStream (not an array) for empty input.
    const docList = Array.isArray(docs) ? docs : [];

    docList.forEach((doc, docIndex) => {
      if (doc.errors && doc.errors.length) {
        const first = doc.errors[0];
        const line = first.linePos && first.linePos[0] ? ` at line ${first.linePos[0].line}` : '';
        throw ApiError.badRequest(`Invalid YAML in ${filename}${line}: ${first.message.split('\n')[0]}`);
      }
      const obj = doc.toJS();
      if (obj === null || obj === undefined) return; // empty document between '---' separators

      const candidates =
        obj.kind === 'List' && Array.isArray(obj.items)
          ? obj.items.map((item, i) => ({ resource: item, basePath: ['items', i] }))
          : [{ resource: obj, basePath: [] }];

      for (const { resource, basePath } of candidates) {
        const workload = toWorkload(resource, { filename, docIndex, basePath }, warnings);
        if (!workload) continue;
        if (seen.has(workload.key)) {
          warnings.push(
            `Duplicate workload "${workload.key}" in ${filename}; keeping the definition from ${seen.get(workload.key)}`,
          );
          continue;
        }
        seen.set(workload.key, filename);
        workloads.push(workload);
      }
    });
  }

  if (!workloads.length) {
    throw ApiError.unprocessable(`No sizable workloads found. Supported kinds: ${SUPPORTED_KINDS.join(', ')}.`, {
      warnings,
    });
  }

  return { workloads, warnings };
}

module.exports = { parseManifests, workloadKey, SUPPORTED_KINDS };
