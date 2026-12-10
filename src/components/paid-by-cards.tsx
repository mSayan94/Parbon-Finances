'use client';
import clsx from 'clsx';
import { CheckCircle2, Handshake, Landmark, Wallet } from 'lucide-react';

export type PaidBy = '' | 'own' | 'fund' | 'sponsor';
const ICONS = { own: Wallet, fund: Landmark, sponsor: Handshake } as const;

/** "How was this paid?" as three cards (one radio group). Nothing is chosen at first, so the person has to decide. */
export function PaidByCards({ value, onChange, options, legend = 'How was this expense paid?', error }: {
  value: PaidBy; onChange: (v: Exclude<PaidBy, ''>) => void; options: { id: Exclude<PaidBy, ''>; title: string; description: string }[]; legend?: string; error?: string;
}) {
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1 text-xs font-medium text-muted">{legend} <span className="text-bad">*</span></legend>
      <div className={clsx('grid gap-2', options.length === 3 ? 'grid-cols-3' : options.length === 2 ? 'grid-cols-2' : 'grid-cols-1')}>
        {options.map((o) => {
          const Icon = ICONS[o.id]; const on = value === o.id;
          return (
            <label key={o.id} className={clsx('group relative flex cursor-pointer flex-col justify-between rounded-2xl border-2 p-2.5 transition-all duration-150 sm:p-3.5',
              on ? 'border-primary bg-pcont/40 shadow-sm' : error ? 'border-bad/60 bg-surface' : 'border-line bg-surface hover:border-outline hover:bg-alt')}>
              <input type="radio" name="paidBy" value={o.id} checked={on} onChange={() => onChange(o.id)} className="peer sr-only" />
              <span className="pointer-events-none absolute inset-0 rounded-2xl peer-focus-visible:ring-2 peer-focus-visible:ring-primary" />
              <div className="mb-2 flex items-center justify-between sm:mb-3">
                <span className={clsx('grid h-9 w-9 shrink-0 place-items-center rounded-xl transition-colors', on ? 'bg-primary text-onprimary' : 'bg-alt text-muted group-hover:bg-line')}><Icon size={18} /></span>
                <span>{on ? <CheckCircle2 size={20} className="text-primary" /> : <span className="block h-5 w-5 rounded-full border-2 border-line group-hover:border-outline" />}</span>
              </div>
              <div className="min-w-0">
                <div className="text-[13px] font-semibold leading-snug sm:text-sm">{o.title}</div>
                <p className="mt-0.5 text-[11px] leading-snug text-muted sm:text-xs">{o.description}</p>
              </div>
            </label>
          );
        })}
      </div>
      {error && <p role="alert" className="text-xs text-bad">{error}</p>}
    </fieldset>
  );
}
