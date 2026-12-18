import { api } from '../api/client';
import useApi from '../hooks/useApi';
import { ErrorBanner, Kpi, Spinner } from './ui';
import NoAnalysis from './NoAnalysis';
import { fmtCpu, fmtMem, fmtPct, fmtUsd } from '../utils/format';

function NodeStrip({ result, nodeType }) {
  if (!result.feasible && !result.nodes.length) return <div className="muted small">{result.reason}</div>;
  return (
    <div className="nodestrip" aria-label={`${result.nodeCount} nodes`}>
      {result.nodes.map((n) => {
        const cpu = (n.cpuUsed / nodeType.allocatable.cpu) * 100;
        const mem = (n.memoryUsed / nodeType.allocatable.memory) * 100;
        return (
          <div
            key={n.index}
            className="node"
            title={`Node ${n.index + 1}: ${fmtCpu(n.cpuUsed)} CPU, ${fmtMem(n.memoryUsed)} memory, ${n.podCount} pods`}
          >
            <div className="node__bar node__bar--cpu" style={{ height: `${Math.min(100, cpu)}%` }} />
            <div className="node__bar node__bar--mem" style={{ height: `${Math.min(100, mem)}%` }} />
          </div>
        );
      })}
    </div>
  );
}

export default function SimulatorPanel({ clusterId, analysis, goTo }) {
  const { data, error } = useApi(
    () => api.simulate(clusterId, { analysisId: analysis._id }),
    analysis ? `${clusterId}:${analysis._id}` : null,
  );
  const sim = data?.simulation;

  if (!analysis) return <NoAnalysis goTo={goTo} />;
  if (error) return <ErrorBanner error={error} />;
  if (!sim) return <Spinner label="Packing pods onto nodes" />;

  const { best } = sim;
  const saving = best.current && best.recommended ? best.current.monthlyCost - best.recommended.monthlyCost : null;

  return (
    <div className="stack">
      <p className="muted">
        Every pod replica is placed onto nodes by its requests, the same way the Kubernetes scheduler reserves space,
        using 2-D first-fit-decreasing bin packing (CPU and memory together). DaemonSet pods are reserved on every node.
      </p>

      <div className="grid grid--kpis">
        <Kpi
          label="Cheapest today"
          value={best.current ? `${best.current.nodeCount} × ${best.current.nodeType}` : 'none fits'}
          sub={best.current && `${fmtUsd(best.current.monthlyCost)}/month`}
        />
        <Kpi
          label="Cheapest after rightsizing"
          tone="accent"
          value={best.recommended ? `${best.recommended.nodeCount} × ${best.recommended.nodeType}` : 'none fits'}
          sub={best.recommended && `${fmtUsd(best.recommended.monthlyCost)}/month`}
        />
        <Kpi
          label="Node bill saving"
          tone="accent"
          value={saving != null ? fmtUsd(saving) : '—'}
          sub={
            saving != null && best.current.monthlyCost
              ? `${fmtPct((saving / best.current.monthlyCost) * 100)} per month`
              : undefined
          }
        />
      </div>

      <section className="card card--flush">
        <table className="table">
          <thead>
            <tr>
              <th>Node type</th>
              <th>Today</th>
              <th>After rightsizing</th>
              <th className="num">Requested CPU / mem</th>
              <th className="num">Monthly</th>
            </tr>
          </thead>
          <tbody>
            {sim.rows.map((row) => (
              <tr key={row.nodeType.name} className={best.recommended?.nodeType === row.nodeType.name ? 'is-best' : ''}>
                <td>
                  <div className="mono">{row.nodeType.name}</div>
                  <div className="muted small">
                    {fmtCpu(row.nodeType.cpu)} · {fmtMem(row.nodeType.memory)} · ${row.nodeType.hourly}/h
                  </div>
                </td>
                <td>
                  {row.current.feasible ? (
                    <>
                      <b>{row.current.nodeCount}</b> nodes{' '}
                      <span className="muted small">(≥ {row.current.lowerBound})</span>
                    </>
                  ) : (
                    <span className="danger small">✕ {row.current.reason}</span>
                  )}
                  <NodeStrip result={row.current} nodeType={row.nodeType} />
                </td>
                <td>
                  {row.recommended.feasible ? (
                    <>
                      <b>{row.recommended.nodeCount}</b> nodes{' '}
                      <span className="muted small">(≥ {row.recommended.lowerBound})</span>
                    </>
                  ) : (
                    <span className="danger small">✕ {row.recommended.reason}</span>
                  )}
                  <NodeStrip result={row.recommended} nodeType={row.nodeType} />
                </td>
                <td className="num small">
                  {row.recommended.requestedUtilization
                    ? `${fmtPct(row.recommended.requestedUtilization.cpu)} / ${fmtPct(row.recommended.requestedUtilization.memory)}`
                    : '—'}
                </td>
                <td className="num">
                  <div className="muted small strike">
                    {row.current.feasible ? fmtUsd(row.current.monthlyCost) : ''}
                  </div>
                  <b>{row.recommended.monthlyCost != null ? fmtUsd(row.recommended.monthlyCost) : '—'}</b>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <p className="muted small">
        <span className="legend legend--cpu" /> CPU <span className="legend legend--mem" /> memory: bars show how full
        each node's allocatable capacity is. "≥ n" is the theoretical minimum (total requests ÷ node capacity); FFD is a
        heuristic, so it can occasionally need one node more.
      </p>
    </div>
  );
}
