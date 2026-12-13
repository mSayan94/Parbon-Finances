'use client';
import { PageTitle, Tabs } from '@/components/ui';
import { useSession } from '@/lib/session';
import { useTab } from '@/lib/queries';
import { Budget } from '@/components/plan/budget';
import { Events } from '@/components/plan/events';
import { Funds } from '@/components/plan/funds';
import { Years } from '@/components/plan/years';

const TABS = ['budget', 'events', 'funds', 'year'] as const;
export default function Plan() {
  const s = useSession(); const [tab, setTab] = useTab<(typeof TABS)[number]>('budget', TABS);
  return (
    <>
      <PageTitle title="Budget" sub={s.year?.label} />
      <Tabs value={tab} onChange={setTab} items={[{ id: 'budget', label: 'Budget' }, { id: 'events', label: 'Events' }, { id: 'funds', label: 'Funds' }, { id: 'year', label: 'Year' }]} />
      {tab === 'budget' && <Budget />}{tab === 'events' && <Events />}{tab === 'funds' && <Funds />}{tab === 'year' && <Years />}
    </>
  );
}
