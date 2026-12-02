'use client';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import clsx from 'clsx';
import { usePhoneFrame } from '@/lib/frame';
import type { IconName } from '@/lib/icons';

/** A Material Symbols Outlined icon. Outline when idle, filled when active. Hidden from screen readers: the control around it carries the name. */
export function Icon({ name, filled, size = 22, className }: { name: IconName; filled?: boolean; size?: number; className?: string }) {
  return <span aria-hidden className={clsx('ms', filled && 'ms-fill', className)} style={{ fontSize: size }}>{name}</span>;
}

/** Outlined segmented buttons. The tick slides in on the selected segment. */
export function Segmented<T extends string>({ value, onChange, items, label, block, small }: { value: T; onChange: (v: T) => void; items: { id: T; label: string; icon?: IconName }[]; label: string; block?: boolean; small?: boolean }) {
  return (
    <div role="radiogroup" aria-label={label} className={clsx('inline-flex overflow-hidden rounded-full border border-outline bg-surface', block && 'flex w-full')}>
      {items.map((i, n) => { const on = value === i.id; return (
        <button key={i.id} type="button" role="radio" aria-checked={on} onClick={() => onChange(i.id)}
          className={clsx('m3-state inline-flex items-center justify-center gap-1.5 whitespace-nowrap font-medium', small ? 'px-3 py-1.5 text-xs' : 'px-3.5 py-2 text-xs', block && 'flex-1', n > 0 && 'border-l border-outline', on ? 'bg-pcont font-semibold text-onpcont' : 'text-ink')}>
          <span className={clsx('inline-flex overflow-hidden transition-all duration-200', on ? 'w-4 opacity-100' : 'w-0 opacity-0')}><Icon name="check" size={16} /></span>
          {i.icon && <Icon name={i.icon} size={16} />}<span>{i.label}</span>
        </button>); })}
    </div>
  );
}

/** A tonal filter chip with a tick that slides in. */
export function Chip({ on, onClick, children, icon }: { on: boolean; onClick: () => void; children: ReactNode; icon?: IconName }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={clsx('m3-state inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border px-3 text-xs font-medium', on ? 'border-scont bg-scont font-semibold text-onscont' : 'border-outline bg-surface text-muted')}>
      <span className={clsx('inline-flex overflow-hidden transition-all duration-200', on ? 'w-4 opacity-100' : 'w-0 opacity-0')}><Icon name="check" size={16} /></span>
      {icon && <Icon name={icon} size={16} />}{children}
    </button>
  );
}

/** M3 switch. The thumb shows a tick when on and a cross when off. */
export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)} className="m3-switch">
      <span className="thumb"><Icon name={checked ? 'check' : 'close'} size={14} /></span>
    </button>
  );
}

/** M3 linear progress with the end-stop dot. */
export function Linear({ pct, label, tone = 'primary' }: { pct: number; label: string; tone?: 'primary' | 'warn' | 'bad' }) {
  const v = Math.max(0, Math.min(100, pct));
  return (
    <div className="m3-track" role="progressbar" aria-label={label} aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100}>
      <div className={clsx('m3-fill', tone === 'primary' && 'bg-primary', tone === 'warn' && 'bg-amber', tone === 'bad' && 'bg-bad')} style={{ width: `${v}%` }} />
    </div>
  );
}

/** Outlined text field with a floating label. */
export function OField({ label, value, onChange, type = 'text', inputMode, error, required, autoFocus, id }: { label: string; value: string; onChange: (v: string) => void; type?: string; inputMode?: 'decimal' | 'numeric' | 'text' | 'tel'; error?: string; required?: boolean; autoFocus?: boolean; id?: string }) {
  const gen = useId(); const fid = id ?? gen;
  return (
    <div>
      <div className="m3-field" data-error={!!error}>
        <input id={fid} type={type} inputMode={inputMode} placeholder=" " value={value} autoFocus={autoFocus} aria-invalid={!!error} onChange={(e) => onChange(e.target.value)} />
        <label htmlFor={fid}>{label}{required ? ' *' : ''}</label>
      </div>
      {error && <p role="alert" className="mt-1 px-1 text-xs text-bad">{error}</p>}
    </div>
  );
}

/** Outlined select with a floating label (always raised, because a select always shows something). */
export function OSelect({ label, value, onChange, options, placeholder, error, required }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; placeholder?: string; error?: string; required?: boolean }) {
  const id = useId();
  return (
    <div>
      <div className="m3-field" data-error={!!error}>
        <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className="appearance-none pr-10">
          {placeholder !== undefined && <option value="">{placeholder}</option>}
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <label htmlFor={id}>{label}{required ? ' *' : ''}</label>
        <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-muted"><Icon name="expand_more" size={20} /></span>
      </div>
      {error && <p role="alert" className="mt-1 px-1 text-xs text-bad">{error}</p>}
    </div>
  );
}

/** Modal bottom sheet (centred dialog on wide screens). Slides up and fades; closes the same way. Esc and tapping outside close it. */
export function Sheet({ open, onClose, title, children, header }: { open: boolean; onClose: () => void; title: string; children: ReactNode; header?: ReactNode }) {
  const phone = usePhoneFrame(); const [mounted, setMounted] = useState(open); const [shown, setShown] = useState(false); const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open) { setMounted(true); const r = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true))); return () => cancelAnimationFrame(r); }
    setShown(false); const t = setTimeout(() => setMounted(false), 280); return () => clearTimeout(t);
  }, [open]);
  useEffect(() => {
    if (!open) return; const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); ref.current?.focus();
    return () => window.removeEventListener('keydown', k);
  }, [open, onClose]);
  if (!mounted) return null;
  return (
    <div className={clsx('sheet-overlay inset-0 z-50 flex items-end justify-center bg-espresso/50 backdrop-blur-[2px] sm:items-center', phone ? 'absolute' : 'fixed', shown ? 'opacity-100' : 'opacity-0')}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title}
        className={clsx('sheet-panel flex max-h-[92%] w-full max-w-lg flex-col overflow-hidden rounded-t-[28px] border border-line bg-sheet shadow-[var(--shadow-2)] outline-none sm:rounded-[28px]',
          phone ? 'max-h-[92%]' : 'max-h-[92dvh]', shown ? 'translate-y-0 opacity-100' : 'translate-y-12 opacity-0 sm:translate-y-4')}>
        <div className="shrink-0 border-b border-line bg-alt px-5 pt-3 pb-3">
          <div className="mx-auto mb-3 h-1 w-8 rounded-full bg-outline/40" />
          {header ?? <div className="flex items-center justify-between"><h2 className="text-base font-medium">{title}</h2>
            <button type="button" aria-label="Close" onClick={onClose} className="m3-state grid h-9 w-9 place-items-center rounded-full"><Icon name="close" /></button></div>}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5">{children}</div>
      </div>
    </div>
  );
}
