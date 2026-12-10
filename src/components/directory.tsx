'use client';
import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { data } from '@/lib/data';
import type { Donor, Sponsor, Vendor } from '@/lib/data/lookups';
import { useSession } from '@/lib/session';
import { useLookup, useStatusLabel } from '@/lib/queries';
import { Card, Empty, Pill, SearchBox, Skeleton, StatusPill } from './ui';
import { Button, Field, Modal, Select, TextArea, TextInput, useAction } from './form';

/** Donor directory: search, edit, hide, and each donor's history across years. Contact details are visible only to people who can read donors. */
export function DonorDirectory({ adding, onAddDone }: { adding?: boolean; onAddDone?: () => void } = {}) {
  const s = useSession(); const donors = useLookup('donors'); const cats = useLookup('donorCategories'); const [q, setQ] = useState(''); const [edit, setEdit] = useState<Donor | 'new' | null>(null); const [hist, setHist] = useState<Donor | null>(null);
  const needle = q.trim().toLowerCase();
  const rows = donors.rows.filter((d) => !needle || [d.full_name, d.block, d.flat, d.phone, d.email].join(' ').toLowerCase().includes(needle));
  return (
    <>
      <div className="mb-3 flex gap-2"><SearchBox value={q} onChange={setQ} placeholder="Search donors" /></div>
      {donors.loading ? <Skeleton className="h-40" /> : rows.length === 0 ? <Empty title="No donors found" /> : (
        <Card className="divide-y divide-line !p-0">{rows.map((d) => (
          <div key={d.id} className="flex items-center justify-between gap-3 p-4">
            <button className="min-w-0 text-left" onClick={() => setHist(d)}><div className={`truncate font-semibold ${d.is_active ? '' : 'text-muted line-through'}`}>{d.full_name}</div>
              <div className="truncate text-xs text-muted">{[d.block && `Block ${d.block}`, d.flat && `Flat ${d.flat}`, d.phone].filter(Boolean).join(' · ') || 'No details'}</div></button>
            <div className="flex items-center gap-2">{d.donor_category_id && <Pill>{cats.name(d.donor_category_id)}</Pill>}{s.can('donor.write') && <button className="text-sm font-semibold text-primary" onClick={() => setEdit(d)}>Edit</button>}</div>
          </div>))}</Card>)}
      {(edit || adding) && <DonorDialog donor={edit === 'new' || !edit ? null : edit} onClose={() => { setEdit(null); onAddDone?.(); }} />}
      {hist && <DonorHistory donor={hist} onClose={() => setHist(null)} />}
    </>
  );
}
export function DonorDialog({ donor, onClose }: { donor: Donor | null; onClose: () => void }) {
  const cats = useLookup('donorCategories');
  const [f, setF] = useState({ full_name: donor?.full_name ?? '', block: donor?.block ?? '', flat: donor?.flat ?? '', phone: donor?.phone ?? '', email: donor?.email ?? '', cat: donor?.donor_category_id ?? '', active: donor?.is_active ?? true });
  const act = useAction(async () => { await data.saveDonor({ id: donor?.id, full_name: f.full_name.trim(), block: f.block || null, flat: f.flat || null, phone: f.phone || null, email: f.email || null, donor_category_id: f.cat || null, is_active: f.active }); }, 'Donor saved');
  return (
    <Modal title={donor ? 'Edit donor' : 'New donor'} onClose={onClose}>
      <div className="grid gap-3"><Field label="Name"><TextInput value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3"><Field label="Block"><TextInput value={f.block} onChange={(e) => setF({ ...f, block: e.target.value })} /></Field><Field label="Flat"><TextInput value={f.flat} onChange={(e) => setF({ ...f, flat: e.target.value })} /></Field></div>
        <Field label="Phone"><TextInput inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label="Email"><TextInput type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Category"><Select value={f.cat} onChange={(e) => setF({ ...f, cat: e.target.value })} placeholder="None" options={cats.rows.filter((c) => c.is_active).map((c) => ({ value: c.id, label: c.name }))} /></Field>
        <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" className="h-5 w-5 accent-[var(--primary)]" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />Show in lists</label></div>
      <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={onClose}>Cancel</Button><Button disabled={!f.full_name.trim() || act.isPending} onClick={() => act.mutate(undefined, { onSuccess: onClose })}>Save</Button></div>
    </Modal>
  );
}
function DonorHistory({ donor, onClose }: { donor: Donor; onClose: () => void }) {
  const s = useSession(); const m = s.money; const label = useStatusLabel(); const modes = useLookup('modes');
  const q = useQuery({ queryKey: ['donorhistory', s.org?.id, donor.id], queryFn: () => data.donorHistory(donor.id) });
  const yearName = (id: string) => s.years.find((y) => y.id === id)?.label ?? '';
  const total = (q.data?.payments ?? []).filter((p) => p.status === 'verified').reduce((a, p) => a + Number(p.amount), 0);
  return (
    <Modal title={donor.full_name} onClose={onClose} wide>
      {!q.data ? <Skeleton className="h-32" /> : <>
        <p className="mb-3 text-sm text-muted">Total given across all years: <b className="text-ink">{m.full(total)}</b></p>
        {q.data.pledges.length > 0 && <div className="mb-3 flex flex-wrap gap-2">{q.data.pledges.map((p) => <Pill key={p.id}>{yearName(p.year_id)}: promised {m.full(p.committed_amount)}</Pill>)}</div>}
        {q.data.payments.length === 0 ? <p className="text-sm text-muted">No payments yet.</p> : <ul className="divide-y divide-line">{q.data.payments.map((p) => (
          <li key={p.id} className="flex items-center justify-between py-2.5 text-sm"><span>{p.received_on} · {yearName(p.year_id)} · {modes.name(p.mode_id)} <span className="text-xs text-muted">{p.doc_no}</span></span>
            <span className="flex items-center gap-2"><b className="tabular-nums">{m.full(p.amount)}</b><StatusPill status={p.status} label={label(p.status)} /></span></li>))}</ul>}</>}
    </Modal>
  );
}

type Entity = 'vendor' | 'sponsor';
/** Vendors and sponsors, as a list inside a page: add (from outside, with `adding`), edit, hide. */
export function EntityList({ kind, adding, onAddDone }: { kind: Entity; adding?: boolean; onAddDone?: () => void }) {
  const vendors = useLookup('vendors'); const sponsors = useLookup('sponsors'); const [edit, setEdit] = useState<Vendor | Sponsor | null>(null);
  const rows = (kind === 'vendor' ? vendors.rows : sponsors.rows) as unknown as (Vendor & Sponsor)[];
  const sorted = useMemo(() => [...rows].sort((a, b) => a.name.localeCompare(b.name)), [rows]);
  return (
    <>
      {sorted.length === 0 ? <p className="text-sm text-muted">None yet.</p> : <ul className="divide-y divide-line">{sorted.map((r) => (
        <li key={r.id} className="flex items-center justify-between py-2.5"><div className="min-w-0"><div className={`truncate font-medium ${r.is_active ? '' : 'text-muted line-through'}`}>{r.name}</div><div className="truncate text-xs text-muted">{[r.contact_name, r.phone, r.email].filter(Boolean).join(' · ')}</div></div>
          <button className="text-sm font-semibold text-primary" onClick={() => setEdit(r)}>Edit</button></li>))}</ul>}
      {(edit || adding) && <EntityDialog kind={kind} row={edit as (Vendor & Sponsor) | null} onClose={() => { setEdit(null); onAddDone?.(); }} />}
    </>
  );
}
/** Vendors and sponsors in a pop-up: list, add, edit, hide. */
export function EntityManager({ kind, onClose, startAdd }: { kind: Entity; onClose: () => void; startAdd?: boolean }) {
  const [adding, setAdding] = useState(!!startAdd);
  return (
    <Modal title={kind === 'vendor' ? 'Vendors' : 'Sponsors'} onClose={onClose} wide>
      <div className="mb-3 flex justify-end"><Button onClick={() => setAdding(true)}>Add</Button></div>
      <EntityList kind={kind} adding={adding} onAddDone={() => setAdding(false)} />
    </Modal>
  );
}
function EntityDialog({ kind, row, onClose }: { kind: Entity; row: (Vendor & Sponsor) | null; onClose: () => void }) {
  const [f, setF] = useState({ name: row?.name ?? '', phone: row?.phone ?? '', contact: row?.contact_name ?? '', email: row?.email ?? '', notes: row?.notes ?? '', active: row?.is_active ?? true });
  const qc = useQueryClient();
  const act = useAction(async () => {
    if (kind === 'vendor') await data.saveVendor({ id: row?.id, name: f.name.trim(), phone: f.phone || null, is_active: f.active });
    else await data.saveSponsor({ id: row?.id, name: f.name.trim(), contact_name: f.contact || null, phone: f.phone || null, email: f.email || null, notes: f.notes || null, is_active: f.active });
    void qc.invalidateQueries({ queryKey: ['lookup'] });
  }, 'Saved');
  return (
    <Modal title={row ? 'Edit' : 'Add'} onClose={onClose}>
      <div className="grid gap-3"><Field label="Name"><TextInput value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        {kind === 'sponsor' && <Field label="Contact person"><TextInput value={f.contact} onChange={(e) => setF({ ...f, contact: e.target.value })} /></Field>}
        <Field label="Phone"><TextInput inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        {kind === 'sponsor' && <><Field label="Email"><TextInput type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field><Field label="Notes"><TextArea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field></>}
        <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" className="h-5 w-5 accent-[var(--primary)]" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />Show in lists</label></div>
      <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={onClose}>Cancel</Button><Button disabled={!f.name.trim() || act.isPending} onClick={() => act.mutate(undefined, { onSuccess: onClose })}>Save</Button></div>
    </Modal>
  );
}
