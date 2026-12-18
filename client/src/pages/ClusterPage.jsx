import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api/client';
import { ErrorBanner, Spinner } from '../components/ui';
import DataPanel from '../components/DataPanel';
import OverviewPanel from '../components/OverviewPanel';
import WorkloadsPanel from '../components/WorkloadsPanel';
import SimulatorPanel from '../components/SimulatorPanel';
import ExportPanel from '../components/ExportPanel';
import { fmtDate } from '../utils/format';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'workloads', label: 'Workloads' },
  { id: 'simulator', label: 'Node simulator' },
  { id: 'export', label: 'Export YAML' },
  { id: 'data', label: 'Data' },
];

/** Loads the cluster plus its latest analysis (null when none exists yet). */
async function fetchClusterState(id) {
  const { cluster, flagInfo } = await api.getCluster(id);
  let analysis = null;
  try {
    ({ analysis } = await api.latestAnalysis(id));
  } catch (err) {
    if (err.status !== 404) throw err;
  }
  return { cluster, flagInfo, analysis };
}

export default function ClusterPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [loaded, setLoaded] = useState({ id: null, cluster: null, flagInfo: {}, analysis: null, error: null });
  const [reloadKey, setReloadKey] = useState(0);
  const [chosenTab, setChosenTab] = useState(null); // null = pick automatically
  const [actionError, setActionError] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchClusterState(id)
      .then((state) => !cancelled && setLoaded({ id, ...state, error: null }))
      .catch((error) => !cancelled && setLoaded((s) => ({ ...s, id, error })));
    return () => {
      cancelled = true;
    };
  }, [id, reloadKey]);

  const reload = () => setReloadKey((k) => k + 1);
  const ready = loaded.id === id && loaded.cluster;
  const { cluster, flagInfo, analysis } = loaded;
  const hasData = Boolean(ready && cluster.manifests.length > 0 && cluster.metricsSummary?.samples > 0);

  // Until the user picks a tab, send new clusters to Data and analysed ones to Overview.
  const tab = chosenTab ?? (ready && !analysis && !hasData ? 'data' : 'overview');

  async function runAnalysis(options) {
    setAnalyzing(true);
    setActionError(null);
    try {
      const { analysis: fresh } = await api.analyze(id, options);
      setLoaded((s) => ({ ...s, analysis: fresh }));
      setChosenTab('overview');
    } catch (err) {
      setActionError(err);
    } finally {
      setAnalyzing(false);
      reload(); // refresh cluster metadata (lastAnalysisAt, sample counts)
    }
  }

  async function onDelete() {
    if (!window.confirm(`Delete cluster "${cluster.name}" and all its data? This cannot be undone.`)) return;
    try {
      await api.deleteCluster(id);
      navigate('/');
    } catch (err) {
      setActionError(err);
    }
  }

  if (loaded.error && !ready) {
    return (
      <div className="stack">
        <ErrorBanner error={loaded.error} />
        <Link to="/">← Back to clusters</Link>
      </div>
    );
  }
  if (!ready) return <Spinner label="Loading cluster" />;

  return (
    <div className="stack">
      <div className="page__head">
        <div>
          <Link to="/" className="muted small">
            ← Clusters
          </Link>
          <h1>
            {cluster.name} <span className="chip">{cluster.provider.toUpperCase()}</span>
          </h1>
          <p className="muted small">
            {cluster.manifests.length} manifest files · {(cluster.metricsSummary?.samples || 0).toLocaleString()}{' '}
            samples
            {cluster.metricsSummary?.from &&
              ` · ${fmtDate(cluster.metricsSummary.from)} → ${fmtDate(cluster.metricsSummary.to)}`}
          </p>
        </div>
        <div className="page__actions">
          <button type="button" className="btn btn--ghost btn--sm" onClick={onDelete}>
            Delete
          </button>
          <button
            type="button"
            className="btn btn--primary"
            disabled={!hasData || analyzing}
            onClick={() => runAnalysis({})}
          >
            {analyzing ? 'Analysing…' : analysis ? 'Re-run analysis' : 'Run analysis'}
          </button>
        </div>
      </div>

      <ErrorBanner error={actionError || loaded.error} onDismiss={() => setActionError(null)} />

      <nav className="tabs" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={`tabs__tab ${tab === t.id ? 'is-active' : ''}`}
            onClick={() => setChosenTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {tab === 'data' && (
        <DataPanel
          cluster={cluster}
          onChanged={reload}
          onAnalyze={runAnalysis}
          analyzing={analyzing}
          hasAnalysis={Boolean(analysis)}
        />
      )}
      {tab === 'overview' && <OverviewPanel analysis={analysis} goTo={setChosenTab} />}
      {tab === 'workloads' && (
        <WorkloadsPanel clusterId={id} analysis={analysis} flagInfo={flagInfo} goTo={setChosenTab} />
      )}
      {tab === 'simulator' && <SimulatorPanel clusterId={id} analysis={analysis} goTo={setChosenTab} />}
      {tab === 'export' && <ExportPanel clusterId={id} analysis={analysis} goTo={setChosenTab} />}
    </div>
  );
}
