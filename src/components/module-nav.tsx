'use client';
import type { LucideIcon } from 'lucide-react';
import { ChevronDown } from 'lucide-react';
import { type CSSProperties, useId, useState, useSyncExternalStore } from 'react';

// Same breakpoint as module-nav.css: below it the extra options collapse.
const PHONE = '(max-width: 760px)';
const watchPhone = (notify: () => void) => {
  const query = window.matchMedia(PHONE);
  query.addEventListener('change', notify);
  return () => query.removeEventListener('change', notify);
};
const isPhone = () => window.matchMedia(PHONE).matches;
const serverPhone = () => false;

export type NavItem = { id: string; label: string; Icon: LucideIcon };
// Desktop: every option in one grid. Phones: two pinned options and the rest in an animated, collapsible panel.
export function ModuleNav({
  label,
  items,
  pinned,
  selected,
  onSelect,
  noun,
}: {
  label: string;
  items: NavItem[];
  pinned: string[];
  selected: string;
  onSelect: (id: string) => void;
  noun: string;
}) {
  const [open, setOpen] = useState(false);
  const phone = useSyncExternalStore(watchPhone, isPhone, serverPhone);
  const panel = useId();
  const first = pinned.map((id) => items.find((i) => i.id === id)).filter((i): i is NavItem => !!i);
  const rest = items.filter((i) => !pinned.includes(i.id));
  const button = ({ id, label: text, Icon }: NavItem, index = 0) => (
    <button
      type="button"
      key={id}
      aria-pressed={id === selected}
      style={{ '--i': index } as CSSProperties}
      onClick={() => onSelect(id)}
    >
      <Icon />
      <span>{text}</span>
    </button>
  );
  return (
    <nav className={`mn${open ? ' open' : ''}`} aria-label={label}>
      <div className="mn-pinned">{first.map((i) => button(i))}</div>
      <div className="mn-extra" id={panel} inert={phone && !open}>
        <div className="mn-clip">
          <div className="mn-options">{rest.map((i, n) => button(i, n))}</div>
        </div>
      </div>
      <button
        type="button"
        className="mn-toggle"
        aria-expanded={open}
        aria-controls={panel}
        onClick={() => setOpen(!open)}
      >
        <span>{open ? 'Show less' : `Show more ${noun} (${rest.length})`}</span>
        <ChevronDown />
      </button>
    </nav>
  );
}
