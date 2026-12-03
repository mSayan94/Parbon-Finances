import type { ReactNode } from 'react';
import clsx from 'clsx';

export const Card = ({ children, className, delay = 0 }: { children: ReactNode; className?: string; delay?: number }) => (
  <section className={clsx('glass rise p-4', className)} style={{ animationDelay: `${delay}ms` }}>{children}</section>
);
export const CardTitle = ({ children, right }: { children: ReactNode; right?: ReactNode }) => (
  <div className="mb-2 flex items-center justify-between gap-2"><h2 className="text-[11px] font-semibold tracking-wider text-muted uppercase">{children}</h2>{right}</div>
);
export const Skeleton = ({ className }: { className?: string }) => <div className={clsx('sk', className)} aria-hidden />;
export const PageTitle = ({ title, sub, right }: { title: string; sub?: string; right?: ReactNode }) => (
  <div className="mb-3 flex items-end justify-between gap-3">
    <div><h1 className="text-xl font-bold tracking-tight sm:text-2xl">{title}</h1>{sub && <p className="text-xs text-muted sm:text-sm">{sub}</p>}</div>{right}
  </div>
);
export function Pill({ tone = 'neutral', children }: { tone?: 'good' | 'bad' | 'warn' | 'neutral'; children: ReactNode }) {
  return <span className={clsx('rounded-ctl-sm px-2.5 py-0.5 text-xs font-semibold',
    tone === 'good' && 'bg-goodbg text-good', tone === 'bad' && 'bg-badbg text-bad', tone === 'warn' && 'bg-warnbg text-warn', tone === 'neutral' && 'bg-alt text-muted')}>{children}</span>;
}
export const ErrorBox = ({ error }: { error: unknown }) => (
  <div role="alert" className="rounded-2xl bg-badbg p-4 text-sm text-bad">{error instanceof Error ? error.message : 'Something went wrong'}</div>
);

export function Empty({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return <div className="rounded-3xl border border-dashed border-line p-8 text-center"><div className="font-semibold">{title}</div>{hint && <p className="mt-1 text-sm text-muted">{hint}</p>}{action && <div className="mt-4">{action}</div>}</div>;
}
export function StatusPill({ status, label }: { status: string; label: string }) {
  const tone = ['paid', 'verified', 'approved', 'posted', 'complete', 'completed', 'received', 'reconciled', 'active', 'ok'].includes(status) ? 'good'
    : ['rejected', 'void', 'voided', 'cancelled', 'reversed', 'overpaid'].includes(status) ? 'bad' : ['submitted', 'draft', 'pending', 'part_paid', 'partial', 'open', 'planned'].includes(status) ? 'warn' : 'neutral';
  return <Pill tone={tone}>{label}</Pill>;
}
export const SearchBox = ({ value, onChange, placeholder = 'Search' }: { value: string; onChange: (v: string) => void; placeholder?: string }) => (
  <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} className="w-full rounded-2xl border border-line bg-surface px-4 py-2.5 text-[16px] outline-none focus:border-primary" />
);
export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { id: T; label: string }[] }) {
  return (
    <div role="tablist" className="no-scrollbar mb-4 flex gap-1 overflow-x-auto rounded-2xl bg-alt p-1">
      {items.map((i) => <button key={i.id} role="tab" aria-selected={value === i.id} onClick={() => onChange(i.id)}
        className={clsx('shrink-0 rounded-xl px-3.5 py-1.5 text-sm font-semibold transition', value === i.id ? 'border border-line bg-surface text-ink shadow-sm' : 'border border-transparent text-muted')}>{i.label}</button>)}
    </div>
  );
}
export function Stat({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'bad' | 'warn' }) {
  return <div className="rounded-xl bg-alt px-2.5 py-2"><div className="text-[11px] text-muted">{label}</div><div className={clsx('font-bold tabular-nums', tone === 'good' && 'text-good', tone === 'bad' && 'text-bad', tone === 'warn' && 'text-warn')}>{value}</div></div>;
}
export const Back = ({ href, label = 'Back' }: { href: string; label?: string }) => <a href={href} className="mb-2 inline-block text-sm text-muted hover:text-ink">← {label}</a>;
