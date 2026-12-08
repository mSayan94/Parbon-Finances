'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Eye } from 'lucide-react';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { personaOfPerms } from '@/lib/persona';
import { t } from '@/lib/i18n';
import { Card, CardTitle } from './ui';

/** Always on screen while previewing another user, so nobody forgets which view they are in. */
export function ViewAsBanner() {
  const s = useSession();
  if (!s.viewAs) return null;
  return (
    <div role="status" className="sticky top-0 z-30 flex h-8 items-center justify-between gap-2 bg-warn px-3 text-sm font-semibold text-white">
      <span className="flex min-w-0 items-center gap-1.5"><Eye size={15} className="shrink-0" aria-hidden /><span className="truncate">Viewing as {s.viewAs.name} ({t.committee.personaLabels[personaOfPerms(s.viewAs.perms)]}) · read only</span></span>
      <button onClick={s.stopViewAs} className="shrink-0 rounded-lg bg-white/25 px-2.5 py-0.5">Exit</button>
    </div>
  );
}

/** For admins: pick a person and see the app as their roles allow. Nothing is written while it is on. */
export function ViewAsPicker() {
  const s = useSession(); const [q, setQ] = useState('');
  const list = useQuery({ queryKey: ['view-as', s.org?.id], queryFn: data.viewAsCandidates, enabled: s.canViewAs, staleTime: 60_000 });
  if (!s.canViewAs) return null;
  const rows = (list.data ?? []).filter((c) => c.userId !== s.session?.user.id && c.status === 'active'
    && (!q.trim() || `${c.name} ${c.email ?? ''} ${t.committee.personaLabels[personaOfPerms(c.perms)]} ${c.roles.join(' ')}`.toLowerCase().includes(q.trim().toLowerCase())));
  return (
    <Card className="mt-3">
      <CardTitle>View as another user</CardTitle>
      <p className="mb-2 text-xs text-muted">See the screens and buttons that person gets. You stay signed in as yourself, so this is read only: nothing can be saved. To try a role end to end, sign in as that user.</p>
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people or roles" aria-label="Search people or roles"
        className="mb-2 w-full rounded-2xl border border-line bg-surface px-3 py-2 text-[16px] outline-none focus:border-primary" />
      {list.isPending ? <p className="text-sm text-muted">Loading…</p> : rows.length === 0 ? <p className="text-sm text-muted">No one else to view as.</p> : (
        <ul className="divide-y divide-line">{rows.map((c) => (
          <li key={c.userId} className="flex items-center justify-between gap-2 py-2">
            <div className="min-w-0"><div className="truncate text-sm font-medium">{c.name}</div><div className="truncate text-xs text-muted">{t.committee.personaLabels[personaOfPerms(c.perms)]}{c.email ? ` · ${c.email}` : ''}</div></div>
            <button onClick={() => s.startViewAs({ userId: c.userId, name: c.name, email: c.email, roles: c.roles, perms: c.perms })}
              aria-label={`View as ${c.name}`} className="shrink-0 rounded-xl bg-primary px-3 py-1.5 text-sm font-semibold text-onprimary">View as</button>
          </li>))}</ul>)}
    </Card>
  );
}
