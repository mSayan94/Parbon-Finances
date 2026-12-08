'use client';
import { PageTitle, Tabs } from '@/components/ui';
import { useSession } from '@/lib/session';
import { useTab } from '@/lib/queries';
import { Accounts } from '@/components/money/accounts';

// Advances, bank matching and journals are hidden from the menu by the treasurer's decision; their components stay in the repo.
const TABS = ['accounts'] as const;
export default function Money() {
  const s = useSession(); const [tab, setTab] = useTab<(typeof TABS)[number]>('accounts', TABS);
  return (
    <>
      <PageTitle title="Money" sub={s.year?.label} />
      <Tabs value={tab} onChange={setTab} items={[{ id: 'accounts', label: 'Accounts' }]} />
      {tab === 'accounts' && <Accounts />}
    </>
  );
}
