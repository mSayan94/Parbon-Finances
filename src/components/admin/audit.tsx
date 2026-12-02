'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { useLookup } from '@/lib/queries';
import { Card, Pill, SearchBox, Skeleton } from '@/components/ui';
import { Button, useToast } from '@/components/form';

export function Audit() {
  const s = useSession(); const members = useLookup('members'); const toast = useToast(); const [q, setQ] = useState('');
  const rows = useQuery({ queryKey: ['audit', s.org?.id], queryFn: () => data.auditLog(200), enabled: s.can('audit.read') });
  if (!s.can('audit.read')) return <p className="text-sm text-muted">You cannot read the audit log.</p>;
  const check = async () => { try { const r = await data.verifyChain(); toast(`Audit chain checked: ${JSON.stringify(r)}`); } catch (e) { toast(e instanceof Error ? e.message : 'Check failed', 'bad'); } };
  const needle = q.trim().toLowerCase(); const list = (rows.data ?? []).filter((r) => !needle || `${r.action} ${r.table_name} ${r.reason ?? ''} ${members.name(r.actor_user_id)}`.toLowerCase().includes(needle));
  return (
    <>
      <div className="mb-3 flex gap-2"><SearchBox value={q} onChange={setQ} placeholder="Search the log" />{s.can('integrity.read') && <Button tone="quiet" onClick={check}>Check the chain</Button>}</div>
      <p className="mb-3 text-xs text-muted">Every change is recorded and chained so that nothing can be altered quietly. This list is read-only.</p>
      {!rows.data ? <Skeleton className="h-48" /> : <Card className="divide-y divide-line !p-0">{list.map((r) => (
        <div key={r.id} className="p-4 text-sm"><div className="flex items-start justify-between gap-2"><span className="font-medium">{r.action.replace(/_/g, ' ')}</span><span className="text-xs text-muted">{r.occurred_at.slice(0, 16).replace('T', ' ')}</span></div>
          <div className="text-xs text-muted">{members.name(r.actor_user_id) || 'system'} · {r.table_name}</div>{r.reason && <div className="mt-1">Reason: {r.reason}</div>}{r.changed_fields?.length ? <div className="mt-1 flex flex-wrap gap-1">{r.changed_fields.slice(0, 6).map((f) => <Pill key={f}>{f}</Pill>)}</div> : null}</div>))}</Card>}
    </>
  );
}
