'use client';
import { useState } from 'react';
import { Icon } from '@/components/m3';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { t } from '@/lib/i18n';
import { Card, CardTitle, Pill, Skeleton } from '@/components/ui';
import type { Member as DirMember } from '@/lib/data/v2';
import { Button, Field, Modal, ReasonDialog, Select, TextInput, useAction, useToast } from '@/components/form';
import { useQueryClient } from '@tanstack/react-query';

export function Members() {
  const s = useSession(); const org = s.org!.id;
  const roles = useQuery({ queryKey: ['roles', org], queryFn: data.roles }); const ur = useQuery({ queryKey: ['userroles', org], queryFn: data.userRoles });
  const pr = useQuery({ queryKey: ['profiles', org], queryFn: data.profiles }); const dir = useQuery({ queryKey: ['members-dir', org], queryFn: data.memberDirectory }); const inv = useQuery({ queryKey: ['invites', org], queryFn: data.invites });
  const [dlg, setDlg] = useState<null | 'invite' | { grant: string } | { revoke: { user: string; role: string } } | { status: { user: string; to: 'active' | 'disabled' } } | { remove: string } | { cancel: string } | { persona: { user: string; value: string } } | { member: { user: string; to: 'active' | 'inactive' } } | { primary: string }>(null);
  const [login, setLogin] = useState<{ email: string; password: string; name?: string } | null>(null);
  const [showDisabled, setShowDisabled] = useState(false); const [showRemoved, setShowRemoved] = useState(false);
  const toast = useToast();
  const makeLogin = async (email: string, name: string) => { try { setLogin({ ...(await data.createLogin(email)), name }); } catch (e) { toast(e instanceof Error ? e.message : 'Could not create the sign-in', 'bad'); } };
  const revoke = useAction(({ user, role, reason }: { user: string; role: string; reason: string }) => data.revokeRole(user, role, reason), 'Role removed');
  const status = useAction(({ user, to, reason }: { user: string; to: 'active' | 'disabled'; reason: string }) => data.setUserStatus(user, to, reason), 'Updated');
  const remove = useAction(({ user, reason }: { user: string; reason: string }) => data.removeUser(user, reason), 'Member removed');
  const persona = useAction(({ user, value, reason }: { user: string; value: string; reason: string }) => data.setMemberPersona(user, value, null, reason), 'Saved');
  const member = useAction(({ user, to, reason }: { user: string; to: 'active' | 'inactive'; reason: string }) => data.setMemberStatus(user, to, reason), 'Saved');
  const primary = useAction(({ user, reason }: { user: string; reason: string }) => data.transferPrimaryTreasurer(user, reason), 'Primary Treasurer changed');
  const cancel = useAction(({ id, reason }: { id: string; reason: string }) => data.cancelInvite(id, reason), 'Invitation cancelled');
  if (!roles.data || !ur.data || !pr.data) return <Skeleton className="h-48" />;
  const rn = new Map(roles.data.map((r) => [r.id, r.name])); const manage = s.can('users.manage');
  const dm = new Map((dir.data ?? []).map((d: DirMember) => [d.user_id, d])); const iAmPrimary = !!dm.get(s.session?.user.id ?? '')?.is_primary_treasurer;
  return (
    <>
      <div className="mb-3 flex items-center justify-end gap-2"><ShowMenu disabled={showDisabled} removed={showRemoved} onDisabled={setShowDisabled} onRemoved={setShowRemoved} />{manage && <Button onClick={() => setDlg('invite')}>Invite someone</Button>}</div>
      <div className="grid gap-3 md:grid-cols-2">{pr.data.filter((p) => { const k = kindOf(p.status, ur.data!.some((u) => u.user_id === p.id), dm.get(p.id)?.status === 'inactive'); return k === 'active' || (k === 'disabled' && showDisabled) || (k === 'removed' && showRemoved); }).map((p) => {
        const mine = ur.data!.filter((u) => u.user_id === p.id); const kind = kindOf(p.status, mine.length > 0, dm.get(p.id)?.status === 'inactive'); const d = dm.get(p.id);
        return (
          <Card key={p.id}><div className="flex items-start justify-between gap-2"><div className="min-w-0"><div className="truncate font-semibold">{p.full_name || p.email}</div><div className="truncate text-xs text-muted">{p.email}</div></div><div className="flex flex-wrap justify-end gap-1">{d?.is_primary_treasurer && <Pill tone="good">{t.committee.primary}</Pill>}{d && <Pill>{t.committee.personaLabels[d.persona] ?? d.persona}</Pill>}{kind !== 'active' && <Pill tone="bad">{kind === 'removed' ? t.people.removed : t.people.disabled}</Pill>}</div></div>
            <div className="mt-2 flex flex-wrap gap-1.5">{mine.map((u) => <span key={u.role_id} className="flex items-center gap-1 rounded-ctl-sm bg-alt px-2.5 py-1 text-xs font-medium">{rn.get(u.role_id)}{manage && <button aria-label={`Remove ${rn.get(u.role_id)}`} className="text-muted" onClick={() => setDlg({ revoke: { user: p.id, role: u.role_id } })}>×</button>}</span>)}{mine.length === 0 && <span className="text-xs text-muted">No role</span>}</div>
            {manage && <div className="mt-3 flex flex-wrap items-center gap-3 text-sm"><button className="font-semibold text-primary" onClick={() => setDlg({ grant: p.id })}>Add role</button>
              {d && p.id !== s.session?.user.id && <select aria-label={t.committee.persona} className="rounded-ctl-sm border border-line bg-surface px-2 py-1 text-xs" value={d.persona} onChange={(e) => e.target.value !== d.persona && setDlg({ persona: { user: p.id, value: e.target.value } })}>{Object.entries(t.committee.personaLabels).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}
              {iAmPrimary && d && p.id !== s.session?.user.id && d.persona === 'admin_treasurer' && d.status === 'active' && !d.is_primary_treasurer && <button className="text-muted underline" onClick={() => setDlg({ primary: p.id })}>{t.committee.makePrimary}</button>}
              {p.status === 'disabled' ? <button className="text-muted underline" onClick={() => setDlg({ status: { user: p.id, to: 'active' } })}>Enable</button>
                : d && p.id !== s.session?.user.id && <button className="text-muted underline" onClick={() => setDlg({ member: { user: p.id, to: d.status === 'active' ? 'inactive' : 'active' } })}>{d.status === 'active' ? t.committee.deactivate : t.committee.activate}</button>}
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
      {typeof dlg === 'object' && dlg && 'persona' in dlg && <ReasonDialog tone="primary" title={t.committee.reasonTitle} confirm="Confirm" onClose={() => setDlg(null)} onSubmit={(reason) => persona.mutateAsync({ ...dlg.persona, reason })} />}
      {typeof dlg === 'object' && dlg && 'member' in dlg && <ReasonDialog tone="primary" title={t.committee.reasonTitle} confirm="Confirm" onClose={() => setDlg(null)} onSubmit={(reason) => member.mutateAsync({ ...dlg.member, reason })} />}
      {typeof dlg === 'object' && dlg && 'primary' in dlg && <ReasonDialog tone="primary" title={t.committee.transferTitle} confirm="Confirm" onClose={() => setDlg(null)} onSubmit={(reason) => primary.mutateAsync({ user: dlg.primary, reason })} />}
      {typeof dlg === 'object' && dlg && 'cancel' in dlg && <ReasonDialog title="Cancel this invitation" confirm="Cancel invitation" onClose={() => setDlg(null)} onSubmit={(reason) => cancel.mutateAsync({ id: dlg.cancel, reason })} />}
    </>
  );
}
/** A disabled person who still holds roles is "disabled" (a pause); one with no roles left was removed. Neither shows unless asked for. */
const kindOf = (status: string, hasRoles: boolean, inactiveMember = false): 'active' | 'disabled' | 'removed' => (status === 'active' && !inactiveMember ? 'active' : hasRoles ? 'disabled' : 'removed');

function ShowMenu({ disabled, removed, onDisabled, onRemoved }: { disabled: boolean; removed: boolean; onDisabled: (v: boolean) => void; onRemoved: (v: boolean) => void }) {
  const [open, setOpen] = useState(false); const n = Number(disabled) + Number(removed);
  const row = 'flex min-h-11 cursor-pointer items-center gap-3 px-4 text-sm';
  return (
    <div className="relative">
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} className="m3-state inline-flex h-10 items-center gap-1.5 rounded-ctl border border-line bg-surface px-4 text-sm font-medium">
        {t.people.show}{n > 0 && <span className="rounded-ctl-sm bg-pcont px-1.5 text-[11px] font-semibold text-onpcont">{n}</span>}<Icon name="expand_more" size={18} className={open ? 'rotate-180' : ''} />
      </button>
      {open && <>
        <button type="button" aria-label="Close" tabIndex={-1} className="fixed inset-0 z-40 cursor-default" onClick={() => setOpen(false)} />
        <div role="menu" className="absolute right-0 z-50 mt-1.5 w-56 overflow-hidden rounded-2xl border border-line bg-surface py-1 shadow-[var(--shadow-2)]">
          <label className={row}><input type="checkbox" className="h-4 w-4 accent-[var(--primary)]" checked={disabled} onChange={(e) => onDisabled(e.target.checked)} />{t.people.showDisabled}</label>
          <label className={row}><input type="checkbox" className="h-4 w-4 accent-[var(--primary)]" checked={removed} onChange={(e) => onRemoved(e.target.checked)} />{t.people.showRemoved}</label>
        </div></>}
    </div>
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
