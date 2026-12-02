'use client';
import { useQuery } from '@tanstack/react-query';
import { PageTitle, Tabs } from '@/components/ui';
import { useSession } from '@/lib/session';
import { data } from '@/lib/data';
import { useTab } from '@/lib/queries';
import { Members } from '@/components/admin/members';
import { Roles } from '@/components/admin/roles';
import { Lists } from '@/components/admin/lists';
import { SettingsEditor } from '@/components/admin/settings';
import { Rules } from '@/components/admin/rules';
import { OrgProfile, Platform } from '@/components/admin/org';
import { Audit } from '@/components/admin/audit';

const TABS = ['members', 'roles', 'lists', 'settings', 'rules', 'org', 'audit'] as const;
export default function Admin() {
  const s = useSession(); const [tab, setTab] = useTab<(typeof TABS)[number]>('members', TABS);
  const pa = useQuery({ queryKey: ['platformadmin', s.session?.user.id], queryFn: () => data.isPlatformAdmin(s.session!.user.id) });
  const items = [
    s.canAny('users.manage') && { id: 'members' as const, label: 'People' }, s.can('users.manage') && { id: 'roles' as const, label: 'Roles' },
    s.canAny('lookups.manage', 'event.manage', 'sponsorship.record') && { id: 'lists' as const, label: 'Lists' }, s.canAny('settings.manage') && { id: 'settings' as const, label: 'Settings' },
    s.canAny('policy.manage') && { id: 'rules' as const, label: 'Approval rules' }, { id: 'org' as const, label: 'Organisation' }, s.can('audit.read') && { id: 'audit' as const, label: 'Audit log' },
  ].filter(Boolean) as { id: (typeof TABS)[number]; label: string }[];
  const cur = items.some((i) => i.id === tab) ? tab : items[0]?.id ?? 'org';
  return (
    <>
      <PageTitle title="Admin" sub={s.orgName} />
      <Tabs value={cur} onChange={setTab} items={items} />
      {cur === 'members' && <Members />}{cur === 'roles' && <Roles />}{cur === 'lists' && <Lists />}{cur === 'settings' && <SettingsEditor />}{cur === 'rules' && <Rules />}
      {cur === 'org' && <div className="grid gap-4"><OrgProfile />{pa.data && <Platform />}</div>}{cur === 'audit' && <Audit />}
    </>
  );
}
