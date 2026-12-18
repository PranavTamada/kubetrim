import { useState } from 'react';
import { api } from '../api/client';
import { ErrorBanner, Notice } from './ui';

const SAMPLE_CSV = `timestamp,namespace,workload,container,pod,cpu_millicores,memory_mib
2026-12-01T10:00:00Z,shop,cart-api,api,cart-api-6f9c-x2k4q,182.5,431.2`;

function useAction() {
  const [state, setState] = useState({ busy: false, error: null, result: null });
  const run = async (fn) => {
    setState({ busy: true, error: null, result: null });
    try {
      const result = await fn();
      setState({ busy: false, error: null, result });
      return result;
    } catch (error) {
      setState({ busy: false, error, result: null });
      return null;
    }
  };
  return [state, run, () => setState((s) => ({ ...s, error: null }))];
}

function Warnings({ list }) {
  if (!list || !list.length) return null;
  return (
    <Notice tone="warn">
      <strong>{list.length} warning(s):</strong>
      <ul>
        {list.slice(0, 5).map((w) => (
          <li key={w}>{w}</li>
        ))}
      </ul>
    </Notice>
  );
}

export default function DataPanel({ cluster, onChanged, onAnalyze, analyzing, hasAnalysis }) {
  const [manifests, runManifests, clearManifests] = useAction();
  const [metrics, runMetrics, clearMetrics] = useAction();
  const [demo, runDemo, clearDemo] = useAction();
  const [manifestFiles, setManifestFiles] = useState([]);
  const [metricsFile, setMetricsFile] = useState(null);

  const hasManifests = cluster.manifests.length > 0;
  const hasMetrics = cluster.metricsSummary?.samples > 0;

  async function uploadManifests(e) {
    e.preventDefault();
    if (!manifestFiles.length) return;
    if (await runManifests(() => api.uploadManifests(cluster._id, manifestFiles))) {
      setManifestFiles([]);
      e.target.reset();
      onChanged();
    }
  }

  async function uploadMetrics(e) {
    e.preventDefault();
    if (!metricsFile) return;
    if (await runMetrics(() => api.uploadMetrics(cluster._id, metricsFile))) {
      setMetricsFile(null);
      e.target.reset();
      onChanged();
    }
  }

  async function loadDemo() {
    if ((hasManifests || hasMetrics) && !window.confirm('This replaces the current manifests and metrics. Continue?'))
      return;
    if (await runDemo(() => api.loadDemo(cluster._id))) {
      onAnalyze({}); // the analysis refreshes the cluster when it finishes
    }
  }

  return (
    <div className="stack">
      <section className="card demo-card">
        <div>
          <h3>Try it with demo data</h3>
          <p className="muted">
            Loads 10 workloads across 4 namespaces plus 7 days of realistic usage (16k samples), then runs an analysis.
          </p>
        </div>
        <button type="button" className="btn btn--accent" onClick={loadDemo} disabled={demo.busy || analyzing}>
          {demo.busy ? 'Loading demo…' : analyzing ? 'Analysing…' : 'Load demo cluster'}
        </button>
        <ErrorBanner error={demo.error} onDismiss={clearDemo} />
      </section>

      <div className="grid grid--2">
        <form className="card" onSubmit={uploadManifests}>
          <h3>
            1 · Manifests <span className={`dot ${hasManifests ? 'dot--ok' : ''}`} />
          </h3>
          <p className="muted small">
            Kubernetes YAML: Deployments, StatefulSets, DaemonSets, Jobs, CronJobs, Pods. Multi-document files are fine;
            other kinds are ignored.
          </p>
          {hasManifests && (
            <ul className="filelist">
              {cluster.manifests.map((m) => (
                <li key={m.filename}>
                  <span className="mono">{m.filename}</span>{' '}
                  <span className="muted">{(m.bytes / 1024).toFixed(1)} KB</span>
                </li>
              ))}
            </ul>
          )}
          <input type="file" accept=".yaml,.yml" multiple onChange={(e) => setManifestFiles([...e.target.files])} />
          <button className="btn" type="submit" disabled={!manifestFiles.length || manifests.busy}>
            {manifests.busy ? 'Uploading…' : hasManifests ? 'Replace manifests' : 'Upload manifests'}
          </button>
          <ErrorBanner error={manifests.error} onDismiss={clearManifests} />
          {manifests.result && (
            <Notice tone="ok">
              Found {manifests.result.workloads} workloads ({manifests.result.containers} containers).
            </Notice>
          )}
          <Warnings list={manifests.result?.warnings} />
        </form>

        <form className="card" onSubmit={uploadMetrics}>
          <h3>
            2 · Usage metrics <span className={`dot ${hasMetrics ? 'dot--ok' : ''}`} />
          </h3>
          <p className="muted small">
            CSV or JSON, one row per container per timestamp. Use <span className="mono">cpu_cores</span> /{' '}
            <span className="mono">memory_bytes</span> straight from Prometheus, or millicores / MiB. A Prometheus
            export script is included in <span className="mono">server/scripts</span>.
          </p>
          <pre className="code code--sm">{SAMPLE_CSV}</pre>
          {hasMetrics && (
            <p className="small">
              Stored: <b>{cluster.metricsSummary.samples.toLocaleString()}</b> samples across{' '}
              <b>{cluster.metricsSummary.series}</b> containers.
            </p>
          )}
          <input type="file" accept=".csv,.json" onChange={(e) => setMetricsFile(e.target.files[0] || null)} />
          <button className="btn" type="submit" disabled={!metricsFile || metrics.busy}>
            {metrics.busy ? 'Uploading…' : hasMetrics ? 'Replace metrics' : 'Upload metrics'}
          </button>
          <ErrorBanner error={metrics.error} onDismiss={clearMetrics} />
          {metrics.result && (
            <Notice tone="ok">
              Stored {metrics.result.samples.toLocaleString()} samples ({metrics.result.rejected} rows skipped).
            </Notice>
          )}
          <Warnings list={metrics.result?.warnings} />
        </form>
      </div>

      {hasManifests && hasMetrics && (
        <section className="card demo-card">
          <div>
            <h3>3 · Analyse</h3>
            <p className="muted">Both inputs are in place{hasAnalysis ? '; re-run after changing data.' : '.'}</p>
          </div>
          <button type="button" className="btn btn--primary" disabled={analyzing} onClick={() => onAnalyze({})}>
            {analyzing ? 'Analysing…' : 'Run analysis'}
          </button>
        </section>
      )}
    </div>
  );
}
