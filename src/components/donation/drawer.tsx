'use client';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, X } from 'lucide-react';

// Right-hand detail panel on desktop, bottom sheet on mobile. Native dialog keeps focus trapped.
export function Drawer({
  title,
  subtitle,
  onClose,
  back,
  footer,
  children,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  back?: () => void;
  footer?: ReactNode;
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
      aria-labelledby="drawer-title"
      className={`drawer${closing ? ' closing' : ''}`}
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget && /out$/.test(e.animationName)) onClose();
      }}
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) dismiss();
      }}
    >
      <header className="drawer-head">
        <div>
          {back && (
            <button type="button" className="back" onClick={back}>
              <ArrowLeft /> Back
            </button>
          )}
          <h2 id="drawer-title">{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <button type="button" className="icon" aria-label="Close" onClick={dismiss}>
          <X />
        </button>
      </header>
      <div className="drawer-body">{children}</div>
      {footer && <footer className="drawer-foot">{footer}</footer>}
    </dialog>
  );
}
