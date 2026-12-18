/**
 * Exports container CPU and memory usage from a Prometheus server into the CSV format KubeTrim
 * accepts, so you can analyse a real cluster.
 *
 *   node scripts/exportPrometheus.js --url http://localhost:9090 --days 7 --step 5m > metrics.csv
 *
 * It uses the standard cAdvisor metrics exposed by every kubelet:
 *   container_cpu_usage_seconds_total   (rate -> cores)
 *   container_memory_working_set_bytes  (the value the OOM killer looks at)
 *
 * The `workload` column is derived from the pod name by stripping the ReplicaSet/pod hash
 * suffixes (e.g. "cart-api-7d9f8b6c5-x2k4q" -> "cart-api"). For StatefulSets ("redis-0") the
 * ordinal is stripped. This heuristic is documented as a known limitation in the README.
 */

const args = Object.fromEntries(
  process.argv.slice(2).reduce((pairs, arg, i, all) => {
    if (arg.startsWith('--')) pairs.push([arg.slice(2), all[i + 1]]);
    return pairs;
  }, []),
);

const BASE_URL = (args.url || 'http://localhost:9090').replace(/\/$/, '');
const DAYS = Number(args.days || 7);
const STEP = args.step || '5m';

const QUERIES = {
  cpu: 'sum by (namespace, pod, container) (rate(container_cpu_usage_seconds_total{container!="",container!="POD"}[5m]))',
  memory: 'sum by (namespace, pod, container) (container_memory_working_set_bytes{container!="",container!="POD"})',
};

// Only ONE pattern may apply: stripping twice would turn "my-cache-0" into "my".
const POD_SUFFIXES = [
  /-[a-z0-9]{8,10}-[a-z0-9]{5}$/, // Deployment: name-<replicaset hash>-<pod hash>
  /-\d+$/, // StatefulSet: name-<ordinal>
  /-[a-z0-9]{5}$/, // DaemonSet / Job: name-<hash>
];

function workloadFromPod(pod) {
  for (const suffix of POD_SUFFIXES) {
    if (suffix.test(pod)) return pod.replace(suffix, '');
  }
  return pod;
}

async function rangeQuery(query) {
  const end = Math.floor(Date.now() / 1000);
  const start = end - DAYS * 86400;
  const params = new URLSearchParams({ query, start, end, step: STEP });
  const res = await fetch(`${BASE_URL}/api/v1/query_range?${params}`);
  if (!res.ok) throw new Error(`Prometheus returned ${res.status}: ${await res.text()}`);
  const body = await res.json();
  if (body.status !== 'success') throw new Error(`Prometheus error: ${body.error}`);
  return body.data.result;
}

async function main() {
  const [cpu, memory] = await Promise.all([rangeQuery(QUERIES.cpu), rangeQuery(QUERIES.memory)]);
  const rows = new Map();

  const add = (series, field) => {
    for (const s of series) {
      const { namespace, pod, container } = s.metric;
      for (const [ts, value] of s.values) {
        const key = `${ts}|${namespace}|${pod}|${container}`;
        const row = rows.get(key) || { ts, namespace, pod, container };
        row[field] = Number(value);
        rows.set(key, row);
      }
    }
  };
  add(cpu, 'cpu_cores');
  add(memory, 'memory_bytes');

  console.log('timestamp,namespace,workload,container,pod,cpu_cores,memory_bytes');
  for (const r of rows.values()) {
    console.log(
      [r.ts, r.namespace, workloadFromPod(r.pod), r.container, r.pod, r.cpu_cores ?? '', r.memory_bytes ?? ''].join(
        ',',
      ),
    );
  }
  console.error(`Exported ${rows.size} samples`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}

module.exports = { workloadFromPod };
