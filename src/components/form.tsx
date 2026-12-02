'use client';
import { createContext, forwardRef, useCallback, useContext, useEffect, useId, useImperativeHandle, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import clsx from 'clsx';
import { usePhoneFrame } from '@/lib/frame';
import { Combo } from './m3/combo';

export const input = 'w-full rounded-2xl border border-line bg-surface px-3.5 py-2.5 text-[16px] outline-none focus:border-primary disabled:opacity-60';

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <label className="block text-sm font-medium">
      <span className="mb-1 block">{label}</span>{children}
      {hint && !error && <span className="mt-1 block text-xs font-normal text-muted">{hint}</span>}
      {error && <span role="alert" className="mt-1 block text-xs font-normal text-bad">{error}</span>}
    </label>
  );
}
export const TextInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function TextInput({ className, ...p }, ref) { return <input ref={ref} className={clsx(input, className)} {...p} />; });
export const TextArea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function TextArea({ className, ...p }, ref) { return <textarea ref={ref} rows={3} className={clsx(input, className)} {...p} />; });
/** A dropdown in the app's own style (with search for long lists). A hidden native select underneath keeps forms, validation and
 *  assistive technology working exactly as before; picking in the list sets it and fires its change event. */
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & { options: { value: string; label: string; hint?: string }[]; placeholder?: string }>(
  function Select({ options, placeholder, className, disabled, value, defaultValue, ...p }, ref) {
    const inner = useRef<HTMLSelectElement>(null); const [shown, setShown] = useState(String(value ?? defaultValue ?? ''));
    useImperativeHandle(ref, () => inner.current as HTMLSelectElement);
    useEffect(() => {
      if (value !== undefined) { setShown(String(value)); return; }
      const el = inner.current; if (!el) return; const read = () => setShown((x) => (x === el.value ? x : el.value)); read();
      const t = setInterval(read, 250); return () => clearInterval(t);   // forms such as react-hook-form set the value without an event
    });
    const pick = (v: string) => {
      const el = inner.current; if (!el) return;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set?.call(el, v); el.dispatchEvent(new Event('change', { bubbles: true })); setShown(v);
    };
    const opts = placeholder !== undefined ? [{ value: '', label: placeholder }, ...options] : options;
    return (
      <div className={clsx('relative', className)}>
        <select ref={inner} tabIndex={-1} className="sr-only" value={value} defaultValue={defaultValue} disabled={disabled} {...p}>
          {placeholder !== undefined && <option value="">{placeholder}</option>}{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <Combo value={shown} onChange={pick} options={opts} placeholder={placeholder ?? 'Choose'} disabled={disabled} error={p['aria-invalid'] === true || p['aria-invalid'] === 'true'} />
      </div>
    );
  });
/** Amounts are entered as plain decimals ("1500.50"); never parsed from locale text. */
export const MoneyInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function MoneyInput(p, ref) { return <TextInput ref={ref} inputMode="decimal" autoComplete="off" placeholder="0.00" {...p} />; });
export const DateInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function DateInput(p, ref) { return <TextInput ref={ref} type="date" {...p} />; });

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'primary' | 'quiet' | 'danger' };
export function Button({ tone = 'primary', className, ...p }: BtnProps) {
  return <button {...p} className={clsx('rounded-2xl px-4 py-2.5 text-sm font-semibold transition active:scale-[.98]',
    tone === 'primary' && 'bg-primary text-onprimary shadow-[var(--glow)]', tone === 'quiet' && 'bg-alt text-ink', tone === 'danger' && 'bg-badbg text-bad', className)} />;
}

/** Bottom sheet on phones, centred dialog on desktop. */
export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const id = useId(); const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); ref.current?.focus(); return () => window.removeEventListener('keydown', k); }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 sm:items-center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={id}
        className={clsx('rise max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl bg-surface p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl outline-none sm:rounded-3xl', wide ? 'sm:max-w-2xl' : 'sm:max-w-md')}>
        <div className="mb-4 flex items-center justify-between"><h2 id={id} className="text-lg font-bold">{title}</h2><button aria-label="Close" onClick={onClose}><X size={20} /></button></div>
        {children}
      </div>
    </div>
  );
}

/** Ask for a reason (mandatory for voids, rejections and reversals: the database requires it too). */
export function ReasonDialog({ title, confirm, tone = 'danger', onClose, onSubmit }: { title: string; confirm: string; tone?: 'danger' | 'primary'; onClose: () => void; onSubmit: (reason: string) => Promise<unknown> }) {
  const [reason, setReason] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const go = async () => {
    if (!reason.trim()) { setErr('A reason is required'); return; }
    setBusy(true); setErr('');
    try { await onSubmit(reason.trim()); onClose(); } catch (e) { setErr(e instanceof Error ? e.message : 'Failed'); setBusy(false); }
  };
  return (
    <Modal title={title} onClose={onClose}>
      <Field label="Reason" error={err}><TextArea autoFocus value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={onClose}>Cancel</Button><Button tone={tone} disabled={busy} onClick={go}>{confirm}</Button></div>
    </Modal>
  );
}

interface Toast { id: number; text: string; tone: 'good' | 'bad'; undo?: () => Promise<unknown> | void; shown: boolean }
type ToastFn = (text: string, tone?: 'good' | 'bad', opts?: { undo?: () => Promise<unknown> | void }) => void;
const ToastCtx = createContext<ToastFn>(() => {});
export const useToast = () => useContext(ToastCtx);
/** M3 inverse snackbar: slides up from the bottom, an optional Undo action, leaves on its own. Sits above the bottom bar. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]); const phone = usePhoneFrame();
  const drop = useCallback((id: number) => {
    setItems((x) => x.map((t) => (t.id === id ? { ...t, shown: false } : t))); setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), 240);
  }, []);
  const push = useCallback<ToastFn>((text, tone = 'good', opts) => {
    const id = Date.now() + Math.random(); setItems((x) => [...x.slice(-2), { id, text, tone, undo: opts?.undo, shown: false }]);
    requestAnimationFrame(() => requestAnimationFrame(() => setItems((x) => x.map((t) => (t.id === id ? { ...t, shown: true } : t)))));
    setTimeout(() => drop(id), tone === 'bad' || opts?.undo ? 7000 : 4200);
  }, [drop]);
  return (
    <ToastCtx.Provider value={push}>{children}
      <div className={clsx('pointer-events-none inset-x-0 bottom-24 z-[70] flex flex-col items-center gap-2 px-4 lg:bottom-6', phone ? 'absolute !bottom-24' : 'fixed')} aria-live="polite">
        {items.map((t) => (
          <div key={t.id} role="status" className={clsx('pointer-events-auto flex w-full max-w-md items-center justify-between gap-3 rounded-lg bg-espresso px-4 py-3 text-xs text-onespresso shadow-[var(--shadow-2)] transition-all duration-200 ease-out', t.shown ? 'translate-y-0 opacity-100' : 'translate-y-4 opacity-0')}>
            <span className="flex items-center gap-2 leading-snug"><span aria-hidden className={clsx('h-2 w-2 shrink-0 rounded-full', t.tone === 'bad' ? 'bg-[#E59A9B]' : 'bg-[#7FCBAA]')} />{t.text}</span>
            {t.undo && <button type="button" onClick={() => { void t.undo?.(); drop(t.id); }} className="shrink-0 rounded px-2 py-1 font-semibold tracking-wider text-amber uppercase hover:bg-white/10">Undo</button>}
          </div>))}
      </div>
    </ToastCtx.Provider>
  );
}

/** Run a database action; on success show a message and refresh everything on screen. The database's own error is shown on failure. */
export function useAction<A, R = unknown>(fn: (a: A) => Promise<R>, success: string) {
  const qc = useQueryClient(); const toast = useToast();
  return useMutation({
    mutationFn: fn,
    // Do not wait for the refresh: the action is done the moment the database says so. Screens update as their data arrives.
    onSuccess: () => { toast(success); void qc.invalidateQueries(); },
    onError: (e) => toast(e instanceof Error ? e.message : 'Something went wrong', 'bad'),
  });
}
