'use client';
import { Area, AreaChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis, Bar, BarChart } from 'recharts';

import { SERIES } from '@/lib/chart-colors';

/** Chart colours come from CSS variables so light and dark both work; nothing here knows a currency. */
const C = { primary: 'var(--primary)', accent: 'var(--accent)', amber: 'var(--amber)', good: 'var(--success)', warn: 'var(--warning)', grid: 'var(--border)', text: 'var(--muted)' };


const tip = (fmt: (n: number) => string) => ({
  contentStyle: { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 14, boxShadow: 'var(--shadow)', color: 'var(--text)' },
  formatter: (v: unknown) => fmt(Number(v)), cursor: { stroke: C.primary, strokeOpacity: 0.25 },
});

export function TrendArea({ rows, keys, fmt, compact, height = 200 }: { rows: Record<string, number | string>[]; keys: { key: string; label: string; color?: string }[]; fmt: (n: number) => string; compact: (n: number) => string; height?: number }) {
  return (
    <div className="w-full" style={{ height }} role="img" aria-label="Trend chart">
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

export function Donut({ rows, fmt, height = 220, legend = true }: { rows: { name: string; value: number }[]; fmt: (n: number) => string; height?: number; legend?: boolean }) {
  return (
    <div className="w-full" style={{ height }} role="img" aria-label="Breakdown chart">
      <ResponsiveContainer>
        <PieChart>
          <Pie data={rows} dataKey="value" nameKey="name" innerRadius="58%" outerRadius="86%" paddingAngle={3} cornerRadius={8} stroke="none" animationDuration={900}>
            {rows.map((_, i) => <Cell key={i} fill={SERIES[i % SERIES.length]} />)}
          </Pie>
          <Tooltip {...tip(fmt)} />{legend && <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />}
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

export function Bars({ rows, keys, fmt, compact, height = 220 }: { rows: Record<string, number | string>[]; keys: { key: string; label: string }[]; fmt: (n: number) => string; compact: (n: number) => string; height?: number }) {
  return (
    <div className="w-full" style={{ height }} role="img" aria-label="Comparison chart">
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
