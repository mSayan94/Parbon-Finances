'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { t } from '@/lib/i18n';
import { Card, CardTitle, Pill, Skeleton } from '@/components/ui';
import { Button, Field, Modal, ReasonDialog, Select, TextInput, useAction, useToast } from '@/components/form';
import { useQueryClient } from '@tanstack/react-query';

export function Members() {
  const s = useSession(); const org = s.org!.id;
  const roles = useQuery({ queryKey: ['roles', org], queryFn: data.roles }); const ur = useQuery({ queryKey: ['userroles', org], queryFn: data.userRoles });
  const pr = useQuery({ queryKey: ['profiles', org], queryFn: data.profiles }); const inv = useQuery({ queryKey: ['invites', org], queryFn: data.invites });
  const [dlg, setDlg] = useState<null | 'invite' | { grant: string } | { revoke: { user: string; role: string } } | { status: { user: string; to: 'active' | 'disabled' } } | { remove: string } | { cancel: string }>(null);
  const [login, setLogin] = useState<{ email: string; password: string; name?: string } | null>(null);
  const toast = useToast();
  const makeLogin = async (email: string, name: string) => { try { setLogin({ ...(await data.createLogin(email)), name }); } catch (e) { toast(e instanceof Error ? e.message : 'Could not create the sign-in', 'bad'); } };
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
        <li key={i.id} className="flex items-center justify-between py-2.5 text-sm"><span>{i.email} <span className="text-xs text-muted">· {rn.get(i.role_id)}</span></span>{manage && <span className="flex gap-3"><button className="text-xs font-semibold text-primary" onClick={() => void makeLogin(i.email, i.full_name ?? '')}>Create sign-in</button><button className="text-xs text-bad underline" onClick={() => setDlg({ cancel: i.id })}>Cancel</button></span>}</li>))}</ul></Card>}
      {dlg === 'invite' && <InviteDialog roles={roles.data} onClose={() => setDlg(null)} onLogin={setLogin} />}
      {login && <LoginResult login={login} onClose={() => setLogin(null)} />}
      {typeof dlg === 'object' && dlg && 'grant' in dlg && <GrantDialog user={dlg.grant} roles={roles.data} onClose={() => setDlg(null)} />}
      {typeof dlg === 'object' && dlg && 'revoke' in dlg && <ReasonDialog title="Remove this role" confirm="Remove" onClose={() => setDlg(null)} onSubmit={(reason) => revoke.mutateAsync({ ...dlg.revoke, reason })} />}
      {typeof dlg === 'object' && dlg && 'status' in dlg && <ReasonDialog title={dlg.status.to === 'disabled' ? 'Disable this person' : 'Enable this person'} confirm="Confirm" tone="primary" onClose={() => setDlg(null)} onSubmit={(reason) => status.mutateAsync({ ...dlg.status, reason })} />}
      {typeof dlg === 'object' && dlg && 'remove' in dlg && <ReasonDialog title="Remove from the organisation" confirm="Remove" onClose={() => setDlg(null)} onSubmit={(reason) => remove.mutateAsync({ user: dlg.remove, reason })} />}
      {typeof dlg === 'object' && dlg && 'cancel' in dlg && <ReasonDialog title="Cancel this invitation" confirm="Cancel invitation" onClose={() => setDlg(null)} onSubmit={(reason) => cancel.mutateAsync({ id: dlg.cancel, reason })} />}
    </>
  );
}
function InviteDialog({ roles, onClose, onLogin }: { roles: { id: string; name: string; is_active: boolean }[]; onClose: () => void; onLogin: (l: { email: string; password: string; name?: string }) => void }) {
  const [f, setF] = useState({ email: '', name: '', role: '' }); const qc = useQueryClient(); const toast = useToast(); const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true); const email = f.email.trim();
    try { await data.inviteUser(email, f.name.trim(), f.role); } catch (e) { toast(e instanceof Error ? e.message : 'Could not invite', 'bad'); setBusy(false); return; }
    void qc.invalidateQueries();
    try { onLogin({ ...(await data.createLogin(email)), name: f.name.trim() }); onClose(); }
    catch (e) { toast(`Invited, but the sign-in was not created: ${e instanceof Error ? e.message : 'try "Create sign-in" under Waiting to join'}`, 'bad'); onClose(); }
  };
  return (
    <Modal title="Invite someone" onClose={onClose}>
      <div className="grid gap-3"><Field label="Email"><TextInput type="email" inputMode="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Name"><TextInput value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Role"><Select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} placeholder="Choose" options={roles.filter((r) => r.is_active).map((r) => ({ value: r.id, label: r.name }))} /></Field></div>
      <p className="mt-3 text-xs text-muted">A sign-in is created with a temporary password, shown to you once. Pass it on yourself; they must choose their own at first sign-in. Nothing is emailed.</p>
      <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={onClose}>Cancel</Button><Button disabled={!/.+@.+\..+/.test(f.email) || !f.role || busy} onClick={() => void go()}>Invite</Button></div>
    </Modal>
  );
}
function LoginResult({ login, onClose }: { login: { email: string; password: string; name?: string }; onClose: () => void }) {
  const toast = useToast(); const s = useSession();
  const url = `${location.origin}${process.env.NEXT_PUBLIC_BASE_PATH || ''}/sign-in/`;
  const message = t.invite.message({ name: login.name ?? '', org: s.orgName, url, email: login.email, password: login.password });
  const copy = async () => { try { await navigator.clipboard.writeText(message); toast('Message copied'); } catch { toast('Could not copy; select the text instead', 'bad'); } };
  return (
    <Modal title="Sign-in created" onClose={onClose}>
      <p className="text-sm">Send this message to the person. The password is shown only now and cannot be looked up later.</p>
      <label className="mt-3 block text-xs text-muted">Invitation message
        <textarea readOnly rows={11} value={message} onFocus={(e) => e.currentTarget.select()} className="mt-1 w-full resize-none rounded-ctl bg-alt p-3 text-sm text-text" /></label>
      <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={onClose}>Done</Button><Button onClick={() => void copy()}>Copy message</Button></div>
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
