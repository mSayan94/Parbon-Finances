'use client';
import { useLayoutEffect, useEffect, useRef, useState, type ReactNode } from 'react';
import { X, ArrowLeft, Check, RefreshCw } from 'lucide-react';
import { money } from '@/lib/finance';
import { Brand } from './brand';

function focusStep(step: HTMLDivElement | null) {
  if (!step) return;
  const dialog = step.closest('dialog');
  if (dialog) dialog.scrollTop = 0;
  step.querySelector('button')?.focus({ preventScroll: true });
}

export function Modal({
  title,
  confirmation,
  onClose,
  back,
  children,
}: {
  title: string;
  confirmation?: string;
  onClose: () => void;
  back?: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [closing, setClosing] = useState(false);
  useLayoutEffect(() => {
    const d = ref.current;
    const opener = document.activeElement;
    d?.showModal();
    return () => {
      d?.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  function dismiss() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) onClose();
    else setClosing(true);
  }
  return (
    <dialog
      ref={ref}
      aria-labelledby="sheet-title"
      className={closing ? 'closing' : undefined}
      onAnimationEnd={(e) => {
        if (e.animationName === 'nr-sheet-out') onClose();
      }}
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) dismiss();
      }}
    >
      <div className="sheet">
        {confirmation ? (
          <div className="confirm" role="status" ref={focusStep}>
            <div className="confirm-icon">
              <Check />
            </div>
            <h2 id="sheet-title">{confirmation}</h2>
            <button type="button" className="primary" onClick={dismiss}>
              Done
            </button>
          </div>
        ) : (
          <div className="sheet-body" key={title} ref={focusStep}>
            {back && (
              <button type="button" className="back" onClick={back}>
                <ArrowLeft /> Back
              </button>
            )}
            <header>
              <h2 id="sheet-title">{title}</h2>
              <button type="button" className="icon" aria-label="Close" onClick={dismiss}>
                <X />
              </button>
            </header>
            {children}
          </div>
        )}
      </div>
    </dialog>
  );
}
export function Notice({
  error,
  retry,
  children,
}: {
  error?: Error | null;
  retry?: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="center">
      <Brand />
      {error && <p role="alert">{error.message}</p>}
      {children ?? (!error && <p role="status">Loading your dashboard…</p>)}
      {retry && (
        <button type="button" className="link" onClick={retry}>
          <RefreshCw size={16} /> Try again
        </button>
      )}
    </div>
  );
}
export function Amount({
  value,
  hidden = false,
  animate = false,
}: {
  value: number;
  hidden?: boolean;
  animate?: boolean;
}) {
  const [n, set] = useState(() =>
    !animate || typeof window === 'undefined' || matchMedia('(prefers-reduced-motion: reduce)').matches
      ? value
      : Math.round(value * 0.8),
  );
  useEffect(() => {
    if (!animate || hidden || !value || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      set(value);
      return;
    }
    const start = performance.now();
    let frame = 0;
    const tick = (time: number) => {
      const t = Math.min(1, Math.max(0, (time - start) / 650));
      const step = value % 100 === 0 ? 100 : 1;
      set(Math.round((value * (0.8 + 0.2 * (1 - (1 - t) ** 3))) / step) * step);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [animate, value, hidden]);
  if (hidden)
    return (
      <strong>
        <span aria-hidden="true">••••••</span>
        <span className="sr">Balance hidden</span>
      </strong>
    );
  return (
    <strong>
      <span aria-hidden="true">{money(n)}</span>
      <span className="sr">{money(value)}</span>
    </strong>
  );
}
export function Success({ text }: { text: string }) {
  return (
    <div role="status" className="toast">
      <Check />
      {text}
    </div>
  );
}
