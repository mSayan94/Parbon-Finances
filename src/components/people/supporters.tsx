'use client';
import { useState } from 'react';
import { useSession } from '@/lib/session';
import { Card, Tabs } from '@/components/ui';
import { AddMenu } from '@/components/add-menu';
import { DonorDirectory, EntityList } from '@/components/directory';

/** The master list of everyone who gives to the fund: donors and sponsors, one place to find, add and edit them. */
export function Supporters() {
  const s = useSession(); const [view, setView] = useState<'donors' | 'sponsors'>('donors'); const [adding, setAdding] = useState<null | 'donors' | 'sponsors'>(null);
  const canDonors = s.can('donor.read'); const canSponsors = s.canAny('sponsorship.record', 'money.read_all');
  const items = [
    ...(s.can('donor.write') ? [{ label: 'Add donor', hint: 'Someone who gives to the fund', onSelect: () => { setView('donors'); setAdding('donors'); } }] : []),
    ...(s.can('sponsorship.record') ? [{ label: 'Add sponsor', hint: 'A business or person who sponsors an event', onSelect: () => { setView('sponsors'); setAdding('sponsors'); } }] : []),
  ];
  const views = [...(canDonors ? [{ id: 'donors' as const, label: 'Donors' }] : []), ...(canSponsors ? [{ id: 'sponsors' as const, label: 'Sponsors' }] : [])];
  const current = views.some((v) => v.id === view) ? view : views[0]?.id;
  return (
    <>
      <div className="mb-3 flex items-start justify-between gap-3"><div><h2 className="text-base font-semibold">Supporters directory</h2><p className="text-xs text-muted">Donors and sponsors in one place</p></div><AddMenu label="Add" items={items} /></div>
      {views.length > 1 && <Tabs value={current!} onChange={setView} items={views} />}
      <Card className="!p-3">{current === 'sponsors' ? <EntityList kind="sponsor" adding={adding === 'sponsors'} onAddDone={() => setAdding(null)} /> : <DonorDirectory adding={adding === 'donors'} onAddDone={() => setAdding(null)} />}</Card>
    </>
  );
}
