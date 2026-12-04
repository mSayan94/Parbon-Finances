'use client';
import { useSession } from '@/lib/session';
import { useFinance } from './finance';
import { Icon, Sheet } from './m3';

/** Plain-English cheat sheet. The figures are the organisation's own. */
export function Guide({ open, onClose }: { open: boolean; onClose: () => void }) {
  const s = useSession(); const f = useFinance(); const m = s.money;
  const cards = [
    { h: '1. Actual money', b: `${m.full(f.cash)} is what is really in your bank and cash accounts right now. Promises that have not arrived are kept separate until the money is in.` },
    { h: '2. Event budgets', b: 'A budget is a plan for how much each event may spend. It is not money in a bank. Check "Events & Funds" to see how much of each plan is used.' },
    { h: '3. Promises and bills', b: `${m.full(f.pledgeDue + f.sponsorDue)} is promised but still to come in. ${m.full(f.due)} is owed to vendors and still to pay.` },
    { h: '4. Cash advances', b: 'A volunteer can be handed cash upfront by the treasurer so nobody pays from their own pocket. Log each bill against it and return what is left.' },
  ];
  return (
    <Sheet open={open} onClose={onClose} title="How Nidhi works">
      <div className="grid gap-3 text-xs leading-relaxed">
        <div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-full bg-scont text-onscont"><Icon name="lightbulb" filled /></span>
          <div><h3 className="text-base font-medium">How {s.orgName || 'Nidhi'} tracks its money</h3><p className="text-muted">Simple rules for anyone who is not an accountant</p></div></div>
        {cards.map((c) => <div key={c.h} className="rounded-2xl border border-line bg-surface p-3.5"><div className="font-semibold">{c.h}</div><p className="mt-0.5 text-muted">{c.b}</p></div>)}
        <button type="button" onClick={onClose} className="m3-state inline-flex h-11 items-center justify-self-end rounded-ctl bg-primary px-5 text-xs font-medium text-onprimary">Got it</button>
      </div>
    </Sheet>
  );
}
