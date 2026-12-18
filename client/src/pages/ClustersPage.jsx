import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { EmptyState, ErrorBanner, Field, Spinner } from '../components/ui';
import { fmtDate } from '../utils/format';

const PROVIDERS = [
  { value: 'aws', label: 'AWS (EKS)' },
  { value: 'gcp', label: 'Google Cloud (GKE)' },
  { value: 'azure', label: 'Azure (AKS)' },
];

function CreateClusterForm({ onCreated }) {
  const [name, setName] = useState('');
  const [provider, setProvider] = useState('aws');
  const [error, setError] = useState(null);
  const [fieldError, setFieldError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e) {
    e.preventDefault();
    if (name.trim().length < 2) {
      setFieldError('At least 2 characters');
      return;
    }
    setFieldError(null);
    setBusy(true);
    setError(null);
    try {
      const { cluster } = await api.createCluster({ name: name.trim(), provider });
      onCreated(cluster);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card create-form" onSubmit={onSubmit} noValidate>
      <h3>New cluster</h3>
      <ErrorBanner error={error} onDismiss={() => setError(null)} />
      <div className="row">
        <Field label="Name" error={fieldError}>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. prod-ap-south-1" />
        </Field>
        <Field label="Provider" hint="Sets default prices and node types">
          <select value={provider} onChange={(e) => setProvider(e.target.value)}>
            {PROVIDERS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </Field>
        <button className="btn btn--primary" type="submit" disabled={busy}>
          {busy ? 'Creating…' : 'Create'}
        </button>
      </div>
    </form>
  );
}

export default function ClustersPage() {
  const [clusters, setClusters] = useState(null);
  const [error, setError] = useState(null);
  const navigate = useNavigate();

  useEffect(() => {
    api
      .listClusters()
      .then(({ clusters: list }) => setClusters(list))
      .catch(setError);
  }, []);

  return (
    <div className="stack">
      <div className="page__head">
        <div>
          <h1>Clusters</h1>
          <p className="muted">Each cluster holds its manifests, usage metrics and analysis history.</p>
        </div>
      </div>

      <CreateClusterForm onCreated={(c) => navigate(`/clusters/${c._id}`)} />
      <ErrorBanner error={error} />

      {!clusters && !error && <Spinner label="Loading clusters" />}
      {clusters && clusters.length === 0 && (
        <EmptyState title="No clusters yet">
          Create one above, then load the demo dataset to see KubeTrim in action in under a minute.
        </EmptyState>
      )}
      {clusters && clusters.length > 0 && (
        <div className="grid grid--cards">
          {clusters.map((c) => (
            <Link key={c._id} to={`/clusters/${c._id}`} className="card cluster-card">
              <div className="cluster-card__head">
                <h3>{c.name}</h3>
                <span className="chip">{c.provider.toUpperCase()}</span>
              </div>
              <dl>
                <dt>Manifests</dt>
                <dd>{c.manifests.length} files</dd>
                <dt>Samples</dt>
                <dd>{(c.metricsSummary?.samples || 0).toLocaleString()}</dd>
                <dt>Last analysis</dt>
                <dd>{c.lastAnalysisAt ? fmtDate(c.lastAnalysisAt) : 'never'}</dd>
              </dl>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
