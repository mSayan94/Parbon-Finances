'use client';
import { Area, AreaChart, CartesianGrid, Cell, Legend, Pie, PieChart, RadialBar, RadialBarChart, ResponsiveContainer, Tooltip, XAxis, YAxis, Bar, BarChart } from 'recharts';

/** Chart colours come from CSS variables so light and dark both work; nothing here knows a currency. */
const C = { primary: 'var(--primary)', accent: 'var(--accent)', cyan: 'var(--cyan)', good: 'var(--success)', warn: 'var(--warning)', grid: 'var(--border)', text: 'var(--muted)' };
export const SERIES = [C.primary, C.cyan, C.accent, C.good, C.warn, '#8B5CF6', '#14B8A6'];

const tip = (fmt: (n: number) => string) => ({
  contentStyle: { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 14, boxShadow: 'var(--shadow)', color: 'var(--text)' },
  formatter: (v: unknown) => fmt(Number(v)), cursor: { stroke: C.primary, strokeOpacity: 0.25 },
});

export function TrendArea({ rows, keys, fmt, compact }: { rows: Record<string, number | string>[]; keys: { key: string; label: string; color?: string }[]; fmt: (n: number) => string; compact: (n: number) => string }) {
  return (
    <div className="h-64 w-full" role="img" aria-label="Trend chart">
      <ResponsiveContainer>
        <AreaChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <defs>{keys.map((k, i) => (
            <linearGradient key={k.key} id={`g-${k.key}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={k.color ?? SERIES[i]} stopOpacity={0.55} /><stop offset="100%" stopColor={k.color ?? SERIES[i]} stopOpacity={0} />
            </linearGradient>))}</defs>
          <CartesianGrid stroke={C.grid} strokeDasharray="3 6" vertical={false} />
          <XAxis dataKey="label" tick={{ fill: C.text, fontSize: 12 }} axisLine={false} tickLine={false} />
          <YAxis tick={{ fill: C.text, fontSize: 12 }} axisLine={false} tickLine={false} width={44} tickFormatter={(v) => compact(Number(v))} />
          <Tooltip {...tip(fmt)} />
          <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
          {keys.map((k, i) => <Area key={k.key} name={k.label} dataKey={k.key} type="monotone" stroke={k.color ?? SERIES[i]} strokeWidth={2.5} fill={`url(#g-${k.key})`} animationDuration={900} />)}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function Donut({ rows, fmt }: { rows: { name: string; value: number }[]; fmt: (n: number) => string }) {
  return (
    <div className="h-64 w-full" role="img" aria-label="Breakdown chart">
      <ResponsiveContainer>
        <PieChart>
          <Pie data={rows} dataKey="value" nameKey="name" innerRadius="58%" outerRadius="86%" paddingAngle={3} cornerRadius={8} stroke="none" animationDuration={900}>
            {rows.map((_, i) => <Cell key={i} fill={SERIES[i % SERIES.length]} />)}
          </Pie>
          <Tooltip {...tip(fmt)} /><Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

/** A ring gauge, 0..100 (values above 100 draw a full ring and show the real number in the label). */
export function Gauge({ pct, label, tone = 'primary' }: { pct: number; label: string; tone?: 'primary' | 'warn' | 'good' }) {
  const v = Math.max(0, Math.min(100, pct));
  return (
    <div className="relative mx-auto h-40 w-40" role="img" aria-label={`${label} ${Math.round(pct)} percent`}>
      <ResponsiveContainer>
        <RadialBarChart innerRadius="72%" outerRadius="100%" data={[{ v }]} startAngle={90} endAngle={-270}>
          <RadialBar dataKey="v" cornerRadius={20} fill={C[tone === 'primary' ? 'primary' : tone]} background={{ fill: 'var(--surface-alt)' }} animationDuration={900} />
        </RadialBarChart>
      </ResponsiveContainer>
      <div className="absolute inset-0 grid place-items-center text-center"><div><div className="text-2xl font-bold">{Math.round(pct)}%</div><div className="text-xs text-muted">{label}</div></div></div>
    </div>
  );
}

export function Bars({ rows, keys, fmt, compact }: { rows: Record<string, number | string>[]; keys: { key: string; label: string }[]; fmt: (n: number) => string; compact: (n: number) => string }) {
  return (
    <div className="h-64 w-full" role="img" aria-label="Comparison chart">
      <ResponsiveContainer>
        <BarChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={C.grid} strokeDasharray="3 6" vertical={false} />
          <XAxis dataKey="label" tick={{ fill: C.text, fontSize: 12 }} axisLine={false} tickLine={false} />
          <YAxis tick={{ fill: C.text, fontSize: 12 }} axisLine={false} tickLine={false} width={44} tickFormatter={(v) => compact(Number(v))} />
          <Tooltip {...tip(fmt)} /><Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
          {keys.map((k, i) => <Bar key={k.key} name={k.label} dataKey={k.key} fill={SERIES[i]} radius={[8, 8, 0, 0]} animationDuration={900} />)}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
