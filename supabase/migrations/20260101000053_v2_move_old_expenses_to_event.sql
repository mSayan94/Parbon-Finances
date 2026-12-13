-- Moving old expenses onto an event's budget, in one reviewed step: an old expense that has no event is given the chosen event, and every
-- old expense (with that event, or none) is re-tagged onto a child category (or the miscellaneous line) of that event.
-- Only the event and category change, never the amount, date, vendor or payee. What was already paid is moved in the ledger with a balancing journal.
drop function public.budget_reclassify_preview(uuid);
drop function public.budget_reclassify_expenses(jsonb, text);

create function public.budget_reclassify_preview(p_year_id uuid, p_event_id uuid) returns table (
  expense_id uuid, doc_no text, description text, bill_amount numeric, bill_date date, old_category text, has_event boolean,
  suggested_category_id uuid, suggested_group text, suggested_category text, score int, confidence text)
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := app.active_org();
begin
  perform app.require_permission('budget.manage');
  return query
  with legacy as (
    select x.id, x.doc_no, x.description, x.bill_amount, x.bill_date, x.vendor_id, x.event_id, oc.name as old_name
      from public.expenses x join public.expense_categories oc on oc.id = x.category_id
     where x.organisation_id = v_org and x.year_id = p_year_id and oc.event_id is null
       and (x.event_id is null or x.event_id = p_event_id) and x.status not in ('draft', 'rejected', 'cancelled')),
  scored as (
    select l.id as eid, c.id as cid, c.name as cname, g.name as gname,
           greatest(
             case when lower(c.name) = lower(l.old_name) then 100 end,
             case when position(lower(c.name) in lower(l.old_name)) > 0 or position(lower(l.old_name) in lower(c.name)) > 0 then 80 end,
             case when position(lower(c.name) in lower(l.description)) > 0 then 70 end,
             case when c.default_vendor_id is not null and c.default_vendor_id = l.vendor_id then 60 end) as sc
      from legacy l
      join public.expense_categories c on c.event_id = p_event_id and c.parent_id is not null and c.is_active
      join public.expense_categories g on g.id = c.parent_id),
  best as (
    select s.*, count(*) filter (where s.sc is not null) over (partition by s.eid, s.sc) as ties,
           row_number() over (partition by s.eid order by s.sc desc nulls last, s.cname) as rn
      from scored s)
  select l.id, l.doc_no, l.description, l.bill_amount, l.bill_date, l.old_name, l.event_id is not null,
         case when b.sc is not null and b.ties = 1 then b.cid end, case when b.sc is not null and b.ties = 1 then b.gname end,
         case when b.sc is not null and b.ties = 1 then b.cname end, b.sc,
         case when b.sc is null then 'none' when b.ties > 1 then 'ambiguous' when b.sc >= 80 then 'high' else 'medium' end
    from legacy l left join best b on b.eid = l.id and b.rn = 1
   order by l.bill_date, l.doc_no;
end $$;

create function public.budget_reclassify_expenses(p_event_id uuid, p_moves jsonb, p_reason text) returns int
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.active_org(); e public.events; m jsonb; x public.expenses; oc public.expense_categories; nc public.expense_categories; v_paid numeric; v_n int := 0;
begin
  e := app.budget_event(p_event_id);
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'a reason is required to move expenses' using errcode = '22004'; end if;
  perform app.audit_ctx('budget_reclassify_expenses', p_reason);
  for m in select * from jsonb_array_elements(p_moves) loop
    select * into x from public.expenses where id = (m ->> 'expense_id')::uuid and organisation_id = v_org for update;
    if not found then raise exception 'expense not found'; end if;
    if x.year_id <> e.year_id then raise exception '% belongs to another year' , x.doc_no using errcode = '23514'; end if;
    if x.event_id is not null and x.event_id <> e.id then raise exception '% belongs to another event', x.doc_no using errcode = '23514'; end if;
    select * into oc from public.expense_categories where id = x.category_id;
    if oc.event_id is not null then raise exception '% is already on an event category', x.doc_no using errcode = '23514'; end if;
    select * into nc from public.expense_categories where id = (m ->> 'category_id')::uuid and organisation_id = v_org;
    if not found or nc.event_id is distinct from e.id or (nc.parent_id is null and not nc.is_misc) then
      raise exception '% can only move to a category of this event', x.doc_no using errcode = '23514';
    end if;
    select coalesce(sum(amount), 0) into v_paid from public.expense_payments where expense_id = x.id and status = 'posted';
    perform set_config('app.post_pay_correct', 'on', true);
    update public.expenses set category_id = nc.id, event_id = e.id where id = x.id;
    perform set_config('app.post_pay_correct', '', true);
    update public.expense_classification set event_id = e.id where expense_id = x.id and event_id is distinct from e.id;
    if v_paid > 0 then
      perform app.post_journal(v_org, app.local_today(), x.year_id, 'moved ' || x.doc_no || ' to ' || nc.name, 'reclassify', x.id, null, null,
        'reclass:' || x.id || ':' || nc.id,
        jsonb_build_array(
          jsonb_build_object('account', app.ledger_acct_for_category(v_org, nc.id), 'debit', v_paid, 'category_id', nc.id, 'event_id', e.id),
          jsonb_build_object('account', app.ledger_acct_for_category(v_org, oc.id), 'credit', v_paid, 'category_id', oc.id, 'event_id', x.event_id)));
    end if;
    v_n := v_n + 1;
  end loop;
  perform app.audit_ctx(null, null);
  return v_n;
end $$;

revoke all on function public.budget_reclassify_preview(uuid, uuid), public.budget_reclassify_expenses(uuid, jsonb, text) from public, anon;
grant execute on function public.budget_reclassify_preview(uuid, uuid), public.budget_reclassify_expenses(uuid, jsonb, text) to authenticated;
