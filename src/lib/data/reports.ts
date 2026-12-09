import { supabase, ok } from '../supabase';

export interface EventSummary { event_id: string; event_name: string; allocated: number; sponsorship_received: number; spent: number; committed: number }
export interface PayableRow { expense_id: string; doc_no: string; vendor: string; description: string; bill_date: string; bill_amount: number; paid: number; due: number }
export interface RestrictedFund { fund_id: string; name: string; received: number; allocated: number; spent: number; balance: number }
export interface Yoy { year_id: string; year_label: string; start_date: string; donations: number; sponsorships: number; income: number; expenses: number; surplus: number }
export interface IeRow { code: string; name: string; type: string; amount: number }
export interface BsRow { section: string; code: string; name: string; amount: number }
export interface TbRow { code: string; name: string; type: string; debit_total: number; credit_total: number; net_debit: number }
export interface IntegrityRow { check_code: string; subject: string | null; ok: boolean }

export type ReportRow = Record<string, string | number | null>;

export const reports = {
  async reportData(code: string, yearId: string, eventId?: string | null) { return (ok(await supabase.rpc('report_data', { p_code: code, p_year_id: yearId, p_event_id: eventId ?? null })) ?? []) as ReportRow[]; },
  async eventSummary(yearId: string) { return ok(await supabase.from('v_event_summary').select('*').eq('year_id', yearId)) as unknown as EventSummary[]; },
  async payablesReport(yearId: string) { return ok(await supabase.from('v_payables').select('*').eq('year_id', yearId).gt('due', 0).order('bill_date')) as unknown as PayableRow[]; },
  async restricted() { return ok(await supabase.from('v_restricted_funds').select('*')) as unknown as RestrictedFund[]; },
  async yearOnYear() { return ok(await supabase.rpc('year_on_year')) as Yoy[]; },
  async incomeExpenditure(yearId: string) { return ok(await supabase.rpc('income_expenditure', { p_year_id: yearId })) as IeRow[]; },
  async balanceSheet(asOf: string) { return ok(await supabase.rpc('balance_sheet', { p_as_of: asOf })) as BsRow[]; },
  async trialBalance() { return ok(await supabase.from('v_trial_balance').select('*')) as unknown as TbRow[]; },
  async booksIntegrity() { return ok(await supabase.from('v_books_integrity').select('check_code,subject,ok')) as unknown as IntegrityRow[]; },
  async today() { return ok(await supabase.from('v_today').select('*').maybeSingle()) as unknown as { today: string } | null; },
};
