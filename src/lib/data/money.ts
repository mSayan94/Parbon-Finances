import { supabase, ok } from '../supabase';

export interface Balance { account_id: string; name: string; type: string; balance: number; is_active: boolean }
export interface Transfer { id: string; from_account_id: string; to_account_id: string; amount: number; transfer_date: string; memo: string | null; status: string; reversed_reason: string | null }
export interface AdvanceStatus { advance_id: string; holder_id: string; event_id: string | null; issued: number; spent: number; returned: number; remaining: number; status: string }
export interface Statement { statement_id: string; account_id: string; period_start: string; period_end: string; status: string; lines: number; matched: number; ignored: number; duplicates: number; unmatched: number }
export interface StatementLine { id: string; line_date: string; description: string; reference: string | null; amount: number; is_duplicate: boolean; ignored: boolean }
export interface LedgerEntry { ledger_entry_id: string; account_id: string; entry_date: string; direction: 'in' | 'out'; amount: number; source_type: string; memo: string | null }
export interface Journal { id: string; entry_no: string; entry_date: string; memo: string | null; source_type: string; reverses_id: string | null; posted_at: string }
export interface JournalLine { entry_id: string; ledger_account_id: string; debit: number; credit: number; memo: string | null }
export interface ImportLine { date: string; description: string; reference?: string; amount: number }

export const money = {
  async balances() { return ok(await supabase.from('v_account_balances').select('*').order('sort_order')) as unknown as Balance[]; },
  async transfers(yearId: string) { return ok(await supabase.from('account_transfers').select('*').eq('year_id', yearId).order('transfer_date', { ascending: false })) as unknown as Transfer[]; },
  async transfer(a: { from: string; to: string; amount: number; date: string; memo?: string }) {
    return ok(await supabase.rpc('transfer_funds', { p_from: a.from, p_to: a.to, p_amount: a.amount, p_date: a.date, p_memo: a.memo || null })) as string;
  },
  async reverseTransfer(id: string, reason: string) { ok(await supabase.rpc('reverse_transfer', { p_id: id, p_reason: reason })); },
  async advances(yearId: string) { return ok(await supabase.from('v_advance_status').select('*').eq('year_id', yearId)) as unknown as AdvanceStatus[]; },
  async issueAdvance(a: { holder: string; amount: number; account: string; date: string; event?: string | null; purpose?: string }) {
    return ok(await supabase.rpc('issue_advance', { p_holder: a.holder, p_amount: a.amount, p_account: a.account, p_date: a.date, p_event: a.event || null, p_purpose: a.purpose || null })) as string;
  },
  async settleAdvance(a: { advance: string; date: string; spent: number; category?: string | null; returned: number; returnAccount?: string | null; notes?: string }) {
    return ok(await supabase.rpc('settle_advance', { p_advance: a.advance, p_date: a.date, p_spent: a.spent, p_category: a.category || null, p_returned: a.returned,
      p_return_account: a.returnAccount || null, p_notes: a.notes || null })) as string;
  },
  async statements() { return ok(await supabase.from('v_reconciliation_status').select('*').order('period_end', { ascending: false })) as unknown as Statement[]; },
  async statementLines(statementId: string) {
    const [lines, matches] = await Promise.all([
      supabase.from('bank_statement_lines').select('id,line_date,description,reference,amount,is_duplicate,ignored').eq('statement_id', statementId).order('line_date'),
      supabase.from('reconciliation_matches').select('line_id,ledger_entry_id,method').is('unmatched_at', null),
    ]);
    return { lines: ok(lines) as unknown as StatementLine[], matches: ok(matches) as unknown as { line_id: string; ledger_entry_id: string; method: string }[] };
  },
  async unreconciled() { return ok(await supabase.from('v_unreconciled_entries').select('*').order('entry_date')) as unknown as LedgerEntry[]; },
  async importStatement(a: { account: string; start: string; end: string; opening: number; closing: number; lines: ImportLine[]; fileName?: string }) {
    return ok(await supabase.rpc('import_bank_statement', { p_account: a.account, p_start: a.start, p_end: a.end, p_opening: a.opening, p_closing: a.closing, p_lines: a.lines, p_file_name: a.fileName || null })) as string;
  },
  async suggestMatches(statement: string) { return ok(await supabase.rpc('suggest_matches', { p_statement: statement })) as { line_id: string; ledger_entry_id: string; date_gap: number }[]; },
  async autoMatch(statement: string) { return ok(await supabase.rpc('auto_match', { p_statement: statement })) as number; },
  async matchLine(line: string, entry: string) { ok(await supabase.rpc('match_line', { p_line: line, p_entry: entry, p_method: 'manual' })); },
  async unmatchLine(line: string, reason: string) { ok(await supabase.rpc('unmatch_line', { p_line: line, p_reason: reason })); },
  async ignoreLine(line: string, reason: string) { ok(await supabase.rpc('ignore_line', { p_line: line, p_reason: reason })); },
  async finishReconciliation(statement: string) { ok(await supabase.rpc('finish_reconciliation', { p_statement: statement })); },
  async journals(yearId: string) {
    const entries = ok(await supabase.from('journal_entries').select('id,entry_no,entry_date,memo,source_type,reverses_id,posted_at').eq('year_id', yearId).order('posted_at', { ascending: false }).limit(200)) as unknown as Journal[];
    const ids = entries.map((e) => e.id);
    const lines = ids.length ? (ok(await supabase.from('journal_lines').select('entry_id,ledger_account_id,debit,credit,memo').in('entry_id', ids)) as unknown as JournalLine[]) : [];
    return { entries, lines };
  },
  async postJournal(a: { date: string; memo: string; lines: { account_code: string; debit?: number; credit?: number; memo?: string }[]; key: string }) {
    return ok(await supabase.rpc('post_journal', { p_date: a.date, p_memo: a.memo, p_lines: a.lines, p_idempotency_key: a.key })) as string;
  },
  async reverseJournal(id: string, reason: string) { return ok(await supabase.rpc('reverse_journal', { p_entry_id: id, p_reason: reason })) as string; },
};
