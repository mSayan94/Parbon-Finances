'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { t } from '@/lib/i18n';
import { Card, Empty, ErrorBox, PageTitle, Pill, Skeleton, Tabs } from '@/components/ui';
import { Button, ReasonDialog, Select, useAction } from '@/components/form';
import { useTab } from '@/lib/queries';
import { Members as ManageMembers } from '@/components/people/members';
import { Supporters } from '@/components/people/supporters';

const TABS = ['members', 'committee', 'supporters', 'requests'] as const;
const P = t.committee;
export default function People() {
  const s = useSession(); const staff = s.canAny('users.manage', 'report.read'); const supporters = s.canAny('donor.read', 'sponsorship.record');
  const [tab, setTab] = useTab<(typeof TABS)[number]>(staff ? 'members' : 'supporters', TABS);
  if (!staff && !supporters) return <PageTitle title={P.title} sub="You do not have permission to view this page." />;
  const shown = !staff && tab !== 'supporters' ? 'supporters' : tab;
  return (
    <>
      <PageTitle title={P.title} sub={P.sub} />
      <Tabs value={shown} onChange={setTab} items={[...(staff ? [{ id: 'members' as const, label: P.members }, { id: 'committee' as const, label: P.committee }] : []), ...(supporters ? [{ id: 'supporters' as const, label: P.supporters }] : []), ...(s.can('users.manage') ? [{ id: 'requests' as const, label: P.requests }] : [])]} />
      {shown === 'members' ? (s.can('users.manage') ? <ManageMembers /> : <Members />) : shown === 'committee' ? <History /> : shown === 'supporters' ? <Supporters /> : <Requests />}
    </>
  );
}

function Members() {
  const s = useSession(); const admin = s.can('users.manage'); const me = s.session?.user.id;
  const q = useQuery({ queryKey: ['members-dir', s.org?.id], queryFn: data.memberDirectory });
  const [dlg, setDlg] = useState<{ kind: 'persona' | 'status' | 'primary'; id: string; value?: string } | null>(null);
  const persona = useAction(({ id, value, reason }: { id: string; value: string; reason: string }) => data.setMemberPersona(id, value, null, reason), 'Saved');
  const status = useAction(({ id, value, reason }: { id: string; value: string; reason: string }) => data.setMemberStatus(id, value as 'active' | 'inactive', reason), 'Saved');
  const primary = useAction(({ id, reason }: { id: string; reason: string }) => data.transferPrimaryTreasurer(id, reason), 'Primary Treasurer changed');
  if (q.isLoading) return <Skeleton className="h-24" />; if (q.error) return <ErrorBox error={q.error} />;
  const iAmPrimary = (q.data ?? []).some((m) => m.user_id === me && m.is_primary_treasurer);
  return (
    <>
      <ul className="grid gap-2">{(q.data ?? []).filter((m) => m.status === 'active').map((m) => (
        <li key={m.user_id}><Card className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold">{m.full_name}</div><div className="text-xs text-muted">{m.designation ?? ''}</div></div>
          {m.is_primary_treasurer && <Pill tone="good">{P.primary}</Pill>}<Pill>{P.personaLabels[m.persona] ?? m.persona}</Pill>{m.status !== 'active' && <Pill tone="bad">{P.inactive}</Pill>}
          {admin && m.user_id !== me && <div className="flex flex-wrap gap-2">
            <Select aria-label={P.persona} value={m.persona} onChange={(e) => e.target.value !== m.persona && setDlg({ kind: 'persona', id: m.user_id, value: e.target.value })} options={Object.entries(P.personaLabels).map(([value, label]) => ({ value, label }))} />
            <Button tone="quiet" onClick={() => setDlg({ kind: 'status', id: m.user_id, value: m.status === 'active' ? 'inactive' : 'active' })}>{m.status === 'active' ? P.deactivate : P.activate}</Button>
            {iAmPrimary && m.persona === 'admin_treasurer' && m.status === 'active' && <Button tone="quiet" onClick={() => setDlg({ kind: 'primary', id: m.user_id })}>{P.makePrimary}</Button>}</div>}
        </Card></li>))}</ul>
      {dlg && <ReasonDialog tone="primary" title={dlg.kind === 'primary' ? P.transferTitle : P.reasonTitle} confirm="Confirm" onClose={() => setDlg(null)}
        onSubmit={(reason) => (dlg.kind === 'persona' ? persona : dlg.kind === 'status' ? status : primary).mutateAsync({ id: dlg.id, value: dlg.value ?? '', reason })} />}
    </>
  );
}

function History() {
  const s = useSession(); const q = useQuery({ queryKey: ['committee', s.org?.id], queryFn: data.committee });
  if (q.isLoading) return <Skeleton className="h-24" />; if (q.error) return <ErrorBox error={q.error} />;
  return (q.data ?? []).length === 0 ? <Empty title="No history yet" /> : (
    <ul className="grid gap-2">{q.data!.map((c) => (
      <li key={c.id}><Card className="flex flex-wrap items-center justify-between gap-3"><div><div className="text-sm font-semibold">{c.person_name}</div><div className="text-xs text-muted">{c.designation} • {P.personaLabels[c.persona] ?? c.persona}{c.change_note ? ` • ${c.change_note}` : ''}</div></div>
        <div className="flex items-center gap-2 text-xs text-muted">{c.is_primary_treasurer && <Pill tone="good">{P.primary}</Pill>}{P.since} {c.started_on}{c.ended_on ? ` ${P.until} ${c.ended_on}` : ''}</div></Card></li>))}</ul>);
}

function Requests() {
  const s = useSession(); const q = useQuery({ queryKey: ['access-requests', s.org?.id], queryFn: data.accessRequests }); const [persona, setPersona] = useState<Record<string, string>>({}); const [rej, setRej] = useState<string | null>(null);
  const approve = useAction(({ id, p }: { id: string; p: string }) => data.decideAccessRequest(id, true, p), 'Approved');
  const reject = useAction(({ id, reason }: { id: string; reason: string }) => data.decideAccessRequest(id, false, 'volunteer', reason), 'Rejected');
  if (q.isLoading) return <Skeleton className="h-24" />; if (q.error) return <ErrorBox error={q.error} />;
  return (q.data ?? []).length === 0 ? <Empty title={P.noRequests} /> : (<>
    <ul className="grid gap-2">{q.data!.map((r) => (
      <li key={r.id}><Card className="flex flex-wrap items-center gap-3"><div className="min-w-0 flex-1"><div className="text-sm font-semibold">{r.full_name}</div><div className="text-xs text-muted">{r.email}{r.note ? ` • ${r.note}` : ''}</div></div>
        <Select aria-label={P.persona} value={persona[r.id] ?? 'volunteer'} onChange={(e) => setPersona({ ...persona, [r.id]: e.target.value })} options={Object.entries(P.personaLabels).map(([value, label]) => ({ value, label }))} />
        <Button disabled={approve.isPending} onClick={() => approve.mutate({ id: r.id, p: persona[r.id] ?? 'volunteer' })}>{P.approve}</Button><Button tone="danger" onClick={() => setRej(r.id)}>{P.reject}</Button></Card></li>))}</ul>
    {rej && <ReasonDialog title={P.reject} confirm={P.reject} onClose={() => setRej(null)} onSubmit={(reason) => reject.mutateAsync({ id: rej, reason })} />}</>);
}
