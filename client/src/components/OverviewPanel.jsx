import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Kpi, Notice, StatusBadge } from './ui';
import NoAnalysis from './NoAnalysis';
import { fmtDate, fmtUsd, STATUS_META } from '../utils/format';

const CHART = { current: '#5b6b7f', recommended: '#f5b544', grid: '#223040', text: '#8a9bb0' };

export default function OverviewPanel({ analysis, goTo }) {
  if (!analysis) return <NoAnalysis goTo={goTo} />;
  const { totals, statusCounts, results } = analysis;
  const risky = results.filter((r) => r.status === 'at-risk');
  const topSavings = results
    .filter((r) => r.monthlyCost.savings > 0)
    .sort((a, b) => b.monthlyCost.savings - a.monthlyCost.savings)
    .slice(0, 5);

  return (
    <div className="stack">
      <div className="grid grid--kpis">
        <Kpi label="Reserved today" value={fmtUsd(totals.currentMonthly)} sub="per month, from requests" />
        <Kpi label="After rightsizing" value={fmtUsd(totals.recommendedMonthly)} sub="per month" />
        <Kpi
          label="Monthly savings"
          tone="accent"
          value={fmtUsd(totals.monthlySavings)}
          sub={`${totals.savingsPercent}% of reserved spend · ${fmtUsd(totals.monthlySavings * 12)}/yr`}
        />
        <Kpi
          label="Workloads at risk"
          tone={risky.length ? 'danger' : undefined}
          value={statusCounts['at-risk']}
          sub="OOM, throttling or eviction"
        />
      </div>

      {risky.length > 0 && (
        <Notice tone="danger">
          <strong>Fix these first:</strong>{' '}
          {risky.map((r) => (
            <span key={r.key} className="mono">
              {r.key}{' '}
            </span>
          ))}
          are using more than they reserve. Rightsizing them <em>adds</em> cost, but prevents crashes.
        </Notice>
      )}

      <div className="grid grid--2-1">
        <section className="card">
          <h3>Monthly reserved cost by namespace</h3>
          <div className="chart">
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={totals.byNamespace} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid stroke={CHART.grid} vertical={false} />
                <XAxis dataKey="namespace" stroke={CHART.text} tickLine={false} />
                <YAxis stroke={CHART.text} tickFormatter={(v) => `$${v}`} tickLine={false} axisLine={false} />
                <Tooltip
                  formatter={(v) => fmtUsd(v, 2)}
                  contentStyle={{ background: '#111b26', border: '1px solid #223040', borderRadius: 8 }}
                  cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                />
                <Legend />
                <Bar dataKey="current" name="Current" fill={CHART.current} radius={[4, 4, 0, 0]} />
                <Bar dataKey="recommended" name="Recommended" fill={CHART.recommended} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="card">
          <h3>Workload health</h3>
          <ul className="statuslist">
            {Object.keys(STATUS_META).map((s) => (
              <li key={s}>
                <StatusBadge status={s} />
                <span className="statuslist__count">{statusCounts[s] || 0}</span>
                <span className="muted small">{STATUS_META[s].hint}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="card">
        <div className="card__head">
          <h3>Biggest savings</h3>
          <button type="button" className="link" onClick={() => goTo('workloads')}>
            All workloads →
          </button>
        </div>
        <table className="table">
          <thead>
            <tr>
              <th>Workload</th>
              <th>Status</th>
              <th className="num">Current</th>
              <th className="num">Recommended</th>
              <th className="num">Saves / month</th>
            </tr>
          </thead>
          <tbody>
            {topSavings.map((r) => (
              <tr key={r.key}>
                <td className="mono">{r.key}</td>
                <td>
                  <StatusBadge status={r.status} />
                </td>
                <td className="num">{fmtUsd(r.monthlyCost.current, 2)}</td>
                <td className="num">{fmtUsd(r.monthlyCost.recommended, 2)}</td>
                <td className="num accent">{fmtUsd(r.monthlyCost.savings, 2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <p className="muted small">
        Analysis from {fmtDate(analysis.createdAt)} · prices: ${analysis.prices.cpuCoreHour}/core-hour, $
        {analysis.prices.memoryGibHour}/GiB-hour (approximate on-demand list prices).
        {analysis.unmatchedSeries.length > 0 &&
          ` ${analysis.unmatchedSeries.length} metric series matched no container: ${analysis.unmatchedSeries.slice(0, 3).join(', ')}…`}
      </p>
    </div>
  );
}
