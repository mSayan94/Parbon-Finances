-- Donation workflow. The client calls these; it cannot write the tables itself.

create function public.set_pledge(p_year_id uuid, p_donor_id uuid, p_committed numeric, p_category_id uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_pl public.pledges; v_donor public.donors; v_uid uuid := auth.uid();
begin
  perform app.require_permission('donation.record');
  perform app.audit_ctx('set_pledge', null);
  if p_committed is null or p_committed < 0 then raise exception 'committed amount cannot be negative' using errcode = '22003'; end if;
  select * into v_donor from public.donors where id = p_donor_id and is_active;
  if not found then raise exception 'unknown or inactive donor'; end if;
  select * into v_pl from public.pledges where year_id = p_year_id and donor_id = p_donor_id for update;
  if not found then
    insert into public.pledges (year_id, donor_id, donor_category_id, committed_amount, created_by)
    values (p_year_id, p_donor_id, coalesce(p_category_id, v_donor.donor_category_id), p_committed, v_uid)
    returning * into v_pl;
  elsif p_committed > v_pl.committed_amount then
    update public.pledges set committed_amount = p_committed where id = v_pl.id;
  elsif p_committed < v_pl.committed_amount then
    raise exception 'a pledge can only go up (currently %)', v_pl.committed_amount using errcode = '22003';
  end if;
  perform app.audit_ctx(null, null);
  return v_pl.id;
end $$;

create function public.record_donation(
  p_year_id uuid, p_donor_id uuid, p_amount numeric, p_mode_id uuid, p_received_on date,
  p_txn_ref text default null, p_committed numeric default null, p_category_id uuid default null, p_notes text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_mode public.payment_modes; v_pl public.pledges; v_donor public.donors; v_id uuid; v_cat uuid;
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

  insert into public.donation_payments (doc_no, year_id, pledge_id, amount, mode_id, received_on, txn_ref, notes, created_by)
  values (app.next_doc_no('donation', p_year_id), p_year_id, v_pl.id, p_amount, p_mode_id, p_received_on,
          nullif(btrim(coalesce(p_txn_ref, '')), ''), p_notes, v_uid)
  returning id into v_id;
  perform app.audit_ctx(null, null);
  return v_id;
end $$;

create function public.verify_donation(p_payment_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); p public.donation_payments; m public.payment_modes; a public.accounts;
begin
  perform app.require_permission('donation.verify');
  perform app.audit_ctx('verify_donation', null);
  select * into p from public.donation_payments where id = p_payment_id for update;
  if not found then raise exception 'donation payment not found'; end if;
  if p.status <> 'pending_verification' then raise exception 'only a pending payment can be verified (it is %)', p.status; end if;
  if p.created_by = v_uid then
    raise exception 'maker-checker: you cannot verify a payment you recorded' using errcode = '42501';
  end if;
  select * into m from public.payment_modes where id = p.mode_id;
  if m.requires_proof and not app.has_active_proof('donation_payment', p.id) then
    raise exception 'a receipt or screenshot is required before verifying a % payment', m.name using errcode = '22004';
  end if;
  select * into a from public.accounts where id = m.default_account_id and is_active;
  if not found then raise exception 'payment mode % has no active account to post to', m.name; end if;

  update public.donation_payments
     set status = 'verified', verified_by = v_uid, verified_at = now(), account_id = a.id
   where id = p.id;
  perform app.post_ledger(p.year_id, a.id, p.received_on, 'in', p.amount, 'donation_payment', p.id, p.doc_no);
  perform app.audit_ctx(null, null);
end $$;

create function public.reject_donation(p_payment_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); p public.donation_payments;
begin
  perform app.require_permission('donation.verify');
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'a reason is required' using errcode = '22004'; end if;
  perform app.audit_ctx('reject_donation', p_reason);
  select * into p from public.donation_payments where id = p_payment_id for update;
  if not found then raise exception 'donation payment not found'; end if;
  if p.status <> 'pending_verification' then raise exception 'only a pending payment can be rejected (it is %)', p.status; end if;
  if p.created_by = v_uid then
    raise exception 'maker-checker: you cannot reject a payment you recorded' using errcode = '42501';
  end if;
  update public.donation_payments
     set status = 'rejected', rejected_by = v_uid, rejected_at = now(), reject_reason = p_reason
   where id = p.id;
  perform app.audit_ctx(null, null);
end $$;

create function public.void_donation(p_payment_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); p public.donation_payments;
begin
  perform app.require_permission('donation.void');
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'a reason is required' using errcode = '22004'; end if;
  perform app.audit_ctx('void_donation', p_reason);
  select * into p from public.donation_payments where id = p_payment_id for update;
  if not found then raise exception 'donation payment not found'; end if;
  if p.status <> 'verified' then raise exception 'only a verified payment can be voided (it is %)', p.status; end if;
  update public.donation_payments
     set status = 'void', voided_by = v_uid, voided_at = now(), void_reason = p_reason
   where id = p.id;
  perform app.reverse_source(p.id, app.local_today(), 'void ' || p.doc_no || ': ' || p_reason);
  perform app.audit_ctx(null, null);
end $$;
