'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { Card, CardTitle, Pill, Skeleton } from '@/components/ui';
import { Button, Field, TextArea, TextInput, useAction, useToast } from '@/components/form';

const FIELDS: { k: string; label: string; area?: boolean }[] = [
  { k: 'name', label: 'Name' }, { k: 'description', label: 'About', area: true }, { k: 'address', label: 'Address' }, { k: 'city', label: 'City' }, { k: 'state', label: 'State' }, { k: 'country', label: 'Country' },
  { k: 'contact_email', label: 'Contact email' }, { k: 'contact_phone', label: 'Contact phone' }, { k: 'website', label: 'Website' }];

export function OrgProfile() {
  const s = useSession(); const q = useQuery({ queryKey: ['orgrow', s.org?.id], queryFn: () => data.organisation(s.org!.id) });
  if (!q.data) return <Skeleton className="h-48" />;
  return <Form row={q.data} />;
}
function Form({ row }: { row: Record<string, string | null> }) {
  const s = useSession(); const [v, setV] = useState(row); const can = s.can('org.manage', 'settings.manage') || s.can('org.manage');
  const act = useAction(() => data.saveOrganisation(s.org!.id, Object.fromEntries(FIELDS.map((f) => [f.k, (v[f.k] ?? '').toString().trim() || null]))), 'Saved');
  return (
    <Card><div className="grid gap-3 sm:grid-cols-2">{FIELDS.map((f) => <div key={f.k} className={f.area ? 'sm:col-span-2' : ''}><Field label={f.label}>{f.area ? <TextArea disabled={!can} value={v[f.k] ?? ''} onChange={(e) => setV({ ...v, [f.k]: e.target.value })} /> : <TextInput disabled={!can} value={v[f.k] ?? ''} onChange={(e) => setV({ ...v, [f.k]: e.target.value })} />}</Field></div>)}</div>
      <p className="mt-3 text-xs text-muted">Address: <b>{row.slug}</b> · time zone {row.timezone} · currency {row.currency_code} · {row.status}</p>
      {can && <div className="mt-4 flex justify-end"><Button disabled={act.isPending} onClick={() => act.mutate()}>Save</Button></div>}</Card>
  );
}

export function Platform() {
  const toast = useToast(); const [f, setF] = useState({ name: '', slug: '', email: '' });
  const act = useAction(() => data.createOrganisation(f.name.trim(), f.slug.trim(), f.email.trim()), 'Organisation created. The first admin is invited.');
  const slug = (n: string) => n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return (
    <Card><CardTitle right={<Pill tone="warn">Platform</Pill>}>Create an organisation</CardTitle>
      <p className="mb-3 text-sm text-muted">Creates an independent workspace with its own roles, lists and settings, and invites its first administrator.</p>
      <div className="grid gap-3 sm:grid-cols-3"><Field label="Name"><TextInput value={f.name} onChange={(e) => setF({ ...f, name: e.target.value, slug: slug(e.target.value) })} /></Field>
        <Field label="Address name"><TextInput value={f.slug} onChange={(e) => setF({ ...f, slug: e.target.value })} /></Field><Field label="First admin's email"><TextInput type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field></div>
      <div className="mt-4 flex justify-end"><Button disabled={!f.name.trim() || !f.slug || !/.+@.+\..+/.test(f.email) || act.isPending} onClick={() => act.mutate(undefined, { onError: (e) => toast(e instanceof Error ? e.message : 'Failed', 'bad') })}>Create</Button></div></Card>
  );
}
