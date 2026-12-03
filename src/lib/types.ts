export interface Org { id: string; name: string; slug: string }
export interface Year { id: string; label: string; start_date: string; end_date: string; status: 'open' | 'closed' }
export interface Totals {
  fund: { opening: number; committed: number; collected: number; pending: number; budget_total: number; spent: number; budget_remaining: number; closing: number } | null;
  accounts_all_time: { account_id: string; name: string; type: string; balance: number }[];
  accounts_year: unknown[];
  by_category: { category_id: string; name: string; color: string | null; committed: number; received: number }[];
  budget: { category: string; category_id?: string; budget_amount?: number; budget?: number; approved?: number; actual?: number; spent?: number }[];
}
export interface CashFlowRow { month: string; received: number; paid: number; net: number; closing: number }
export interface PendingWork { kind: string; subject_id: string }
export type Settings = Record<string, unknown>;

/** Another user whose screens an admin is previewing. Only their permissions are applied; nothing is written. */
export interface ViewAs { userId: string; name: string; email: string | null; roles: string[]; perms: string[] }
