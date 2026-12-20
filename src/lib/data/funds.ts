import { parseAmount } from '../finance';
import { ok, supabase } from '../supabase';
import { retryable, uploadProof } from './entries';
import { rows } from './home';

export type TransferKind = 'cash_handover' | 'upi_handover' | 'bank_deposit';
export type TransferStatus = 'pending' | 'posted' | 'rejected';
export type Transfer = {
  transfer_id: string;
  event_id: string;
  transfer_on: string;
  transfer_kind: TransferKind;
  amount_paise: number;
  status: TransferStatus;
  from_holder_user_id: string;
  from_holder_name: string;
  to_holder_user_id: string | null;
  to_holder_name: string | null;
  payment_reference: string | null;
  decision_reason: string | null;
  created_at: string;
  verified_at: string | null;
  verified_by_name: string | null;
  entry_kind: 'original' | 'reversal' | 'replacement';
  file_count: number;
};
// A volunteer learns only whether they hold cash (custody_paise is null); a Treasurer sees their own amount.
export type Custody = {
  holder_user_id: string;
  custody_paise: number | null;
  has_pending_expenses: boolean;
  has_cash: boolean;
};
export type TransferFile = { id: string; file_kind: string; filename: string };

const fields =
  'transfer_id,event_id,transfer_on,transfer_kind,amount_paise,status,from_holder_user_id,from_holder_name,to_holder_user_id,to_holder_name,payment_reference,decision_reason,created_at,verified_at,verified_by_name,entry_kind,file_count';

export const transferLabel = (k: TransferKind) =>
  k === 'cash_handover'
    ? 'Cash handover'
    : k === 'upi_handover'
      ? 'Electronic transfer to bank'
      : 'Bank deposit';
export const statusLabel = (s: TransferStatus) =>
  s === 'pending' ? 'Pending confirmation' : s === 'posted' ? 'Posted' : 'Rejected';

export const funds = {
  transfers: () => rows<Transfer>('v_money_transfers', fields, 'created_at,transfer_id', {}, true),
  async custody() {
    return ok(
      await supabase
        .from('v_my_cash_custody')
        .select('holder_user_id,custody_paise,has_pending_expenses,has_cash')
        .maybeSingle(),
    ) as Custody | null;
  },
  async files(transferId: string) {
    const data = ok(
      await supabase
        .from('v_supporting_files')
        .select('id,file_kind,original_filename')
        .eq('money_transfer_id', transferId)
        .eq('is_current', true),
    ) as { id: string; file_kind: string; original_filename: string }[];
    return data.map((f) => ({ id: f.id, file_kind: f.file_kind, filename: f.original_filename }));
  },
};

// One retry key per signature and one upload per file, so a lost response never double-posts.
export function fundCommands(uid: string) {
  const run = retryable();
  const uploaded = new WeakMap<File, Awaited<ReturnType<typeof uploadProof>>>();
  const text = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
  const proof = async (f: FormData) => {
    const raw = f.get('payment_proof');
    if (!(raw instanceof File) || !raw.size) return null;
    const done = uploaded.get(raw) ?? (await uploadProof(raw, uid, 'payment_proof'));
    uploaded.set(raw, done);
    return done;
  };
  return {
    // Volunteer: the amount actually transferred; the database checks it against the full custody.
    async submit(f: FormData) {
      const kind = text(f, 'kind');
      const file = await proof(f);
      return run('submit_transfer', {
        p_transfer_kind: kind,
        p_transfer_on: text(f, 'date'),
        p_to_holder_user_id: kind === 'cash_handover' ? text(f, 'to') : null,
        p_amount_paise: parseAmount(text(f, 'amount')),
        p_payment_reference: text(f, 'reference') || null,
        p_files: file ? [file] : null,
      });
    },
    // Treasurer: a partial or full deposit from their own cash.
    async deposit(f: FormData, holderId: string) {
      const file = await proof(f);
      return run('post_transfer', {
        p_transfer_kind: 'bank_deposit',
        p_transfer_on: text(f, 'date'),
        p_from_holder_user_id: holderId,
        p_amount_paise: parseAmount(text(f, 'amount')),
        p_payment_reference: text(f, 'reference') || null,
        p_files: file ? [file] : null,
        p_evidence_exception_reason: file ? null : text(f, 'exception') || null,
      });
    },
    confirm: (id: string) => run('confirm_transfer', { p_transfer_id: id }),
    reject: (id: string, f: FormData) =>
      run('reject_transfer', { p_transfer_id: id, p_reason: text(f, 'reason') }),
  };
}
