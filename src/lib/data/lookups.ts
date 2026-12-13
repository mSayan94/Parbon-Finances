import { supabase, ok } from '../supabase';

export interface Lookup { id: string; name: string; is_active: boolean; sort_order?: number }
export interface Category extends Lookup { event_id: string | null; parent_id: string | null; is_misc: boolean }
export interface Mode extends Lookup { default_account_id: string | null; requires_proof: boolean; requires_txn_ref: boolean }
export interface Account extends Lookup { type: 'bank' | 'cash' | 'pass_through' }
export interface Donor { id: string; full_name: string; block: string | null; flat: string | null; phone: string | null; email: string | null; donor_category_id: string | null; is_active: boolean }
export interface Sponsor { id: string; name: string; contact_name: string | null; phone: string | null; email: string | null; notes: string | null; is_active: boolean }
export interface Vendor { id: string; name: string; phone: string | null; is_active: boolean }
export interface EventRow { id: string; year_id: string; name: string; description: string | null; starts_on: string | null; ends_on: string | null; status: string; budget_finalised_at?: string | null }
export interface Fund { id: string; name: string; kind: 'unrestricted' | 'restricted' | 'contingency'; restricted_event_id: string | null; is_active: boolean }
export interface LedgerAccount { id: string; code: string; name: string; type: string; is_active: boolean }

/** Admin-managed lists. Every list can be edited by people with lookups.manage; none is hard-coded. */
export const LOOKUP_TABLES = ['payment_modes', 'accounts', 'donor_categories', 'payment_stages', 'funded_by_types', 'proof_kinds', 'sponsorship_packages'] as const;
export type LookupTable = (typeof LOOKUP_TABLES)[number];

const sel = async <T>(table: string, cols = '*', order = 'name') =>
  ok(await supabase.from(table).select(cols).order(order)) as unknown as T[];

export const lookups = {
  modes: () => sel<Mode>('payment_modes', 'id,name,is_active,sort_order,default_account_id,requires_proof,requires_txn_ref', 'sort_order'),
  accounts: () => sel<Account>('accounts', 'id,name,type,is_active,sort_order', 'sort_order'),
  expenseCategories: () => sel<Category>('expense_categories', 'id,name,is_active,sort_order,event_id,parent_id,is_misc', 'sort_order'),
  donorCategories: () => sel<Lookup & { color: string | null }>('donor_categories', 'id,name,color,is_active,sort_order', 'sort_order'),
  stages: () => sel<Lookup>('payment_stages', 'id,name,is_active,sort_order', 'sort_order'),
  fundedBy: () => sel<Lookup & { is_donor_funded: boolean }>('funded_by_types', 'id,name,is_donor_funded,is_active,sort_order', 'sort_order'),
  proofKinds: () => sel<Lookup>('proof_kinds', 'id,name,is_active,sort_order', 'sort_order'),
  packages: () => sel<Lookup & { default_amount: number | null; benefits: string | null }>('sponsorship_packages', 'id,name,default_amount,benefits,is_active,sort_order', 'sort_order'),
  donors: () => sel<Donor>('donors', 'id,full_name,block,flat,phone,email,donor_category_id,is_active', 'full_name'),
  sponsors: () => sel<Sponsor>('sponsors', 'id,name,contact_name,phone,email,notes,is_active', 'name'),
  vendors: () => sel<Vendor>('vendors', 'id,name,phone,is_active', 'name'),
  events: () => sel<EventRow>('events', 'id,year_id,name,description,starts_on,ends_on,status,budget_finalised_at', 'starts_on'),
  funds: () => sel<Fund>('funds', 'id,name,kind,restricted_event_id,is_active', 'name'),
  ledgerAccounts: () => sel<LedgerAccount>('ledger_accounts', 'id,code,name,type,is_active', 'code'),
  members: async () => ok(await supabase.from('profiles').select('id,full_name,email').order('full_name')) as unknown as { id: string; full_name: string; email: string | null }[],

  /** The admin lists (categories of an event live in its budget). */
  async adminList(table: LookupTable) { const q = supabase.from(table).select('*'); return ok(await q.order('sort_order')) as unknown as Record<string, unknown>[]; },

  /** Generic add/edit for the simple admin lists (RLS checks the permission). */
  async saveLookup(table: LookupTable, row: Record<string, unknown>) {
    const q = row.id ? supabase.from(table).update(row).eq('id', row.id as string) : supabase.from(table).insert(row);
    ok(await q);
  },
  async saveDonor(row: Partial<Donor> & { full_name: string }) {
    const { id, ...rest } = row;
    return ok(await (id ? supabase.from('donors').update(rest).eq('id', id) : supabase.from('donors').insert(rest).select('id').single())) as unknown as { id: string } | null;
  },
  async saveSponsor(row: Partial<Sponsor> & { name: string }) {
    const { id, ...rest } = row;
    return ok(await (id ? supabase.from('sponsors').update(rest).eq('id', id) : supabase.from('sponsors').insert(rest).select('id').single())) as unknown as { id: string } | null;
  },
  async saveVendor(row: Partial<Vendor> & { name: string }) {
    const { id, ...rest } = row;
    return ok(await (id ? supabase.from('vendors').update(rest).eq('id', id) : supabase.from('vendors').insert(rest).select('id').single())) as unknown as { id: string } | null;
  },
};
