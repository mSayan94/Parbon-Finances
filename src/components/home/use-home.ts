'use client';
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { useLookup } from '@/lib/queries';

export type Tone = 'bad' | 'warn' | 'info';
export interface Alert { id: string; tone: Tone; text: string; href: string }
export interface Attention { id: string; text: string; amount?: number; href: string; tone: Tone }
export interface Activity { id: string; kind: 'in' | 'out' | 'move'; title: string; sub: string; date: string; amount: number; status: string; href?: string }

/** Everything the Home dashboard reads, and the figures derived from it. Each query is only asked when the role may see it. */
export function useHome(active = true) {
  const s = useSession(); const y = s.year!.id; const org = s.org?.id;
  const full = s.can('money.read_all'); const rep = s.can('report.read'); const mine = s.canAny('expense.submit', 'donation.record', 'expense.approve');
  const key = (n: string) => [n, org, y];
  const q = <T,>(n: string, fn: () => Promise<T>, on: boolean) => useQuery({ queryKey: key(n), queryFn: fn, enabled: on && active, staleTime: 30_000 });
  const totals = q('totals', () => data.dashboardTotals(y), s.can('totals.read'));
  const flow = q('cashflow', () => data.cashFlow(y), rep);
  const payables = q('payables-report', () => data.payablesReport(y), full);
  const missing = q('missing', () => data.missingReceipts(y), full);
  const advances = q('advances', () => data.advances(y), full || mine);
  const unrec = q('unreconciled', () => data.unreconciled(), full);
  const events = q('event-summary', () => data.eventSummary(y), full || rep);
  const yoy = q('yoy', () => data.yearOnYear(), rep);
  const budget = q('budget-position', () => data.budgetPosition(y), full || rep);
  const exps = q('expenses', () => data.expenses(y), full || mine);
  const cls = q('classifications', () => data.classifications(), full || mine);
  const pledges = q('pledges', () => data.pledges(y), full);
  const sponsorships = q('sponsorship-status', () => data.sponsorshipStatus(y), full);
  const donations = q('donations', () => data.donations(y), full || s.can('donation.record'));   // without money.read_all the database returns only the person's own
  const sponsorPays = q('sponsor-payments', () => data.sponsorPayments(y), full);
  const expPays = q('expense-payments-recent', () => data.recentExpensePayments(y), full);
  const transfers = q('transfers', () => data.transfers(y), full);
  const flags = q('flags', () => data.flags(y), full);
  const donors = useLookup('donors'); const sponsors = useLookup('sponsors'); const accounts = useLookup('accounts'); const eventsL = useLookup('events');

  const derived = useMemo(() => {
    const f = totals.data?.fund ?? null;
    const collected = Number(f?.collected ?? 0), spent = Number(f?.spent ?? 0);
    const due = (payables.data ?? []).reduce((a, p) => a + Number(p.due), 0);
    const acc = totals.data?.accounts_all_time ?? [];
    const byType = new Map<string, number>();
    acc.forEach((a) => byType.set(a.type, (byType.get(a.type) ?? 0) + Number(a.balance)));
    const cash = acc.reduce((a, r) => a + Number(r.balance), 0);
    const pledgeDue = (pledges.data ?? []).reduce((a, p) => a + Math.max(0, Number(p.balance_due)), 0);
    const sponsorDue = (sponsorships.data ?? []).reduce((a, p) => a + Math.max(0, Number(p.outstanding)), 0);
    const open = (advances.data ?? []).filter((a) => Number(a.remaining) > 0);
    const threshold = typeof s.settings['alert.budget_pct'] === 'number' ? (s.settings['alert.budget_pct'] as number) : null;

    // Planned versus unplanned spend, from what was billed (not rejected, cancelled or draft).
    const live = (exps.data ?? []).filter((e) => !['rejected', 'cancelled', 'draft'].includes(e.status));
    const planned = new Map((cls.data ?? []).map((c) => [c.expense_id, c.is_planned]));
    let plannedSum = 0, unplannedSum = 0;
    live.forEach((e) => { if (planned.get(e.id) === false) unplannedSum += Number(e.bill_amount); else plannedSum += Number(e.bill_amount); });

    const alerts: Alert[] = [];
    if (threshold !== null) {
      const budgetTotal = Number(f?.budget_total ?? 0);
      if (budgetTotal > 0 && (spent / budgetTotal) * 100 >= threshold) alerts.push({ id: 'budget-all', tone: spent > budgetTotal ? 'bad' : 'warn', text: `The budget is ${Math.round((spent / budgetTotal) * 100)}% used.`, href: '/plan/?tab=budget' });
      (budget.data ?? []).forEach((b) => {
        const cap = Number(b.approved_budget); const used = Number(b.actual) + Number(b.committed);
        if (cap > 0 && (used / cap) * 100 >= threshold) alerts.push({ id: `b-${b.category_id}`, tone: used > cap ? 'bad' : 'warn', text: `${b.category} is ${Math.round((used / cap) * 100)}% of its budget.`, href: '/plan/?tab=budget' });
      });
    }
    (events.data ?? []).forEach((e) => {
      const cap = Number(e.allocated); if (threshold !== null && cap > 0 && ((Number(e.spent) + Number(e.committed)) / cap) * 100 >= threshold)
        alerts.push({ id: `ev-${e.event_id}`, tone: Number(e.spent) + Number(e.committed) > cap ? 'bad' : 'warn', text: `${e.event_name} has used ${Math.round(((Number(e.spent) + Number(e.committed)) / cap) * 100)}% of its allocation.`, href: '/reports/?tab=events' });
    });
    const fl = flags.data ?? [];
    const flagKinds = new Map<string, number>(); fl.forEach((x) => flagKinds.set(x.flag, (flagKinds.get(x.flag) ?? 0) + 1));
    flagKinds.forEach((n, k) => alerts.push({ id: `flag-${k}`, tone: 'warn', text: `${n} expense${n > 1 ? 's' : ''}: ${k.replace(/_/g, ' ')}.`, href: '/expenses/' }));
    if ((unrec.data ?? []).length > 0) alerts.push({ id: 'unrec', tone: 'info', text: `${(unrec.data ?? []).length} ledger entries are not matched to a bank statement.`, href: '/money/?tab=bank' });
    const cur = (yoy.data ?? []).find((r) => r.year_id === y);
    const prevRows = (yoy.data ?? []).filter((r) => cur && r.start_date < cur.start_date).sort((a, b) => b.start_date.localeCompare(a.start_date));
    const prev = prevRows[0];
    if (cur && prev && Number(prev.expenses) > 0 && spent > Number(prev.expenses)) alerts.push({ id: 'yoy', tone: 'info', text: `Spending is already above all of ${prev.year_label} (${Math.round((spent / Number(prev.expenses) - 1) * 100)}% more).`, href: '/reports/?tab=yoy' });

    const attention: Attention[] = [];
    if (s.can('expense.approve') && s.pending.length) attention.push({ id: 'appr', tone: 'warn', text: `${s.pending.length} expense${s.pending.length > 1 ? 's' : ''} waiting for your approval`, href: '/approvals/' });
    const pays = payables.data ?? [];
    if (pays.length) attention.push({ id: 'pay', tone: 'warn', text: `${pays.length} bill${pays.length > 1 ? 's' : ''} still to pay`, amount: due, href: '/expenses/' });
    const mr = missing.data ?? [];
    if (mr.length) attention.push({ id: 'mr', tone: 'bad', text: `${mr.length} payment${mr.length > 1 ? 's' : ''} without a bill`, amount: mr.reduce((a, r) => a + Number(r.paid), 0), href: '/expenses/' });
    if (open.length) attention.push({ id: 'adv', tone: 'info', text: `${open.length} advance${open.length > 1 ? 's' : ''} not settled`, amount: open.reduce((a, r) => a + Number(r.remaining), 0), href: '/money/?tab=advances' });
    if ((unrec.data ?? []).length) attention.push({ id: 'rec', tone: 'info', text: `${(unrec.data ?? []).length} entries to reconcile`, href: '/money/?tab=bank' });
    if (pledgeDue + sponsorDue > 0) attention.push({ id: 'out', tone: 'info', text: 'Promised money still to collect', amount: pledgeDue + sponsorDue, href: '/receipts/?tab=promises' });

    // One feed: money in, money out, and moves between accounts (a move is never income or spending).
    const sponsorOf = new Map((sponsorships.data ?? []).map((x) => [x.sponsorship_id, x.sponsor_id]));
    const pledgeDonor = new Map((pledges.data ?? []).map((x) => [x.pledge_id, x.donor_id]));
    const billOf = new Map((exps.data ?? []).map((e) => [e.id, e]));
    const feed: Activity[] = [
      ...(donations.data ?? []).map((d): Activity => ({ id: `d${d.id}`, kind: 'in', title: donors.name(d.pledges?.donor_id ?? pledgeDonor.get(d.pledge_id)) || d.doc_no, sub: `${d.doc_no}`, date: d.received_on, amount: Number(d.amount), status: d.status, href: '/receipts/' })),
      ...(sponsorPays.data ?? []).map((p): Activity => ({ id: `s${p.id}`, kind: 'in', title: sponsors.name(sponsorOf.get(p.sponsorship_id)) || p.doc_no, sub: p.doc_no, date: p.received_on, amount: Number(p.amount), status: p.status, href: '/receipts/?tab=sponsors' })),
      ...(expPays.data ?? []).map((p): Activity => ({ id: `e${p.id}`, kind: 'out', title: billOf.get(p.expense_id)?.description ?? 'Payment', sub: billOf.get(p.expense_id)?.doc_no ?? '', date: p.paid_on, amount: Number(p.amount), status: p.status, href: `/expenses/view/?id=${p.expense_id}` })),
      ...(transfers.data ?? []).map((t): Activity => ({ id: `t${t.id}`, kind: 'move', title: `${accounts.name(t.from_account_id)} → ${accounts.name(t.to_account_id)}`, sub: t.memo ?? '', date: t.transfer_date, amount: Number(t.amount), status: t.status, href: '/money/' })),
    ].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10);

    const expected = [
      ...(pledges.data ?? []).filter((p) => Number(p.balance_due) > 0).map((p) => ({ id: `p${p.pledge_id}`, name: donors.name(p.donor_id), kind: 'Promise', committed: Number(p.committed_amount), received: Number(p.received), outstanding: Number(p.balance_due) })),
      ...(sponsorships.data ?? []).filter((p) => Number(p.outstanding) > 0).map((p) => ({ id: `s${p.sponsorship_id}`, name: sponsors.name(p.sponsor_id), kind: 'Sponsor', committed: Number(p.committed_amount), received: Number(p.received), outstanding: Number(p.outstanding) })),
    ].sort((a, b) => b.outstanding - a.outstanding).slice(0, 5);
    return { f, expected, billed: plannedSum + unplannedSum, unreconciledCount: (unrec.data ?? []).length, collected, spent, net: collected - spent, due, cash, byType, pledgeDue, sponsorDue, plannedSum, unplannedSum, alerts, attention, feed, cur, prev, openAdv: open.length };
  }, [totals.data, payables.data, missing.data, advances.data, unrec.data, events.data, yoy.data, budget.data, exps.data, cls.data, pledges.data, sponsorships.data, donations.data, sponsorPays.data, expPays.data, transfers.data, flags.data, s.pending, s.settings, s, y, donors, sponsors, accounts]);

  const raw = { exps, cls, pledges, sponsorships, donations, sponsorPays, expPays, transfers, advances, payables, missing, unrec, flags };
  return { s, totals, flow, events, budget, yoy, eventsL, accounts, raw, ...derived, full, rep };
}
