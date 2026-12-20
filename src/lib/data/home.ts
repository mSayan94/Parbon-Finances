import { ok, supabase } from '../supabase';

export type Role = 'treasurer_admin' | 'volunteer' | 'member_auditor';
export type Profile = { user_id: string; role: Role; display_name: string };
export type FinanceEvent = {
  event_id: string;
  year_number: number;
  event_name: string;
  status: 'active' | 'closed' | 'draft';
  // Set by database/022 when the Treasurer finalises the budget.
  budget_locked_at?: string | null;
  copied_from_event_id?: string | null;
  starts_on?: string | null;
};
export type Balance = {
  bank_paise: number;
  cash_paise: number;
  available_to_spend_paise: number;
  total_committee_funds_paise: number;
};
export type Holder = {
  holder_user_id: string;
  holder_role: Role;
  holder_name: string;
  custody_paise: number;
};
export type Kind = 'donation' | 'sponsorship' | 'expense';
export type Activity = {
  activity_kind: Kind;
  occurred_on: string;
  source_id: string;
  signed_amount_paise: number;
  entry_kind: string;
  counterparty_name: string;
  child_category_name: string | null;
  payment_method: string;
  funding_class: string;
};
export type Task = {
  item_kind: string;
  entity_id: string;
  amount_paise: number;
  detail: string;
  item_date: string | null;
};
export type Claim = {
  claim_id: string;
  status: 'submitted' | 'returned' | 'settled' | 'rejected';
  vendor_name: string;
  bill_date: string;
  claimed_amount_paise: number;
  settled_amount_paise: number | null;
  last_decision_reason: string | null;
};
export type Budget = {
  parent_category_id: string;
  child_category_id: string;
  parent_name: string;
  child_name: string;
  allocation_paise: number | null;
  actual_paise: number;
  is_over_budget: boolean;
  is_unbudgeted: boolean;
};
export type Contact = { contact_id: string; display_name: string };
export type PromiseBalance = { promise_id: string; party: string; open_paise: number; promised_on: string };
export type User = { user_id: string; display_name: string; role: Role; is_active: boolean };

// Stable ordering and ranges prevent PostgREST's row cap from silently truncating totals.
export async function rows<T>(
  view: string,
  fields: string,
  order: string,
  filters: Record<string, string | boolean> = {},
  desc = false,
) {
  const all: T[] = [];
  const size = 500;
  for (;;) {
    let query = supabase.from(view).select(fields, { count: 'exact' }).match(filters);
    for (const column of order.split(',')) query = query.order(column, { ascending: !desc });
    const result = await query.range(all.length, all.length + size - 1);
    const batch = ok(result) as T[];
    all.push(...batch);
    if (
      !batch.length ||
      all.length >= (result.count ?? Infinity) ||
      (result.count === null && batch.length < size)
    )
      return all;
  }
}
export const core = {
  async me() {
    return ok(
      await supabase.from('v_me').select('user_id,role,display_name').maybeSingle(),
    ) as Profile | null;
  },
  events: () =>
    rows<FinanceEvent>(
      'v_events_by_year',
      'event_id,year_number,event_name,status,budget_locked_at,copied_from_event_id,starts_on',
      'year_number,activated_at,event_id',
      {},
      true,
    ),
  async balances() {
    return ok(await supabase.from('v_committee_balances').select('*').single()) as Balance;
  },
  holders: () =>
    rows<Holder>(
      'v_cash_by_holder',
      'holder_user_id,holder_name,holder_role,custody_paise',
      'holder_name,holder_user_id',
    ),
  contacts: () =>
    rows<Contact>('v_contacts', 'contact_id,display_name', 'display_name,contact_id', { is_active: true }),
  users: () => rows<User>('v_app_users', 'user_id,display_name,role,is_active', 'display_name,user_id'),
  promises: (event_id: string, sponsor: boolean) =>
    rows<PromiseBalance>(
      sponsor ? 'v_sponsorship_promise_balances' : 'v_donation_promise_balances',
      `promise_id,open_paise,promised_on,party:${sponsor ? 'sponsor_contact_id' : 'donor_contact_id'}`,
      'promised_on,promise_id',
      { event_id },
    ),
  budget: (event_id: string) =>
    rows<Budget>(
      'v_budget_vs_actual',
      'parent_category_id,child_category_id,parent_name,child_name,allocation_paise,actual_paise,is_over_budget,is_unbudgeted',
      'parent_name,child_name,child_category_id',
      { event_id },
    ),
  async eventData(event_id: string, me: Profile) {
    const [activity, tasks, claims, history] = await Promise.all([
      rows<Activity>(
        'v_posted_event_activity',
        'activity_kind,source_id,occurred_on,signed_amount_paise,counterparty_name,child_category_name,payment_method,funding_class,entry_kind',
        'occurred_on,activity_kind,source_id',
        { event_id },
        true,
      ),
      me.role === 'treasurer_admin'
        ? rows<Task>(
            'v_treasurer_action_queue',
            'item_kind,entity_id,amount_paise,detail,item_date',
            'since,item_kind,entity_id',
            { event_id },
          )
        : [],
      me.role === 'volunteer'
        ? rows<Claim>(
            'v_reimbursement_requests',
            'claim_id,status,vendor_name,bill_date,claimed_amount_paise,settled_amount_paise,last_decision_reason',
            'updated_at,claim_id',
            { event_id, submitted_by_user_id: me.user_id },
            true,
          )
        : [],
      me.role === 'volunteer'
        ? rows<{ entity_id: string }>('v_change_history', 'entity_id', 'id', { actor_user_id: me.user_id })
        : [],
    ]);
    // History is actor-scoped but has no event column. Intersect it with posted records for this event.
    const mine = new Set(history.map((h) => h.entity_id));
    return { activity, tasks, claims, personal: activity.filter((row) => mine.has(row.source_id)) };
  },
};
export type Snapshot = Awaited<ReturnType<typeof core.eventData>>;
