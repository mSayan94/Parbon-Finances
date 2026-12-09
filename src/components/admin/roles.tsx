'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { Card, Pill, Skeleton } from '@/components/ui';

export function Roles() {
  const s = useSession(); const org = s.org!.id; const roles = useQuery({ queryKey: ['roles', org], queryFn: data.roles });
  const perms = useQuery({ queryKey: ['perms-all', org], queryFn: data.permissions }); const rp = useQuery({ queryKey: ['roleperms', org], queryFn: data.rolePermissions });
  const [open, setOpen] = useState<string | null>(null);
  if (!roles.data || !perms.data || !rp.data) return <Skeleton className="h-48" />;
  return (
    <>
      <div className="mb-3 flex items-center justify-between"><p className="text-sm text-muted">These are the predefined roles. A person can hold several; give them from People. What each role may do is shown here for reference and is not edited.</p></div>
      <div className="grid gap-3">{roles.data.map((r) => {
        const have = new Set(rp.data!.filter((x) => x.role_id === r.id).map((x) => x.permission_code));
        return (
          <Card key={r.id}><button className="flex w-full items-start justify-between text-left" onClick={() => setOpen(open === r.id ? null : r.id)}><div><div className="font-semibold">{r.name} {r.is_system_admin && <Pill tone="warn">Administrator</Pill>}</div><div className="text-sm text-muted">{r.description}</div></div><span className="text-xs text-muted">{have.size} permissions</span></button>
            {open === r.id && <ul className="mt-3 grid gap-1 sm:grid-cols-2">{perms.data!.map((p) => { const on = have.has(p.code); return (
              <li key={p.code}><label className="flex items-start gap-2 rounded-xl p-2 text-sm hover:bg-alt"><input type="checkbox" className="mt-0.5 h-5 w-5 accent-[var(--primary)]" checked={on} disabled readOnly /><span><span className="font-medium">{p.code}</span><br /><span className="text-xs text-muted">{p.description}</span></span></label></li>); })}</ul>}</Card>);
      })}</div>
    </>
  );
}
