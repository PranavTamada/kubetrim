import { api } from '../api/client';
import useApi from '../hooks/useApi';
import { ErrorBanner, Spinner, StatusBadge } from './ui';
import UsageChart from './UsageChart';
import { delta, fmtCpu, fmtMem } from '../utils/format';

function Delta({ current, recommended }) {
  const d = delta(current, recommended);
  if (d === null || Math.abs(d) < 1) return null;
  return (
    <span className={`delta ${d < 0 ? 'delta--down' : 'delta--up'}`}>
      {d > 0 ? '+' : ''}
      {Math.round(d)}%
    </span>
  );
}

export default function WorkloadDetail({ clusterId, workload, flagInfo, onClose }) {
  const { data, error } = useApi(
    () => api.usage(clusterId, workload.key, 'hour'),
    workload.status === 'no-data' ? null : `${clusterId}:${workload.key}`,
  );
  const series = data?.series;

  return (
    <aside className="drawer" role="dialog" aria-label={`Details for ${workload.key}`}>
      <div className="drawer__head">
        <div>
          <div className="muted small">
            {workload.kind}
            {workload.isDaemonSet ? ' · one pod per node' : ` · ${workload.replicas} replica(s)`}
          </div>
          <h2 className="mono">{workload.key}</h2>
        </div>
        <button type="button" className="btn btn--ghost btn--sm" onClick={onClose}>
          Close
        </button>
      </div>

      {workload.flags.length > 0 && (
        <ul className="flags">
          {workload.flags.map((f) => (
            <li key={f} className={`flag flag--${flagInfo[f]?.severity || 'info'}`}>
              {flagInfo[f]?.label || f}
            </li>
          ))}
        </ul>
      )}

      <ErrorBanner error={error} />
      {workload.status === 'no-data' && (
        <p className="muted">No usage samples matched this workload, so its settings are left unchanged.</p>
      )}

      {workload.containers.map((c) => (
        <section key={c.name} className="container-block">
          <div className="container-block__head">
            <h3>
              {c.name} <StatusBadge status={c.status} />
            </h3>
            <span className="muted small">confidence: {c.confidence}</span>
          </div>

          <table className="table table--compact">
            <thead>
              <tr>
                <th />
                <th className="num">Current</th>
                <th className="num">Recommended</th>
                <th className="num">Used (p95 / p99 / max)</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>CPU request</td>
                <td className="num">{fmtCpu(c.current.requests.cpu)}</td>
                <td className="num">
                  {fmtCpu(c.recommended.requests.cpu)}{' '}
                  <Delta current={c.current.requests.cpu} recommended={c.recommended.requests.cpu} />
                </td>
                <td className="num muted">
                  {c.usage?.cpu
                    ? `${fmtCpu(c.usage.cpu.p95)} / ${fmtCpu(c.usage.cpu.p99)} / ${fmtCpu(c.usage.cpu.max)}`
                    : '—'}
                </td>
              </tr>
              <tr>
                <td>Memory request</td>
                <td className="num">{fmtMem(c.current.requests.memory)}</td>
                <td className="num">
                  {fmtMem(c.recommended.requests.memory)}{' '}
                  <Delta current={c.current.requests.memory} recommended={c.recommended.requests.memory} />
                </td>
                <td className="num muted">
                  {c.usage?.memory
                    ? `${fmtMem(c.usage.memory.p95)} / ${fmtMem(c.usage.memory.p99)} / ${fmtMem(c.usage.memory.max)}`
                    : '—'}
                </td>
              </tr>
              <tr>
                <td>Memory limit</td>
                <td className="num">{fmtMem(c.current.limits.memory)}</td>
                <td className="num">{fmtMem(c.recommended.limits.memory)}</td>
                <td />
              </tr>
              {(c.current.limits.cpu != null || c.recommended.limits.cpu != null) && (
                <tr>
                  <td>CPU limit</td>
                  <td className="num">{fmtCpu(c.current.limits.cpu)}</td>
                  <td className="num">{fmtCpu(c.recommended.limits.cpu)}</td>
                  <td />
                </tr>
              )}
            </tbody>
          </table>

          {workload.status !== 'no-data' && !series && !error && <Spinner label="Loading usage" />}
          {series?.[c.name] && (
            <div className="grid grid--2">
              <UsageChart
                title="CPU (hourly)"
                data={series[c.name]}
                avgKey="cpuAvg"
                maxKey="cpuMax"
                current={c.current.requests.cpu}
                recommended={c.recommended.requests.cpu}
                format={fmtCpu}
              />
              <UsageChart
                title="Memory (hourly)"
                data={series[c.name]}
                avgKey="memoryAvg"
                maxKey="memoryMax"
                current={c.current.limits.memory ?? c.current.requests.memory}
                currentLabel={c.current.limits.memory != null ? 'current limit' : 'current request'}
                recommended={c.recommended.limits.memory}
                recommendedLabel="recommended limit"
                format={fmtMem}
              />
            </div>
          )}
          {series?.[c.name] && (
            <p className="muted small">
              Memory chart lines show the limit (the OOM-kill threshold), or the request when no limit is set.
            </p>
          )}
        </section>
      ))}
    </aside>
  );
}
