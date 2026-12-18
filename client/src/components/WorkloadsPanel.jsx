import { useMemo, useState } from 'react';
import { StatusBadge } from './ui';
import NoAnalysis from './NoAnalysis';
import WorkloadDetail from './WorkloadDetail';
import { fmtCpu, fmtMem, fmtUsd, STATUS_META } from '../utils/format';

export default function WorkloadsPanel({ clusterId, analysis, flagInfo, goTo }) {
  const [statusFilter, setStatusFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(null);

  const rows = useMemo(() => {
    if (!analysis) return [];
    const q = query.trim().toLowerCase();
    return analysis.results.filter(
      (r) => (statusFilter === 'all' || r.status === statusFilter) && (!q || r.key.toLowerCase().includes(q)),
    );
  }, [analysis, statusFilter, query]);

  if (!analysis) return <NoAnalysis goTo={goTo} />;

  return (
    <div className="stack">
      <div className="toolbar">
        <input
          className="toolbar__search"
          placeholder="Filter by namespace/name…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="segmented">
          {['all', ...Object.keys(STATUS_META)].map((s) => (
            <button
              key={s}
              type="button"
              className={statusFilter === s ? 'is-active' : ''}
              onClick={() => setStatusFilter(s)}
            >
              {s === 'all' ? 'All' : STATUS_META[s].label}
              <span className="segmented__count">
                {s === 'all' ? analysis.results.length : analysis.statusCounts[s] || 0}
              </span>
            </button>
          ))}
        </div>
      </div>

      <section className="card card--flush">
        <table className="table table--hover">
          <thead>
            <tr>
              <th>Workload</th>
              <th>Status</th>
              <th className="num">CPU req (now → rec)</th>
              <th className="num">Memory req (now → rec)</th>
              <th className="num">Cost / month</th>
              <th className="num">Saves</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const sum = (scenario, field) =>
                r.containers.reduce(
                  (n, c) => (c[scenario].requests[field] == null ? n : (n ?? 0) + c[scenario].requests[field]),
                  null,
                );
              return (
                <tr
                  key={r.key}
                  onClick={() => setSelected(r)}
                  tabIndex={0}
                  onKeyDown={(e) => e.key === 'Enter' && setSelected(r)}
                >
                  <td>
                    <div className="mono">{r.key}</div>
                    <div className="muted small">
                      {r.kind} · {r.isDaemonSet ? 'per node' : `${r.replicas}×`} · {r.containers.length} container(s)
                    </div>
                  </td>
                  <td>
                    <StatusBadge status={r.status} />
                  </td>
                  <td className="num">
                    {fmtCpu(sum('current', 'cpu'))} → <b>{fmtCpu(sum('recommended', 'cpu'))}</b>
                  </td>
                  <td className="num">
                    {fmtMem(sum('current', 'memory'))} → <b>{fmtMem(sum('recommended', 'memory'))}</b>
                  </td>
                  <td className="num">{fmtUsd(r.monthlyCost.current, 2)}</td>
                  <td
                    className={`num ${r.monthlyCost.savings > 0 ? 'accent' : r.monthlyCost.savings < 0 ? 'danger' : ''}`}
                  >
                    {fmtUsd(r.monthlyCost.savings, 2)}
                  </td>
                </tr>
              );
            })}
            {!rows.length && (
              <tr>
                <td colSpan={6} className="muted center">
                  No workloads match this filter.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>
      <p className="muted small">
        Requests are per pod (summed across containers). Negative savings mean the workload needs more than it reserves
        today.
      </p>

      {selected && (
        <>
          <div className="scrim" onClick={() => setSelected(null)} aria-hidden />
          <WorkloadDetail
            clusterId={clusterId}
            workload={selected}
            flagInfo={flagInfo}
            onClose={() => setSelected(null)}
          />
        </>
      )}
    </div>
  );
}
