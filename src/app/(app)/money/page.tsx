'use client';
import { PageTitle, Tabs } from '@/components/ui';
import { useSession } from '@/lib/session';
import { useTab } from '@/lib/queries';
import { Accounts } from '@/components/money/accounts';
import { Advances } from '@/components/money/advances';
import { Reconcile } from '@/components/money/reconcile';
import { Journal } from '@/components/money/journal';

const TABS = ['accounts', 'advances', 'bank', 'journal'] as const;
export default function Money() {
  const s = useSession(); const [tab, setTab] = useTab<(typeof TABS)[number]>('accounts', TABS);
  return (
    <>
      <PageTitle title="Money" sub={s.year?.label} />
      <Tabs value={tab} onChange={setTab} items={[{ id: 'accounts', label: 'Accounts' }, { id: 'advances', label: 'Advances' }, { id: 'bank', label: 'Bank reconciliation' }, { id: 'journal', label: 'Journal' }]} />
      {tab === 'accounts' && <Accounts />}{tab === 'advances' && <Advances />}{tab === 'bank' && <Reconcile />}{tab === 'journal' && <Journal />}
    </>
  );
}
