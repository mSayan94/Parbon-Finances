import type { Activity, FinanceEvent, Holder, Kind, Task } from './data/home';

const rupees = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});
const fractional = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
export const money = (paise: number) => (paise % 100 ? fractional : rupees).format(paise / 100);
export function parseAmount(value: string) {
  const [whole = '', part = ''] = value.split('.');
  const amount = Number(whole + part.padEnd(2, '0'));
  if (!/^\d+(\.\d{1,2})?$/.test(value) || !Number.isSafeInteger(amount) || amount <= 0)
    throw new Error('Enter a positive amount with up to two decimal places.');
  return amount;
}
export const today = () =>
  new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: 'Asia/Kolkata',
  }).format(new Date());
export const dateLabel = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
export function selectEvent(events: FinanceEvent[], id?: string) {
  return events.find((e) => e.event_id === id) ?? events.find((e) => e.status === 'active') ?? events[0];
}
export function totals(activity: Activity[]) {
  const sums: Record<Kind, number> = { donation: 0, sponsorship: 0, expense: 0 };
  for (const row of activity) sums[row.activity_kind] += row.signed_amount_paise;
  return sums;
}
export const cashFor = (holders: Holder[], role: Holder['holder_role']) =>
  holders.reduce((n, h) => n + (h.holder_role === role ? h.custody_paise : 0), 0);
export function taskGroup(t: Task) {
  if (t.item_kind === 'claim_awaiting_settlement') return 'Pending reimbursements';
  if (t.item_kind.startsWith('unverified_')) return 'Pending verifications';
  if (t.item_kind.startsWith('budget_exception_')) return 'Budget exceptions';
  return 'Evidence exceptions';
}
export const roles = {
  treasurer_admin: 'Treasurer / Admin',
  volunteer: 'Volunteer',
  member_auditor: 'Member / Auditor',
};
export const labels = { donation: 'Donation', sponsorship: 'Sponsorship', expense: 'Expense' };
