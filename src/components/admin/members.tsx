'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { Card, CardTitle, Pill, Skeleton } from '@/components/ui';
import { Button, Field, Modal, ReasonDialog, Select, TextInput, useAction } from '@/components/form';

export function Members() {
  const s = useSession(); const org = s.org!.id;
  const roles = useQuery({ queryKey: ['roles', org], queryFn: data.roles }); const ur = useQuery({ queryKey: ['userroles', org], queryFn: data.userRoles });
  const pr = useQuery({ queryKey: ['profiles', org], queryFn: data.profiles }); const inv = useQuery({ queryKey: ['invites', org], queryFn: data.invites });
  const [dlg, setDlg] = useState<null | 'invite' | { grant: string } | { revoke: { user: string; role: string } } | { status: { user: string; to: 'active' | 'disabled' } } | { remove: string } | { cancel: string }>(null);
  const revoke = useAction(({ user, role, reason }: { user: string; role: string; reason: string }) => data.revokeRole(user, role, reason), 'Role removed');
  const status = useAction(({ user, to, reason }: { user: string; to: 'active' | 'disabled'; reason: string }) => data.setUserStatus(user, to, reason), 'Updated');
  const remove = useAction(({ user, reason }: { user: string; reason: string }) => data.removeUser(user, reason), 'Member removed');
  const cancel = useAction(({ id, reason }: { id: string; reason: string }) => data.cancelInvite(id, reason), 'Invitation cancelled');
  if (!roles.data || !ur.data || !pr.data) return <Skeleton className="h-48" />;
  const rn = new Map(roles.data.map((r) => [r.id, r.name])); const manage = s.can('users.manage');
  return (
    <>
      <div className="mb-3 flex justify-end">{manage && <Button onClick={() => setDlg('invite')}>Invite someone</Button>}</div>
      <div className="grid gap-3 md:grid-cols-2">{pr.data.map((p) => {
        const mine = ur.data!.filter((u) => u.user_id === p.id);
        return (
          <Card key={p.id}><div className="flex items-start justify-between gap-2"><div className="min-w-0"><div className="truncate font-semibold">{p.full_name || p.email}</div><div className="truncate text-xs text-muted">{p.email}</div></div>{p.status !== 'active' && <Pill tone="bad">Disabled</Pill>}</div>
            <div className="mt-2 flex flex-wrap gap-1.5">{mine.map((u) => <span key={u.role_id} className="flex items-center gap-1 rounded-ctl-sm bg-alt px-2.5 py-1 text-xs font-medium">{rn.get(u.role_id)}{manage && <button aria-label={`Remove ${rn.get(u.role_id)}`} className="text-muted" onClick={() => setDlg({ revoke: { user: p.id, role: u.role_id } })}>×</button>}</span>)}{mine.length === 0 && <span className="text-xs text-muted">No role</span>}</div>
            {manage && <div className="mt-3 flex gap-3 text-sm"><button className="font-semibold text-primary" onClick={() => setDlg({ grant: p.id })}>Add role</button>
              <button className="text-muted underline" onClick={() => setDlg({ status: { user: p.id, to: p.status === 'active' ? 'disabled' : 'active' } })}>{p.status === 'active' ? 'Disable' : 'Enable'}</button>
              {p.id !== s.session?.user.id && <button className="text-bad underline" onClick={() => setDlg({ remove: p.id })}>Remove</button>}</div>}</Card>);
      })}</div>
      {(inv.data?.length ?? 0) > 0 && <Card className="mt-4"><CardTitle>Waiting to join</CardTitle><ul className="divide-y divide-line">{inv.data!.map((i) => (
        <li key={i.id} className="flex items-center justify-between py-2.5 text-sm"><span>{i.email} <span className="text-xs text-muted">· {rn.get(i.role_id)}</span></span>{manage && <button className="text-xs text-bad underline" onClick={() => setDlg({ cancel: i.id })}>Cancel</button>}</li>))}</ul></Card>}
      {dlg === 'invite' && <InviteDialog roles={roles.data} onClose={() => setDlg(null)} />}
      {typeof dlg === 'object' && dlg && 'grant' in dlg && <GrantDialog user={dlg.grant} roles={roles.data} onClose={() => setDlg(null)} />}
      {typeof dlg === 'object' && dlg && 'revoke' in dlg && <ReasonDialog title="Remove this role" confirm="Remove" onClose={() => setDlg(null)} onSubmit={(reason) => revoke.mutateAsync({ ...dlg.revoke, reason })} />}
      {typeof dlg === 'object' && dlg && 'status' in dlg && <ReasonDialog title={dlg.status.to === 'disabled' ? 'Disable this person' : 'Enable this person'} confirm="Confirm" tone="primary" onClose={() => setDlg(null)} onSubmit={(reason) => status.mutateAsync({ ...dlg.status, reason })} />}
      {typeof dlg === 'object' && dlg && 'remove' in dlg && <ReasonDialog title="Remove from the organisation" confirm="Remove" onClose={() => setDlg(null)} onSubmit={(reason) => remove.mutateAsync({ user: dlg.remove, reason })} />}
      {typeof dlg === 'object' && dlg && 'cancel' in dlg && <ReasonDialog title="Cancel this invitation" confirm="Cancel invitation" onClose={() => setDlg(null)} onSubmit={(reason) => cancel.mutateAsync({ id: dlg.cancel, reason })} />}
    </>
  );
}
function InviteDialog({ roles, onClose }: { roles: { id: string; name: string; is_active: boolean }[]; onClose: () => void }) {
  const [f, setF] = useState({ email: '', name: '', role: '' });
  const act = useAction(() => data.inviteUser(f.email.trim(), f.name.trim(), f.role), 'Invitation created');
  return (
    <Modal title="Invite someone" onClose={onClose}>
      <div className="grid gap-3"><Field label="Email"><TextInput type="email" inputMode="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Name"><TextInput value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Role"><Select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} placeholder="Choose" options={roles.filter((r) => r.is_active).map((r) => ({ value: r.id, label: r.name }))} /></Field></div>
      <p className="mt-3 text-xs text-muted">They sign up with this email and get the role automatically.</p>
      <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={onClose}>Cancel</Button><Button disabled={!/.+@.+\..+/.test(f.email) || !f.role || act.isPending} onClick={() => act.mutate(undefined, { onSuccess: onClose })}>Invite</Button></div>
    </Modal>
  );
}
function GrantDialog({ user, roles, onClose }: { user: string; roles: { id: string; name: string; is_active: boolean }[]; onClose: () => void }) {
  const [role, setRole] = useState(''); const act = useAction(() => data.grantRole(user, role), 'Role added');
  return (
    <Modal title="Add a role" onClose={onClose}><Field label="Role"><Select value={role} onChange={(e) => setRole(e.target.value)} placeholder="Choose" options={roles.filter((r) => r.is_active).map((r) => ({ value: r.id, label: r.name }))} /></Field>
      <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={onClose}>Cancel</Button><Button disabled={!role || act.isPending} onClick={() => act.mutate(undefined, { onSuccess: onClose })}>Add</Button></div></Modal>
  );
}
