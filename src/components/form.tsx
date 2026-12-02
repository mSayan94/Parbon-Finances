'use client';
import { createContext, forwardRef, useCallback, useContext, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import clsx from 'clsx';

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
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & { options: { value: string; label: string }[]; placeholder?: string }>(
  function Select({ options, placeholder, className, ...p }, ref) {
    return <select ref={ref} className={clsx(input, className)} {...p}>{placeholder !== undefined && <option value="">{placeholder}</option>}{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>;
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

interface Toast { id: number; text: string; tone: 'good' | 'bad' }
const ToastCtx = createContext<(text: string, tone?: 'good' | 'bad') => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((text: string, tone: 'good' | 'bad' = 'good') => {
    const id = Date.now() + Math.random(); setItems((x) => [...x, { id, text, tone }]); setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), tone === 'bad' ? 7000 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>{children}
      <div className="pointer-events-none fixed inset-x-0 top-3 z-[60] flex flex-col items-center gap-2 px-3" aria-live="polite">
        {items.map((t) => <div key={t.id} role="status" className={clsx('rise pointer-events-auto max-w-md rounded-2xl px-4 py-3 text-sm font-medium shadow-xl', t.tone === 'good' ? 'bg-good text-white' : 'bg-bad text-white')}>{t.text}</div>)}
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
