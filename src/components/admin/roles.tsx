'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { Card, Pill, Skeleton } from '@/components/ui';
import { Button, Field, Modal, TextInput, useAction } from '@/components/form';

export function Roles() {
  const s = useSession(); const org = s.org!.id; const roles = useQuery({ queryKey: ['roles', org], queryFn: data.roles });
  const perms = useQuery({ queryKey: ['perms-all', org], queryFn: data.permissions }); const rp = useQuery({ queryKey: ['roleperms', org], queryFn: data.rolePermissions });
  const [open, setOpen] = useState<string | null>(null); const [add, setAdd] = useState(false);
  const toggle = useAction(({ role, code, on }: { role: string; code: string; on: boolean }) => (on ? data.revokePermission(role, code) : data.grantPermission(role, code)), 'Permissions updated');
  if (!roles.data || !perms.data || !rp.data) return <Skeleton className="h-48" />;
  const manage = s.can('users.manage');
  return (
    <>
      <div className="mb-3 flex items-center justify-between"><p className="text-sm text-muted">Roles are just groups of permissions. Change them here; nothing is fixed in the app.</p>{manage && <Button onClick={() => setAdd(true)}>New role</Button>}</div>
      <div className="grid gap-3">{roles.data.map((r) => {
        const have = new Set(rp.data!.filter((x) => x.role_id === r.id).map((x) => x.permission_code));
        return (
          <Card key={r.id}><button className="flex w-full items-start justify-between text-left" onClick={() => setOpen(open === r.id ? null : r.id)}><div><div className="font-semibold">{r.name} {r.is_system_admin && <Pill tone="warn">Administrator</Pill>}</div><div className="text-sm text-muted">{r.description}</div></div><span className="text-xs text-muted">{have.size} permissions</span></button>
            {open === r.id && <ul className="mt-3 grid gap-1 sm:grid-cols-2">{perms.data!.map((p) => { const on = have.has(p.code); return (
              <li key={p.code}><label className="flex items-start gap-2 rounded-xl p-2 text-sm hover:bg-alt"><input type="checkbox" className="mt-0.5 h-5 w-5 accent-[var(--primary)]" checked={on} disabled={!manage || toggle.isPending} onChange={() => toggle.mutate({ role: r.id, code: p.code, on })} /><span><span className="font-medium">{p.code}</span><br /><span className="text-xs text-muted">{p.description}</span></span></label></li>); })}</ul>}</Card>);
      })}</div>
      {add && <NewRole onClose={() => setAdd(false)} />}
    </>
  );
}
function NewRole({ onClose }: { onClose: () => void }) {
  const [f, setF] = useState({ name: '', description: '' }); const act = useAction(() => data.saveRole({ name: f.name.trim(), description: f.description || null }), 'Role created');
  return (
    <Modal title="New role" onClose={onClose}><div className="grid gap-3"><Field label="Name"><TextInput value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field><Field label="What is it for?"><TextInput value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field></div>
      <div className="mt-4 flex justify-end gap-2"><Button tone="quiet" onClick={onClose}>Cancel</Button><Button disabled={!f.name.trim() || act.isPending} onClick={() => act.mutate(undefined, { onSuccess: onClose })}>Create</Button></div></Modal>
  );
}
