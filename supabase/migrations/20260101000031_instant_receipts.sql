-- Money received is posted the moment it is recorded: no "pending", no second person to verify.
-- (Decision of the treasurer. Expenses keep their approval flow.) A receipt must come with its proof in the same call;
-- a mistake is corrected by voiding it, which reverses the cash-book entry.
--
-- Promises are separate from payments: a donor's promise is a pledge (set_pledge), a sponsor's is a sponsorship
-- (create_sponsorship). Each payment, full or part, is recorded against it. A donor who pays a vendor directly is
-- counted against their pledge as well (v_pledge_status already does this from the expense payment).

-- ------------------------------------------------------------------ nothing waits for verification any more
drop function public.verify_donation(uuid), public.reject_donation(uuid, text),
              public.verify_sponsorship_payment(uuid), public.reject_sponsorship_payment(uuid, text);
drop trigger donation_payments_zz_proof on public.donation_payments;
drop trigger sponsorship_payments_zz_proof on public.sponsorship_payments;
drop function app.require_proof_donation(), app.require_proof_sponsorship();

-- ------------------------------------------------------------------ proof arrives with the receipt
-- p_proof: {"kind_id", "storage_path", "file_name", "mime", "size_bytes", "sha256"}; the file is already in private storage.
create function app.require_receipt_proof(p_kind text, p_needed_by_mode boolean, p_proof jsonb) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if (p_needed_by_mode or app.proof_required(p_kind)) and (p_proof is null or jsonb_typeof(p_proof) <> 'object'
       or exists (select 1 from unnest(array['kind_id', 'storage_path', 'file_name', 'mime', 'size_bytes', 'sha256']) k
                   where nullif(p_proof ->> k, '') is null)) then
    raise exception 'proof is required: attach the receipt or screenshot when recording this payment' using errcode = '22004';
  end if;
end $$;

create function app.attach_receipt_proof(p_proof jsonb, p_donation uuid, p_sponsorship uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_proof is null or jsonb_typeof(p_proof) <> 'object' then return; end if;
  perform public.attach_proof((p_proof ->> 'kind_id')::uuid, p_proof ->> 'storage_path', p_proof ->> 'file_name', p_proof ->> 'mime',
                              (p_proof ->> 'size_bytes')::int, p_proof ->> 'sha256', p_donation, null, null, null, p_sponsorship);
end $$;

-- ------------------------------------------------------------------ donations
drop function public.record_donation(uuid, uuid, numeric, uuid, date, text, numeric, uuid, text);
create function public.record_donation(
  p_year_id uuid, p_donor_id uuid, p_amount numeric, p_mode_id uuid, p_received_on date,
  p_txn_ref text default null, p_committed numeric default null, p_category_id uuid default null, p_notes text default null,
  p_proof jsonb default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_mode public.payment_modes; v_acct public.accounts; v_pl public.pledges; v_donor public.donors; v_id uuid; v_cat uuid; v_no text;
begin
  perform app.require_permission('donation.record');
  perform app.audit_ctx('record_donation', null);
  if p_year_id is null or p_donor_id is null or p_mode_id is null then
    raise exception 'year, donor and payment mode are required' using errcode = '22004';
  end if;
  perform app.check_amount(p_amount);
  perform app.check_date(p_received_on, p_year_id);

  select * into v_mode from public.payment_modes where id = p_mode_id and is_active;
  if not found then raise exception 'unknown or inactive payment mode'; end if;
  if v_mode.requires_txn_ref and nullif(btrim(coalesce(p_txn_ref, '')), '') is null then
    raise exception 'a transaction reference is required for %', v_mode.name using errcode = '22004';
  end if;
  select * into v_acct from public.accounts where id = v_mode.default_account_id and is_active;
  if not found then raise exception 'payment mode % has no active account to post to', v_mode.name; end if;
  perform app.require_receipt_proof('donation', v_mode.requires_proof, p_proof);
  select * into v_donor from public.donors where id = p_donor_id and is_active;
  if not found then raise exception 'unknown or inactive donor'; end if;

  select * into v_pl from public.pledges where year_id = p_year_id and donor_id = p_donor_id for update;
  if not found then
    v_cat := coalesce(p_category_id, v_donor.donor_category_id);
    if v_cat is null then raise exception 'a donor category is required for a new pledge' using errcode = '22004'; end if;
    insert into public.pledges (year_id, donor_id, donor_category_id, committed_amount, created_by)
    values (p_year_id, p_donor_id, v_cat, coalesce(p_committed, 0), v_uid)
    returning * into v_pl;
  elsif p_committed is not null and p_committed > v_pl.committed_amount then
    update public.pledges set committed_amount = p_committed where id = v_pl.id;   -- only ever goes up
  end if;

  v_no := app.next_doc_no('donation', p_year_id);
  insert into public.donation_payments (doc_no, year_id, pledge_id, amount, mode_id, account_id, received_on, txn_ref, notes,
                                        status, verified_by, verified_at, created_by)
  values (v_no, p_year_id, v_pl.id, p_amount, p_mode_id, v_acct.id, p_received_on, nullif(btrim(coalesce(p_txn_ref, '')), ''), p_notes,
          'verified', v_uid, now(), v_uid)
  returning id into v_id;
  perform app.post_ledger(p_year_id, v_acct.id, p_received_on, 'in', p_amount, 'donation_payment', v_id, v_no);
  perform app.attach_receipt_proof(p_proof, v_id, null);
  perform app.audit_ctx(null, null);
  return v_id;
end $$;

-- ------------------------------------------------------------------ sponsorship payments
drop function public.record_sponsorship_payment(uuid, numeric, uuid, date, text, text);
create function public.record_sponsorship_payment(p_sponsorship_id uuid, p_amount numeric, p_mode_id uuid, p_received_on date,
  p_txn_ref text default null, p_notes text default null, p_proof jsonb default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare s public.sponsorships; m public.payment_modes; a public.accounts; v_id uuid; v_no text;
begin
  perform app.require_permission('sponsorship.record');
  perform app.check_amount(p_amount);
  select * into s from public.sponsorships where id = p_sponsorship_id and status = 'active';
  if not found then raise exception 'unknown or cancelled sponsorship'; end if;
  perform app.check_date(p_received_on, s.year_id);
  select * into m from public.payment_modes where id = p_mode_id and is_active;
  if not found then raise exception 'unknown or inactive payment mode'; end if;
  if m.requires_txn_ref and nullif(btrim(coalesce(p_txn_ref, '')), '') is null then
    raise exception 'a transaction reference is required for %', m.name using errcode = '22004';
  end if;
  select * into a from public.accounts where id = m.default_account_id and is_active;
  if not found then raise exception 'payment mode % has no active account to post to', m.name; end if;
  perform app.require_receipt_proof('sponsorship', m.requires_proof, p_proof);
  perform app.audit_ctx('record_sponsorship_payment', null);
  v_no := app.next_doc_no('sponsorship', s.year_id);
  insert into public.sponsorship_payments (doc_no, sponsorship_id, year_id, amount, mode_id, account_id, received_on, txn_ref, notes,
                                           status, verified_by, verified_at)
  values (v_no, s.id, s.year_id, p_amount, p_mode_id, a.id, p_received_on, nullif(btrim(coalesce(p_txn_ref, '')), ''), p_notes,
          'verified', auth.uid(), now())
  returning id into v_id;
  perform app.post_ledger(s.year_id, a.id, p_received_on, 'in', p_amount, 'sponsorship_payment', v_id, v_no);
  perform app.attach_receipt_proof(p_proof, null, v_id);
  perform app.audit_ctx(null, null);
  return v_id;
end $$;

-- ------------------------------------------------------------------ fund tag: set once, any time after a payment is recorded
create or replace function public.designate_payment_fund(p_source_type text, p_source_id uuid, p_fund_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_status text;
begin
  perform app.require_permission('fund.manage');
  if p_source_type = 'donation_payment' then
    select status into v_status from public.donation_payments where id = p_source_id;
  elsif p_source_type = 'sponsorship_payment' then
    select status into v_status from public.sponsorship_payments where id = p_source_id;
  else raise exception 'unknown source type'; end if;
  if v_status is null then raise exception 'payment not found'; end if;
  if v_status <> 'verified' then raise exception 'a fund can only be set on a live payment (it is %)', v_status; end if;
  if not exists (select 1 from public.funds where id = p_fund_id and is_active) then raise exception 'unknown or inactive fund'; end if;
  if exists (select 1 from public.payment_funds where source_type = p_source_type and source_id = p_source_id) then
    raise exception 'this payment already has a fund; void it and record it again to change it' using errcode = '23505';
  end if;
  perform app.audit_ctx('designate_payment_fund', null);
  insert into public.payment_funds (source_type, source_id, fund_id) values (p_source_type, p_source_id, p_fund_id);
  perform app.audit_ctx(null, null);
end $$;

-- ------------------------------------------------------------------ reminders are only about expenses now
create or replace function app.pending_work(p_org uuid) returns table (user_id uuid, kind text, subject_id uuid)
language sql stable security definer set search_path = '' as $$
  with members as (
    select m.user_id from public.organisation_memberships m
    join public.profiles p on p.id = m.user_id and p.status = 'active'
    where m.organisation_id = p_org and m.status = 'active'
  ), open_steps as (
    select e.id as expense_id, e.requested_by, s.perm
    from public.expenses e
    left join public.expense_approval_plans pl on pl.expense_id = e.id and pl.is_current
    cross join lateral (
      select (st ->> 'permission') as perm
      from jsonb_array_elements(pl.steps) st
      where (select count(*) from public.expense_approvals a
              where a.expense_id = e.id and a.decision = 'approved' and a.step_no = (st ->> 'step')::int) < (st ->> 'count')::int
      union all
      select 'expense.approve' where pl.id is null
    ) s
    where e.organisation_id = p_org and e.status = 'submitted'
  )
  select distinct mb.user_id, 'expense'::text, o.expense_id
  from open_steps o
  join members mb on mb.user_id is distinct from o.requested_by
  where app.user_has_permission(mb.user_id, p_org, o.perm)
    and not exists (select 1 from public.expense_approvals a where a.expense_id = o.expense_id and a.approver_id = mb.user_id);
$$;

-- ------------------------------------------------------------------ security
revoke all on function app.require_receipt_proof(text, boolean, jsonb), app.attach_receipt_proof(jsonb, uuid, uuid) from public, anon, authenticated;
revoke all on function public.record_donation(uuid, uuid, numeric, uuid, date, text, numeric, uuid, text, jsonb),
  public.record_sponsorship_payment(uuid, numeric, uuid, date, text, text, jsonb) from public, anon;
grant execute on function public.record_donation(uuid, uuid, numeric, uuid, date, text, numeric, uuid, text, jsonb),
  public.record_sponsorship_payment(uuid, numeric, uuid, date, text, text, jsonb) to authenticated;
