import { ok, supabase } from '../supabase';
import { parseAmount } from '../finance';
import type { Entry } from '@/components/nav';
import type { Role } from './home';

export type Mode = Entry | 'Create event' | 'Add category';
export type Result = {
  event_id?: string;
  parent_category_id?: string;
  contact_id?: string;
  status?: string;
  promise_id?: string | null;
  promise_cancelled?: boolean;
  warnings?: unknown[];
};
type Args = Record<string, unknown>;
export async function command(name: string, args: Args, key: string = crypto.randomUUID()) {
  return ok(await supabase.rpc(name, { ...args, p_request_key: key })) as Result;
}
export async function uploadProof(file: File, uid: string, kind: string) {
  const ext =
    file.name
      .split('.')
      .pop()
      ?.replace(/[^a-z0-9]/gi, '')
      .slice(-8) || 'bin';
  const path = `${uid}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage
    .from('proofs')
    .upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw new Error(error.message);
  return {
    storage_key: path,
    original_filename: file.name,
    mime_type: file.type,
    size_bytes: file.size,
    file_kind: kind,
  };
}

// One retry key per distinct command signature, so a lost response never double-posts.
export function retryable() {
  const keys = new Map<string, string>();
  return (name: string, args: Args) => {
    const signature = JSON.stringify([name, args]);
    const key = keys.get(signature) ?? crypto.randomUUID();
    keys.set(signature, key);
    return command(name, args, key);
  };
}
// Scope retry keys and completed uploads to one open form. A lost response must not double-post.
export function entryWriter(uid: string, role: Role, eventId?: string) {
  const files = new WeakMap<File, Awaited<ReturnType<typeof uploadProof>>>();
  const run = retryable();
  return async (mode: Mode, f: FormData) => {
    const admin = role === 'treasurer_admin';
    const transfer = mode === 'Cash handovers and deposits';
    if (
      role === 'member_auditor' ||
      (!admin && (transfer || mode === 'Create event' || mode === 'Add category'))
    )
      throw new Error('This account cannot make this entry.');
    const get = (k: string) => String(f.get(k) ?? '').trim();
    const contact = async (k: string) => {
      if (get(k) !== 'new') return get(k);
      const result = await run('create_contact', {
        p_display_name: get(`${k}Name`),
        p_contact_kind: get(`${k}Kind`),
      });
      return result.contact_id;
    };
    const file = async (k: string) => {
      const raw = f.get(k);
      if (!(raw instanceof File) || !raw.size) return null;
      const attachment = files.get(raw) ?? (await uploadProof(raw, uid, k));
      files.set(raw, attachment);
      return attachment;
    };
    if (mode === 'Create event')
      return run('create_event', { p_year: Number(get('year')), p_name: get('name') });
    if (!eventId) throw new Error('Choose an active event.');
    if (mode === 'Add category') {
      const amount = get('amount') === '' ? null : get('amount') === '0' ? 0 : parseAmount(get('amount'));
      const parent =
        get('parent') ||
        (await run('add_parent_category', { p_event_id: eventId, p_name: get('group') })).parent_category_id;
      return run('add_child_category', {
        p_parent_category_id: parent,
        p_name: get('name'),
        p_planned_amount_paise: amount,
      });
    }
    const amount = parseAmount(get('amount'));
    const date = get('date');
    const method = get('method');
    const proof = await file('payment_proof');
    const evidence = { p_payment_reference: get('reference') || null, p_files: proof ? [proof] : null };
    const payment = { p_amount_paise: amount, p_payment_method: method, p_paid_on: date };
    if (transfer)
      return run('post_transfer', {
        ...evidence,
        p_transfer_kind: get('kind'),
        p_transfer_on: date,
        p_amount_paise: amount,
        p_from_holder_user_id: get('from'),
        p_to_holder_user_id: get('to') || null,
      });
    const direct = get('destination') === 'vendor';
    const expenseMode = mode === 'Vendor payment' || mode === 'Reimbursement';
    const vendor = (expenseMode ? get('vendor') : direct)
      ? { p_vendor_contact_id: await contact('vendor'), p_budget_child_category_id: get('category') }
      : {};
    if (mode === 'Vendor payment' || mode === 'Reimbursement') {
      const cost = { ...vendor, p_comments: get('comments') || null };
      const funding = admin ? (method === 'cash' ? 'treasurer_cash' : 'committee_bank') : 'volunteer_cash';
      if (mode === 'Vendor payment')
        return run('record_expense', { ...payment, ...cost, ...evidence, p_funding_source: funding });
      const claim = { ...cost, p_bill: await file('bill'), p_bill_date: date };
      return admin
        ? run('record_own_reimbursement', {
            ...claim,
            ...payment,
            p_paid_on: get('settled'),
            p_funding_source: funding,
            p_payment_proof: proof,
            p_payment_reference: evidence.p_payment_reference,
          })
        : run('submit_claim', { ...claim, p_claimed_amount_paise: amount });
    }
    const sponsor = mode === 'Record Sponsorship' || mode === 'Sponsorship Promise';
    const party = {
      p_event_id: eventId,
      [sponsor ? 'p_sponsor_contact_id' : 'p_donor_contact_id']: await contact('party'),
    };
    if (mode === 'Donation Promise' || mode === 'Sponsorship Promise')
      return run(sponsor ? 'create_sponsorship_promise' : 'create_donation_promise', {
        ...party,
        p_promised_amount_paise: amount,
        p_promised_on: date,
      });
    return run(sponsor ? 'record_sponsorship_payment' : 'record_donation', {
      ...party,
      ...payment,
      ...vendor,
      ...evidence,
      p_promise_id: get('promise') || null,
      p_destination: direct ? 'vendor' : 'committee',
      p_evidence_exception_reason: !direct && method !== 'cash' ? get('exception') || null : null,
    });
  };
}
