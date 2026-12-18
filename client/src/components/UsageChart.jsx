import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

const COLORS = {
  avg: '#4f8fd6',
  max: '#8fb8e8',
  current: '#e5484d',
  recommended: '#f5b544',
  grid: '#223040',
  text: '#8a9bb0',
};

export default function UsageChart({
  title,
  data,
  avgKey,
  maxKey,
  current,
  recommended,
  format,
  currentLabel = 'current request',
  recommendedLabel = 'recommended',
}) {
  const tick = (t) => new Date(t).toLocaleDateString(undefined, { weekday: 'short' });
  const domainMax = Math.max(current || 0, recommended || 0, ...data.map((d) => d[maxKey] || 0)) * 1.1;
  return (
    <div className="usage-chart">
      <div className="usage-chart__title">{title}</div>
      <ResponsiveContainer width="100%" height={190}>
        <LineChart data={data} margin={{ top: 6, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={COLORS.grid} vertical={false} />
          <XAxis dataKey="t" tickFormatter={tick} stroke={COLORS.text} tickLine={false} minTickGap={40} />
          <YAxis
            stroke={COLORS.text}
            tickFormatter={format}
            domain={[0, Math.ceil(domainMax)]}
            width={70}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip
            labelFormatter={(t) => new Date(t).toLocaleString()}
            formatter={(v, name) => [format(v), name]}
            contentStyle={{ background: '#111b26', border: '1px solid #223040', borderRadius: 8 }}
          />
          <Line type="monotone" dataKey={maxKey} name="Peak" stroke={COLORS.max} dot={false} strokeWidth={1} />
          <Line type="monotone" dataKey={avgKey} name="Average" stroke={COLORS.avg} dot={false} strokeWidth={2} />
          {current != null && (
            <ReferenceLine
              y={current}
              stroke={COLORS.current}
              strokeDasharray="5 4"
              label={{ value: currentLabel, fill: COLORS.current, fontSize: 11, position: 'insideTopRight' }}
            />
          )}
          {recommended != null && (
            <ReferenceLine
              y={recommended}
              stroke={COLORS.recommended}
              strokeDasharray="2 3"
              label={{ value: recommendedLabel, fill: COLORS.recommended, fontSize: 11, position: 'insideBottomRight' }}
            />
          )}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
