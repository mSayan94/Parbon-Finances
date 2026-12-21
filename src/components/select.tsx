'use client';
import { Check, Search } from 'lucide-react';
import {
  type ComponentPropsWithoutRef,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import './select.css';

// A drop-in replacement for <select>. The real <select> stays in the page (so forms, validation, labels and
// onChange work unchanged and it keeps its look); only its browser-drawn list is replaced by an in-app list.
// A search box appears when there are more than SEARCH_AFTER choices.
const SEARCH_AFTER = 6;
type Choice = { value: string; label: string; disabled: boolean };
type Place = { top: number; left: number; min: number; max: number; list: number; up: boolean };
const PHONE = 760; // same breakpoint as the rest of the app
const LONG = 38; // characters: long donor / vendor / category names may widen the list

export function Dropdown(props: ComponentPropsWithoutRef<'select'>) {
  const { children, onMouseDown, onKeyDown, onTouchEnd, onClick, ...rest } = props;
  const native = useRef<HTMLSelectElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const [open, setOpen] = useState(false);
  const [choices, setChoices] = useState<Choice[]>([]);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [keyboard, setKeyboard] = useState(false);
  const [ready, setReady] = useState(false);
  const [place, setPlace] = useState<Place>();

  const shown = choices.filter((c) => c.label.toLowerCase().includes(query.trim().toLowerCase()));
  const searchable = choices.filter((c) => c.value !== '').length > SEARCH_AFTER;

  const show = () => {
    const el = native.current;
    if (!el || el.disabled) return;
    const items = Array.from(el.options).map((o) => ({
      value: o.value,
      label: o.textContent?.trim() ?? '',
      disabled: o.disabled,
    }));
    setChoices(items);
    setQuery('');
    setActive(
      Math.max(
        0,
        items.findIndex((c) => c.value === el.value),
      ),
    );
    setOpen(true);
  };
  const close = useCallback((refocus = true) => {
    setOpen(false);
    setPlace(undefined);
    setReady(false);
    if (refocus) native.current?.focus({ preventScroll: true });
  }, []);
  const pick = (c: Choice | undefined) => {
    const el = native.current;
    if (!c || c.disabled || !el) return;
    if (el.value !== c.value) {
      el.value = c.value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    close();
  };

  // Position under the field, or above it when there is more room there. Never behind the mobile dock,
  // never outside the viewport. Measured, so transformed parents do not matter.
  const reposition = useCallback(() => {
    const el = native.current;
    const box = pop.current;
    if (!el || !box) return;
    const r = el.getBoundingClientRect();
    const dock = document.querySelector('.bottom');
    const dockTop =
      dock && getComputedStyle(dock).display !== 'none'
        ? dock.getBoundingClientRect().top
        : Number.POSITIVE_INFINITY;
    const floor = Math.min(window.innerHeight, dockTop) - 10;
    const below = floor - r.bottom - 6;
    const above = r.top - 16;
    const search = box.querySelector<HTMLElement>('.sel-search')?.offsetHeight ?? 0;
    const content = (list.current?.scrollHeight ?? 0) + 8 + search;
    // Down when the whole list fits below; otherwise whichever side has more room.
    const up = below < content && above > below;
    const room = Math.max(96, Math.min(up ? above : below, 280 + search));
    const height = Math.min(content, room);
    const phone = window.innerWidth <= PHONE;
    const longest = Math.max(0, ...choices.map((c) => c.label.length));
    const widest = phone ? window.innerWidth - 16 : longest > LONG ? 420 : 320;
    const min = phone ? Math.min(r.width, widest) : Math.min(Math.max(r.width, 180), widest);
    const left = Math.max(8, Math.min(r.left, window.innerWidth - Math.max(min, 0) - 8));
    const next: Place = {
      top: up ? r.top - height - 6 : r.bottom + 6,
      left,
      min,
      max: Math.min(widest, window.innerWidth - 16),
      list: Math.max(72, room - search),
      up,
    };
    setPlace((old) => (old && JSON.stringify(old) === JSON.stringify(next) ? old : next));
  }, [choices]);
  useLayoutEffect(() => {
    if (!open || !pop.current) return;
    const box = pop.current;
    if (!place) return reposition();
    // The box is not animated yet, so this measures its real spot; correct for a transformed ancestor.
    const actual = box.getBoundingClientRect();
    const dx = place.left - actual.left;
    const dy = place.top - actual.top;
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
      box.style.left = `${place.left + dx}px`;
      box.style.top = `${place.top + dy}px`;
    }
    setReady(true);
  }, [open, place, reposition]);
  useEffect(() => {
    if (!open) return;
    (searchable ? field.current : list.current)?.focus({ preventScroll: true });
    const away = (e: Event) => {
      const t = e.target as Node;
      if (!pop.current?.contains(t) && !native.current?.contains(t)) close(false);
    };
    // Scrolling the list itself must never move or resize it: only outside scrolling repositions.
    const move = (e?: Event) => {
      if (e?.target instanceof Node && pop.current?.contains(e.target)) return;
      reposition();
    };
    // Escape closes only this list: stop it before the parent drawer or modal can see it.
    const onEscape = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      close();
    };
    const dialog = native.current?.closest('dialog');
    const cancel = (e: Event) => e.preventDefault();
    document.addEventListener('keydown', onEscape, true);
    dialog?.addEventListener('cancel', cancel);
    document.addEventListener('pointerdown', away, true);
    window.addEventListener('resize', move);
    window.addEventListener('scroll', move, true);
    return () => {
      document.removeEventListener('keydown', onEscape, true);
      dialog?.removeEventListener('cancel', cancel);
      document.removeEventListener('pointerdown', away, true);
      window.removeEventListener('resize', move);
      window.removeEventListener('scroll', move, true);
    };
  }, [open, searchable, close, reposition]);
  useEffect(() => {
    // Keyboard moves keep the highlighted option in view by scrolling the list only (never the page);
    // hovering must not scroll, or it fights the wheel and the list jitters.
    const box = list.current;
    const item = box?.children[active] as HTMLElement | undefined;
    if (!(open && keyboard && box && item)) return;
    if (item.offsetTop < box.scrollTop) box.scrollTop = item.offsetTop - 4;
    else if (item.offsetTop + item.offsetHeight > box.scrollTop + box.clientHeight)
      box.scrollTop = item.offsetTop + item.offsetHeight - box.clientHeight + 4;
  }, [open, active, keyboard]);

  const keys = (e: KeyboardEvent) => {
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) setKeyboard(true);
    const step = (by: number) => {
      e.preventDefault();
      if (!shown.length) return;
      let next = active;
      for (let i = 0; i < shown.length; i++) {
        next = (next + by + shown.length) % shown.length;
        if (!shown[next]?.disabled) break;
      }
      setActive(next);
    };
    if (e.key === 'ArrowDown') step(1);
    else if (e.key === 'ArrowUp') step(-1);
    else if (e.key === 'Home') {
      e.preventDefault();
      setActive(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActive(Math.max(0, shown.length - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      pick(shown[active]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === 'Tab') close(false);
  };

  return (
    <>
      <select
        {...rest}
        ref={native}
        aria-haspopup="listbox"
        aria-expanded={open}
        onMouseDown={(e) => {
          onMouseDown?.(e);
          if (e.defaultPrevented || native.current?.disabled) return;
          e.preventDefault();
          native.current?.focus({ preventScroll: true });
          if (open) close();
          else show();
        }}
        onTouchEnd={(e) => {
          onTouchEnd?.(e);
          if (e.defaultPrevented || native.current?.disabled) return;
          e.preventDefault();
          if (open) close();
          else show();
        }}
        onClick={(e) => {
          onClick?.(e);
          e.preventDefault();
        }}
        onKeyDown={(e) => {
          onKeyDown?.(e);
          if (e.defaultPrevented || native.current?.disabled) return;
          if ([' ', 'Enter', 'ArrowDown', 'ArrowUp', 'F4'].includes(e.key)) {
            e.preventDefault();
            if (!open) show();
          } else if (e.key === 'Escape' && open) close();
        }}
      >
        {children}
      </select>
      {open && (
        // biome-ignore lint/a11y/noStaticElementInteractions: keyboard handling for the list inside; the options are real buttons
        <div
          ref={pop}
          role="presentation"
          className="sel-pop"
          data-dir={place?.up ? 'up' : 'down'}
          data-ready={ready}
          data-keyboard={keyboard}
          style={
            place
              ? { top: place.top, left: place.left, minWidth: place.min, maxWidth: place.max }
              : { visibility: 'hidden' }
          }
          onKeyDown={keys}
        >
          {searchable && (
            <div className="sel-search">
              <Search aria-hidden />
              <input
                ref={field}
                type="text"
                value={query}
                placeholder="Search"
                aria-label="Search options"
                aria-controls={id}
                aria-activedescendant={shown[active] ? `${id}-${active}` : undefined}
                autoComplete="off"
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                }}
              />
            </div>
          )}
          <div
            ref={list}
            id={id}
            role="listbox"
            tabIndex={-1}
            className="sel-list"
            aria-activedescendant={shown[active] ? `${id}-${active}` : undefined}
            style={{ maxHeight: place?.list }}
          >
            {shown.length === 0 && <p className="sel-empty">No matches</p>}
            {shown.map((c, i) => {
              const selected = c.value === native.current?.value;
              return (
                <button
                  type="button"
                  role="option"
                  id={`${id}-${i}`}
                  tabIndex={-1}
                  key={c.value}
                  aria-selected={selected}
                  disabled={c.disabled}
                  data-active={i === active}
                  data-empty={c.value === ''}
                  onMouseEnter={() => {
                    setKeyboard(false);
                    setActive(i);
                  }}
                  onClick={() => pick(c)}
                >
                  <span>{c.label}</span>
                  {selected && <Check aria-hidden />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
