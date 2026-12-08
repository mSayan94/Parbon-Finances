'use client';
import { useTab } from '@/lib/queries';
import { t } from '@/lib/i18n';
import { PageTitle, Tabs } from '@/components/ui';
import { CLAIM_TABS, ClaimsPanel } from '@/components/claims-panel';

/** Kept so old links work; the same lists now live under Expenses. */
export default function Claims() {
  const [tab, setTab] = useTab<(typeof CLAIM_TABS)[number]>('reimbursements', CLAIM_TABS);
  return (
    <>
      <PageTitle title={t.claims.title} sub={t.claims.sub} />
      <Tabs value={tab} onChange={setTab} items={[{ id: 'reimbursements', label: t.claims.reimbursements }, { id: 'd2v', label: t.claims.d2v }]} />
      <ClaimsPanel tab={tab} />
    </>
  );
}
