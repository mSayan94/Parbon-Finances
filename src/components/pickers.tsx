'use client';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { data } from '@/lib/data';
import { useLookup } from '@/lib/queries';
import { useSession } from '@/lib/session';
import { Button, Field, Modal, Select, TextInput, useToast } from './form';

/** Donor dropdown with "add a new donor" for people who can write donors. */
export function DonorPicker({ value, onChange, error }: { value: string; onChange: (id: string) => void; error?: string }) {
  const s = useSession(); const donors = useLookup('donors'); const [open, setOpen] = useState(false);
  return (
    <>
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1"><Field label="Donor" error={error}>
          <Select value={value} onChange={(e) => onChange(e.target.value)} placeholder="Choose a donor"
            options={donors.rows.filter((d) => d.is_active).map((d) => ({ value: d.id, label: d.full_name + (d.block || d.flat ? ` (${[d.block, d.flat].filter(Boolean).join('-')})` : '') }))} />
        </Field></div>
        {s.can('donor.write') && <button type="button" aria-label="Add a new donor" onClick={() => setOpen(true)} className="mb-px h-11 rounded-2xl bg-alt px-3"><Plus size={18} /></button>}
      </div>
      {open && <QuickDonor onClose={() => setOpen(false)} onCreated={(id) => { onChange(id); setOpen(false); }} />}
    </>
  );
}
export function QuickDonor({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const qc = useQueryClient(); const toast = useToast(); const cats = useLookup('donorCategories');
  const [f, setF] = useState({ full_name: '', block: '', flat: '', phone: '', category: '' }); const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!f.full_name.trim()) { toast('Enter the donor name', 'bad'); return; }
    setBusy(true);
    try {
      const r = await data.saveDonor({ full_name: f.full_name.trim(), block: f.block || null, flat: f.flat || null, phone: f.phone || null, donor_category_id: f.category || null });
      void qc.invalidateQueries({ queryKey: ['lookup'] }); if (r) onCreated(r.id);
    } catch (e) { toast(e instanceof Error ? e.message : 'Failed', 'bad'); setBusy(false); }
  };
  return (
    <Modal title="New donor" onClose={onClose}>
      <div className="grid gap-3">
        <Field label="Name"><TextInput value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3"><Field label="Block"><TextInput value={f.block} onChange={(e) => setF({ ...f, block: e.target.value })} /></Field><Field label="Flat"><TextInput value={f.flat} onChange={(e) => setF({ ...f, flat: e.target.value })} /></Field></div>
        <Field label="Phone (optional)"><TextInput inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label="Category"><Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} placeholder="None" options={cats.rows.filter((c) => c.is_active).map((c) => ({ value: c.id, label: c.name }))} /></Field>
      </div>
      <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={onClose}>Cancel</Button><Button disabled={busy} onClick={go}>Add donor</Button></div>
    </Modal>
  );
}
export function SponsorPicker({ value, onChange, error }: { value: string; onChange: (id: string) => void; error?: string }) {
  const s = useSession(); const sponsors = useLookup('sponsors'); const [open, setOpen] = useState(false);
  const qc = useQueryClient(); const toast = useToast(); const [name, setName] = useState('');
  const add = async () => {
    try { const r = await data.saveSponsor({ name: name.trim() }); void qc.invalidateQueries({ queryKey: ['lookup'] }); if (r) onChange(r.id); setOpen(false); setName(''); }
    catch (e) { toast(e instanceof Error ? e.message : 'Failed', 'bad'); }
  };
  return (
    <>
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1"><Field label="Sponsor" error={error}>
          <Select value={value} onChange={(e) => onChange(e.target.value)} placeholder="Choose a sponsor" options={sponsors.rows.filter((d) => d.is_active).map((d) => ({ value: d.id, label: d.name }))} />
        </Field></div>
        {s.can('sponsorship.record') && <button type="button" aria-label="Add a new sponsor" onClick={() => setOpen(true)} className="mb-px h-11 rounded-2xl bg-alt px-3"><Plus size={18} /></button>}
      </div>
      {open && <Modal title="New sponsor" onClose={() => setOpen(false)}><Field label="Name"><TextInput autoFocus value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={!name.trim()} onClick={add}>Add sponsor</Button></div></Modal>}
    </>
  );
}
