'use client';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';
import { Icon } from './icon';

export interface Opt { value: string; label: string; hint?: string }
type Look = 'outlined' | 'field' | 'pill';

/** The app's own dropdown, used everywhere instead of the phone or browser menu. It opens in the page (or as a small popover for pills),
 *  and gets a search box once the list is long enough to need one. Keyboard: arrows, Enter, Esc. */
export function Combo({ value, onChange, options, placeholder = 'Choose', look = 'field', popover, searchAt = 7, label, ariaLabel, error, disabled, rightSlot }:
  { value: string; onChange: (v: string) => void; options: Opt[]; placeholder?: string; look?: Look; popover?: boolean; searchAt?: number; label?: string; ariaLabel?: string; error?: boolean; disabled?: boolean; rightSlot?: ReactNode }) {
  const [open, setOpen] = useState(false); const [q, setQ] = useState(''); const [hi, setHi] = useState(0);
  const root = useRef<HTMLDivElement>(null); const trig = useRef<HTMLDivElement>(null); const pop = useRef<HTMLDivElement>(null); const [pos, setPos] = useState<CSSProperties | null>(null); const input = useRef<HTMLInputElement>(null); const list = useRef<HTMLUListElement>(null); const id = useId();
  const searchable = options.length >= searchAt;
  const shown = useMemo(() => { const n = q.trim().toLowerCase(); return n ? options.filter((o) => `${o.label} ${o.hint ?? ''}`.toLowerCase().includes(n)) : options; }, [options, q]);
  const sel = options.find((o) => o.value === value);
  const close = () => { setOpen(false); setQ(''); };
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent | TouchEvent) => { const n = e.target as Node; if (root.current && !root.current.contains(n) && !pop.current?.contains(n)) close(); };
    document.addEventListener('mousedown', down); document.addEventListener('touchstart', down);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('touchstart', down); };
  }, [open]);
  useEffect(() => { if (open) { setHi(Math.max(0, shown.findIndex((o) => o.value === value))); if (searchable) setTimeout(() => input.current?.focus(), 0); } /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [open]);
  // A popover is drawn on the page itself (not inside its parent), fixed to the trigger and kept inside the screen on every side,
  // so it can never leak past an edge or widen the page. It flips above the trigger when there is no room below.
  useLayoutEffect(() => {
    if (!open || !popover) { setPos(null); return; }
    const place = () => {
      const t = trig.current; if (!t) return;
      const r = t.getBoundingClientRect(); const vw = document.documentElement.clientWidth, vh = window.innerHeight, m = 8;
      const width = Math.min(Math.max(r.width, 176), 288, vw - 2 * m);
      const left = Math.min(Math.max(r.left, m), vw - width - m);
      const below = vh - r.bottom - m, above = r.top - m, up = below < 240 && above > below;
      setPos({ position: 'fixed', left, width, ...(up ? { bottom: vh - r.top + 6, maxHeight: Math.max(120, above - 6) } : { top: r.bottom + 6, maxHeight: Math.max(120, below - 6) }) });
    };
    place();
    window.addEventListener('resize', place); window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [open, popover]);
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
    ? 'inline-flex h-8 items-center gap-1 rounded-ctl-sm bg-white/10 pr-1.5 pl-2.5 text-[11px] font-medium text-onespresso'
    : look === 'outlined'
      ? clsx('m3-trigger flex h-[52px] w-full items-center justify-between gap-2 rounded-xl border bg-transparent px-4 text-left text-[16px]', error ? 'border-bad' : 'border-outline hover:border-ink', open && '!border-primary shadow-[0_0_0_1px_var(--primary)]')
      : clsx('flex w-full items-center justify-between gap-2 rounded-2xl border bg-surface px-3.5 py-2.5 text-left text-[16px]', error ? 'border-bad' : 'border-line', open && 'border-primary');
  return (
    <div ref={root} className={clsx('relative', look === 'pill' ? 'inline-block' : 'w-full')} onKeyDown={key}>
      <div ref={trig} role="button" tabIndex={disabled ? -1 : 0} aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? id : undefined} aria-label={ariaLabel} aria-disabled={disabled}
        onClick={() => !disabled && (open ? close() : setOpen(true))} className={clsx(trigger, 'cursor-pointer select-none outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary/40', disabled && 'opacity-60')}>
        <span className={clsx('min-w-0 flex-1 truncate', (!sel || sel.value === '') && look !== 'pill' && 'text-muted')}>{sel?.label ?? placeholder}</span>
        {rightSlot}<Icon name="expand_more" size={look === 'pill' ? 14 : 20} className={clsx('shrink-0 transition-transform duration-200', open && 'rotate-180', look !== 'pill' && 'text-muted')} />
      </div>
      {label && <span aria-hidden className="pointer-events-none absolute top-0 left-3.5 -translate-y-1/2 bg-[var(--field-bg,var(--sheet))] px-1 text-[11px] font-medium tracking-wide text-muted">{label}</span>}
      {open && (popover ? !!pos : true) && (() => { const panel = (
        <div ref={pop} id={id} role="listbox" aria-label={ariaLabel ?? label ?? placeholder}
          style={popover ? pos ?? undefined : undefined}
          className={clsx('pop overflow-hidden rounded-2xl border border-line bg-surface shadow-[var(--shadow-2)]', popover ? 'z-[70] flex flex-col' : 'z-50 mt-1.5 w-full')}>
          {searchable && (
            <div className="flex items-center gap-2 border-b border-line px-3 py-2"><Icon name="search" size={18} className="text-muted" />
              <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search the list" onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
                className="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-muted" /></div>)}
          <ul ref={list} className="max-h-56 min-h-0 overflow-y-auto overscroll-contain py-1">
            {shown.length === 0 ? <li className="px-4 py-3 text-sm text-muted">No match</li> : shown.map((o, i) => (
              <li key={o.value} role="option" aria-selected={o.value === value} data-hi={i === hi} onMouseEnter={() => setHi(i)} onClick={() => pick(o)}
                className={clsx('flex cursor-pointer items-center justify-between gap-3 px-4 py-2.5 text-sm', i === hi && 'bg-alt', o.value === value && 'font-semibold text-primary')}>
                <span className="min-w-0"><span className="block truncate">{o.label}</span>{o.hint && <span className="block truncate text-xs font-normal text-muted">{o.hint}</span>}</span>
                {o.value === value && <Icon name="check" size={18} />}</li>))}
          </ul>
        </div>); return popover ? createPortal(panel, document.body) : panel; })()}
    </div>
  );
}
