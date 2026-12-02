'use client';
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import clsx from 'clsx';
import { Icon } from './icon';

export interface Opt { value: string; label: string; hint?: string }
type Look = 'outlined' | 'field' | 'pill';

/** The app's own dropdown, used everywhere instead of the phone or browser menu. It opens in the page (or as a small popover for pills),
 *  and gets a search box once the list is long enough to need one. Keyboard: arrows, Enter, Esc. */
export function Combo({ value, onChange, options, placeholder = 'Choose', look = 'field', popover, searchAt = 7, label, ariaLabel, error, disabled, rightSlot }:
  { value: string; onChange: (v: string) => void; options: Opt[]; placeholder?: string; look?: Look; popover?: boolean; searchAt?: number; label?: string; ariaLabel?: string; error?: boolean; disabled?: boolean; rightSlot?: ReactNode }) {
  const [open, setOpen] = useState(false); const [q, setQ] = useState(''); const [hi, setHi] = useState(0);
  const root = useRef<HTMLDivElement>(null); const input = useRef<HTMLInputElement>(null); const list = useRef<HTMLUListElement>(null); const id = useId();
  const searchable = options.length >= searchAt;
  const shown = useMemo(() => { const n = q.trim().toLowerCase(); return n ? options.filter((o) => `${o.label} ${o.hint ?? ''}`.toLowerCase().includes(n)) : options; }, [options, q]);
  const sel = options.find((o) => o.value === value);
  const close = () => { setOpen(false); setQ(''); };
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent | TouchEvent) => { if (root.current && !root.current.contains(e.target as Node)) close(); };
    document.addEventListener('mousedown', down); document.addEventListener('touchstart', down);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('touchstart', down); };
  }, [open]);
  useEffect(() => { if (open) { setHi(Math.max(0, shown.findIndex((o) => o.value === value))); if (searchable) setTimeout(() => input.current?.focus(), 0); } /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [open]);
  useEffect(() => { setHi(0); }, [q]);
  useEffect(() => { list.current?.querySelector('[data-hi="true"]')?.scrollIntoView({ block: 'nearest' }); }, [hi, open]);
  const pick = (o: Opt) => { onChange(o.value); close(); };
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { if (open) { e.preventDefault(); e.stopPropagation(); close(); } return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); if (!open) setOpen(true); else setHi((h) => Math.min(shown.length - 1, h + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (open) setHi((h) => Math.max(0, h - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (!open) setOpen(true); else if (shown[hi]) pick(shown[hi]!); }
    else if (e.key === ' ' && !open && e.target === e.currentTarget) { e.preventDefault(); setOpen(true); }
  };
  const trigger = look === 'pill'
    ? 'inline-flex items-center gap-1 rounded-full bg-white/10 py-0.5 pr-1.5 pl-2.5 text-[10px] font-medium text-onespresso'
    : look === 'outlined'
      ? clsx('m3-trigger flex h-[52px] w-full items-center justify-between gap-2 rounded-xl border bg-transparent px-4 text-left text-[16px]', error ? 'border-bad' : 'border-outline hover:border-ink', open && '!border-primary shadow-[0_0_0_1px_var(--primary)]')
      : clsx('flex w-full items-center justify-between gap-2 rounded-2xl border bg-surface px-3.5 py-2.5 text-left text-[16px]', error ? 'border-bad' : 'border-line', open && 'border-primary');
  return (
    <div ref={root} className={clsx('relative', look === 'pill' ? 'inline-block' : 'w-full')} onKeyDown={key}>
      <div role="button" tabIndex={disabled ? -1 : 0} aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? id : undefined} aria-label={ariaLabel} aria-disabled={disabled}
        onClick={() => !disabled && (open ? close() : setOpen(true))} className={clsx(trigger, 'cursor-pointer select-none outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary/40', disabled && 'opacity-60')}>
        <span className={clsx('min-w-0 flex-1 truncate', (!sel || sel.value === '') && look !== 'pill' && 'text-muted')}>{sel?.label ?? placeholder}</span>
        {rightSlot}<Icon name="expand_more" size={look === 'pill' ? 14 : 20} className={clsx('shrink-0 transition-transform duration-200', open && 'rotate-180', look !== 'pill' && 'text-muted')} />
      </div>
      {label && <span aria-hidden className="pointer-events-none absolute top-0 left-3.5 -translate-y-1/2 bg-[var(--field-bg,var(--sheet))] px-1 text-[11px] font-medium tracking-wide text-muted">{label}</span>}
      {open && (
        <div id={id} role="listbox" aria-label={ariaLabel ?? label ?? placeholder}
          className={clsx('pop z-50 overflow-hidden rounded-2xl border border-line bg-surface shadow-[var(--shadow-2)]', popover ? 'absolute left-0 mt-1.5 min-w-[11rem] max-w-[18rem]' : 'mt-1.5 w-full')}>
          {searchable && (
            <div className="flex items-center gap-2 border-b border-line px-3 py-2"><Icon name="search" size={18} className="text-muted" />
              <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search the list" onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
                className="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-muted" /></div>)}
          <ul ref={list} className="max-h-56 overflow-y-auto overscroll-contain py-1">
            {shown.length === 0 ? <li className="px-4 py-3 text-sm text-muted">No match</li> : shown.map((o, i) => (
              <li key={o.value} role="option" aria-selected={o.value === value} data-hi={i === hi} onMouseEnter={() => setHi(i)} onClick={() => pick(o)}
                className={clsx('flex cursor-pointer items-center justify-between gap-3 px-4 py-2.5 text-sm', i === hi && 'bg-alt', o.value === value && 'font-semibold text-primary')}>
                <span className="min-w-0"><span className="block truncate">{o.label}</span>{o.hint && <span className="block truncate text-xs font-normal text-muted">{o.hint}</span>}</span>
                {o.value === value && <Icon name="check" size={18} />}</li>))}
          </ul>
        </div>)}
    </div>
  );
}
