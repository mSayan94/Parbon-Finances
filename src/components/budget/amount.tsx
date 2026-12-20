import { Check, Pencil, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { parseAllocation } from '@/lib/data/budget';
import { money } from '@/lib/finance';

// The one inline allocation control. Display with a pencil, edit in place with save and cancel.
// Cancelling is purely local: nothing is sent and nothing is audited. Only the check mark or Enter saves.
export function InlineAmount({
  name,
  value,
  editable,
  save,
}: {
  name: string;
  value: number | null;
  editable: boolean;
  save: (paise: number | null) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const flight = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const pencil = useRef<HTMLButtonElement>(null);
  const restore = useRef(false);

  useEffect(() => {
    if (editing) {
      input.current?.focus();
      input.current?.select();
    } else if (restore.current) {
      restore.current = false;
      pencil.current?.focus({ preventScroll: true });
    }
  }, [editing]);

  function begin() {
    setDraft(value === null ? '' : String(value / 100));
    setError('');
    setEditing(true);
  }
  function stop() {
    restore.current = true;
    setEditing(false);
    setError('');
  }
  async function commit() {
    if (flight.current) return;
    const next = parseAllocation(draft);
    if (next === undefined) {
      setError('Enter an amount of 0 or more with up to two decimal places, or leave it blank.');
      input.current?.focus();
      return;
    }
    if (next === value) return stop();
    flight.current = true;
    setBusy(true);
    try {
      await save(next);
      stop();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The amount could not be saved. Try again.');
      input.current?.focus();
    } finally {
      flight.current = false;
      setBusy(false);
    }
  }

  if (!editing)
    return (
      <span className="bd-inline">
        <strong className={value === null ? 'bd-dash' : ''}>{value === null ? '—' : money(value)}</strong>
        {editable && (
          <button
            ref={pencil}
            type="button"
            className="bd-icon"
            aria-label={`Edit planned amount for ${name}`}
            onClick={begin}
          >
            <Pencil />
          </button>
        )}
      </span>
    );
  return (
    <span className="bd-inline editing">
      <input
        ref={input}
        type="text"
        inputMode="decimal"
        enterKeyHint="done"
        autoComplete="off"
        placeholder="No allocation"
        aria-label={`Planned amount for ${name}`}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `err-${name}` : undefined}
        value={draft}
        disabled={busy}
        onChange={(e) => {
          setDraft(e.target.value);
          setError('');
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            void commit();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            if (!busy) stop();
          }
        }}
      />
      <span className="bd-edit-controls">
        <button
          type="button"
          className="bd-icon save"
          aria-label={`Save planned amount for ${name}`}
          disabled={busy}
          onClick={() => void commit()}
        >
          <Check />
        </button>
        <button
          type="button"
          className="bd-icon"
          aria-label={`Cancel editing ${name}`}
          disabled={busy}
          onClick={stop}
        >
          <X />
        </button>
      </span>
      {error && (
        <span id={`err-${name}`} className="bd-field-error" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}
