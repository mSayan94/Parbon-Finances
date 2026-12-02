'use client';
import { useRef, useState } from 'react';
import { Camera, Paperclip, X } from 'lucide-react';
import { useLookup, useProofRules } from '@/lib/queries';
import { Field, Select } from './form';

export interface ProofChoice { file: File | null; kindId: string }
export const emptyProof: ProofChoice = { file: null, kindId: '' };

/** Choose a photo or PDF as proof. It is uploaded when the form is submitted, and the receipt is only recorded if the upload worked. */
export function ProofPicker({ value, onChange, required, label = 'Proof' }: { value: ProofChoice; onChange: (v: ProofChoice) => void; required?: boolean; label?: string }) {
  const kinds = useLookup('proofKinds'); const rules = useProofRules(); const ref = useRef<HTMLInputElement>(null); const [err, setErr] = useState('');
  const active = kinds.rows.filter((k) => k.is_active);
  const kindId = value.kindId || active[0]?.id || '';
  const pick = (f: File | undefined) => {
    if (!f) return; setErr('');
    if (rules.maxBytes && f.size > rules.maxBytes) { setErr(`Too large: limit is ${Math.round(rules.maxBytes / 1024)} KB`); return; }
    if (rules.mimes && !rules.mimes.includes(f.type)) { setErr('Use a photo (JPEG, PNG, WebP) or a PDF'); return; }
    onChange({ file: f, kindId });
  };
  return (
    <div className="space-y-2">
      <Field label={`${label}${required ? ' (required)' : ''}`} error={err}>
        <input ref={ref} type="file" hidden accept={rules.mimes?.join(',') ?? 'image/*,application/pdf'} capture={undefined} onChange={(e) => pick(e.target.files?.[0])} />
        {value.file ? (
          <div className="flex items-center justify-between gap-2 rounded-2xl border border-line bg-alt px-3.5 py-2.5 text-sm"><span className="truncate"><Paperclip className="mr-1 inline" size={14} />{value.file.name}</span>
            <button type="button" aria-label="Remove file" onClick={() => onChange({ ...value, file: null })}><X size={16} /></button></div>
        ) : (
          <button type="button" onClick={() => ref.current?.click()} className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-primary/50 px-3.5 py-4 text-sm font-semibold text-primary"><Camera size={18} />Take a photo or choose a file</button>
        )}
      </Field>
      {active.length > 1 && <Field label="Proof type"><Select value={kindId} onChange={(e) => onChange({ ...value, kindId: e.target.value })} options={active.map((k) => ({ value: k.id, label: k.name }))} /></Field>}
    </div>
  );
}
export const proofKindId = (v: ProofChoice, first?: string) => v.kindId || first || '';
