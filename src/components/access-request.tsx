'use client';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { t } from '@/lib/i18n';
import { Button, Field, Select, TextArea, TextInput } from './form';

/** For a signed-in person who belongs to no organisation yet: ask one to let them in. The committee decides. */
export function AccessRequestPanel() {
  const qc = useQueryClient(); const orgs = useQuery({ queryKey: ['joinable'], queryFn: data.joinableOrgs }); const mine = useQuery({ queryKey: ['my-requests'], queryFn: data.myAccessRequests });
  const [org, setOrg] = useState(''); const [name, setName] = useState(''); const [note, setNote] = useState(''); const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null); const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true); setMsg(null);
    try { await data.requestAccess(org, name.trim(), note.trim()); setMsg({ ok: true, text: t.access.sent }); await qc.invalidateQueries({ queryKey: ['my-requests'] }); }
    catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Failed' }); }
    setBusy(false);
  };
  return (
    <div className="mt-4 grid gap-3 rounded-2xl border border-line bg-surface p-4 text-left">
      <h2 className="text-base font-semibold">{t.access.title}</h2><p className="text-xs text-muted">{t.access.sub}</p>
      <Field label="Organisation"><Select value={org} onChange={(e) => setOrg(e.target.value)} placeholder="Choose" options={(orgs.data ?? []).map((o) => ({ value: o.id, label: o.name }))} /></Field>
      <Field label={t.access.name}><TextInput value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label={t.access.note}><TextArea value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <Button disabled={busy || !org || !name.trim()} onClick={send}>{t.access.send}</Button>
      {msg && <p role="alert" className={`text-sm ${msg.ok ? 'text-good' : 'text-bad'}`}>{msg.text}</p>}
      {(mine.data ?? []).length > 0 && <div><h3 className="text-xs font-semibold uppercase text-muted">{t.access.mine}</h3>
        <ul className="mt-1 text-sm">{mine.data!.map((r) => <li key={r.id}>{r.org_name}: <strong>{r.status}</strong>{r.decision_reason ? ` (${r.decision_reason})` : ''}</li>)}</ul></div>}
    </div>
  );
}
