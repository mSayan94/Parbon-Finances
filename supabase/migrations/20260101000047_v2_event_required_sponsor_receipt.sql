-- A promise is always against a specific event, and a sponsor receipt is one step.
-- create_sponsorship and create_commitment are unchanged from 023 and 038 except that the event is now required.
-- receive_from_sponsor: money from a sponsor for an event. If the sponsor already has an open promise for that event the payment
-- reduces it; otherwise the amount received is recorded as the promise and paid at once, so nothing is left outstanding.

create or replace function public.create_sponsorship(p_year_id uuid, p_sponsor_id uuid, p_committed numeric, p_package_id uuid default null,
  p_event_id uuid default null, p_benefits text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform app.require_permission('sponsorship.record');
  perform app.check_amount_nonneg(p_committed);
  if p_event_id is null then raise exception 'a sponsorship must be against an event' using errcode = '22004'; end if;
  if not exists (select 1 from public.sponsors where id = p_sponsor_id and is_active) then raise exception 'unknown or inactive sponsor'; end if;
  perform app.audit_ctx('create_sponsorship', null);
  insert into public.sponsorships (year_id, sponsor_id, package_id, event_id, committed_amount, benefits)
  values (p_year_id, p_sponsor_id, p_package_id, p_event_id, p_committed, p_benefits) returning id into v_id;
  perform app.audit_ctx(null, null);
  return v_id;
end $$;

create or replace function public.create_commitment(
  p_year_id uuid, p_donor_id uuid, p_committed numeric, p_category_id uuid default null,
  p_event_id uuid default null, p_activity_id uuid default null, p_purpose text default null,
  p_is_restricted boolean default false, p_restriction_note text default null,
  p_created_for uuid default null, p_solicitor_id uuid default null, p_solicitor_name text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_donor public.donors;
  v_cat uuid;
  v_for uuid := coalesce(p_created_for, v_uid);
  v_id uuid;
begin
  perform app.require_permission('donation.record');
  if p_created_for is not null and p_created_for <> v_uid then
    perform app.require_permission('obo.submit');
  end if;
  if p_event_id is null then raise exception 'a promise must be against an event' using errcode = '22004'; end if;
  if p_committed is null or p_committed <= 0 then
    raise exception 'committed amount must be greater than zero' using errcode = '22003';
  end if;
  select * into v_donor from public.donors where id = p_donor_id and is_active;
  if not found then raise exception 'unknown or inactive donor'; end if;
  v_cat := coalesce(p_category_id, v_donor.donor_category_id);
  if v_cat is null then raise exception 'a donor category is required' using errcode = '22004'; end if;
  if p_is_restricted and nullif(btrim(coalesce(p_restriction_note, '')), '') is null and p_event_id is null then
    raise exception 'specify the restriction or event for a restricted donation commitment' using errcode = '22004';
  end if;

  perform app.audit_ctx('create_commitment', p_purpose);
  insert into public.pledges (
    year_id, donor_id, donor_category_id, committed_amount, notes, created_by,
    event_id, activity_id, purpose, is_restricted, restriction_note, created_for,
    solicitor_id, solicitor_name, status
  ) values (
    p_year_id, p_donor_id, v_cat, p_committed, nullif(btrim(coalesce(p_purpose, '')), ''), v_uid,
    p_event_id, p_activity_id, nullif(btrim(coalesce(p_purpose, '')), ''), coalesce(p_is_restricted, false),
    nullif(btrim(coalesce(p_restriction_note, '')), ''), v_for,
    p_solicitor_id, nullif(btrim(coalesce(p_solicitor_name, '')), ''), 'active'
  ) returning id into v_id;
  perform app.audit_ctx(null, null);
  return v_id;
end $$;

create function public.receive_from_sponsor(p_year_id uuid, p_sponsor_id uuid, p_event_id uuid, p_amount numeric, p_mode_id uuid,
  p_received_on date, p_txn_ref text default null, p_notes text default null, p_proof jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_sp uuid; v_pay uuid; v_new boolean := false;
begin
  perform app.require_permission('sponsorship.record');
  if p_event_id is null then raise exception 'a sponsorship must be against an event' using errcode = '22004'; end if;
  perform app.check_amount(p_amount);
  select st.sponsorship_id into v_sp from public.v_sponsorship_status st
   join public.sponsorships s on s.id = st.sponsorship_id
   where st.year_id = p_year_id and st.sponsor_id = p_sponsor_id and st.event_id = p_event_id and s.status = 'active' and st.outstanding > 0
   order by s.created_at, s.id limit 1;
  if v_sp is null then v_sp := public.create_sponsorship(p_year_id, p_sponsor_id, p_amount, null, p_event_id, null); v_new := true; end if;
  v_pay := public.record_sponsorship_payment(v_sp, p_amount, p_mode_id, p_received_on, p_txn_ref, p_notes, p_proof);
  return jsonb_build_object('sponsorship_id', v_sp, 'payment_id', v_pay, 'new_promise', v_new);
end $$;
revoke all on function public.receive_from_sponsor(uuid, uuid, uuid, numeric, uuid, date, text, text, jsonb) from public, anon;
grant execute on function public.receive_from_sponsor(uuid, uuid, uuid, numeric, uuid, date, text, text, jsonb) to authenticated;
