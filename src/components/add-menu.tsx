'use client';
import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Plus } from 'lucide-react';

export interface AddItem { label: string; hint?: string; onSelect: () => void }

/** One "New" button that opens a short list of the things you can create here. */
export function AddMenu({ items, label = 'New' }: { items: AddItem[]; label?: string }) {
  const [open, setOpen] = useState(false); const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  if (items.length === 0) return null;
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="inline-flex items-center gap-1.5 rounded-2xl bg-primary px-4 py-2.5 text-sm font-semibold text-onprimary shadow-[var(--glow)] transition active:scale-[.98]"><Plus size={16} />{label}<ChevronDown size={14} /></button>
      {open && <div role="menu" className="absolute right-0 z-30 mt-2 w-64 max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-line bg-surface p-1 shadow-xl">
        {items.map((i) => <button key={i.label} type="button" role="menuitem" onClick={() => { setOpen(false); i.onSelect(); }} className="block w-full rounded-xl px-3.5 py-2.5 text-left hover:bg-alt">
          <span className="block text-sm font-semibold">{i.label}</span>{i.hint && <span className="block text-xs text-muted">{i.hint}</span>}</button>)}</div>}
    </div>
  );
}
