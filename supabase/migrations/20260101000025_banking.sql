-- Release 3: transfers, volunteer advances and bank reconciliation.
-- Transfers and advances move money between accounts; none of them is income or expense.

-- ------------------------------------------------------------------ transfers
create table public.account_transfers (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null default app.active_org() references public.organisations (id),
  from_account_id uuid not null references public.accounts (id),
  to_account_id   uuid not null references public.accounts (id),
  amount          numeric(14,2) not null check (amount > 0),
  transfer_date   date not null,
  year_id         uuid not null references public.puja_years (id),
  memo            text,
  status          text not null default 'posted' check (status in ('posted', 'reversed')),
  reversed_reason text,
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  check (from_account_id <> to_account_id)
);

create function public.transfer_funds(p_from uuid, p_to uuid, p_amount numeric, p_date date, p_memo text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.active_org(); v_year uuid; v_id uuid;
begin
  perform app.require_permission('account.transfer');
  perform app.check_amount(p_amount);
  if p_from = p_to then raise exception 'choose two different accounts' using errcode = '22023'; end if;
  if (select count(*) from public.accounts where id in (p_from, p_to) and is_active and organisation_id = v_org) <> 2 then
    raise exception 'unknown or inactive account';
  end if;
  select id into v_year from public.puja_years where organisation_id = v_org and p_date between start_date and end_date;
  if v_year is null then raise exception 'no year covers %', p_date using errcode = '22008'; end if;
  perform app.audit_ctx('transfer_funds', p_memo);
  insert into public.account_transfers (from_account_id, to_account_id, amount, transfer_date, year_id, memo)
  values (p_from, p_to, p_amount, p_date, v_year, p_memo) returning id into v_id;
  perform app.post_ledger(v_year, p_from, p_date, 'out', p_amount, 'transfer', v_id, coalesce(p_memo, 'transfer'));
  perform app.post_ledger(v_year, p_to,   p_date, 'in',  p_amount, 'transfer', v_id, coalesce(p_memo, 'transfer'));
  perform app.audit_ctx(null, null);
  return v_id;
end $$;

create function public.reverse_transfer(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.account_transfers;
begin
  perform app.require_permission('account.transfer');
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'a reason is required' using errcode = '22004'; end if;
  select * into t from public.account_transfers where id = p_id for update;
  if not found then raise exception 'transfer not found'; end if;
  if t.status <> 'posted' then raise exception 'already reversed'; end if;
  perform app.audit_ctx('reverse_transfer', p_reason);
  update public.account_transfers set status = 'reversed', reversed_reason = p_reason where id = t.id;
  perform app.reverse_source(t.id, app.local_today(), 'reverse transfer: ' || p_reason);
  perform app.audit_ctx(null, null);
end $$;
create function app.guard_transfer() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'transfers are never deleted' using errcode = '42501'; end if;
  if (new.from_account_id, new.to_account_id, new.amount, new.transfer_date, new.year_id) is distinct from
     (old.from_account_id, old.to_account_id, old.amount, old.transfer_date, old.year_id)
     or (old.status = 'reversed' and new.status <> 'reversed') then
    raise exception 'a posted transfer cannot be edited; reverse it' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger account_transfers_guard before update or delete on public.account_transfers for each row execute function app.guard_transfer();

-- ------------------------------------------------------------------ volunteer advances
create table public.volunteer_advances (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null default app.active_org() references public.organisations (id),
  holder_id       uuid not null references public.profiles (id),
  event_id        uuid references public.events (id),
  year_id         uuid not null references public.puja_years (id),
  account_id      uuid not null references public.accounts (id),      -- where the money came from
  amount          numeric(14,2) not null check (amount > 0),
  issued_on       date not null,
  purpose         text,
  status          text not null default 'open' check (status in ('open', 'settled')),
  issued_by       uuid default auth.uid(),
  created_at      timestamptz not null default now()
);
create table public.advance_settlements (
  id                  uuid primary key default gen_random_uuid(),
  organisation_id     uuid not null default app.active_org() references public.organisations (id),
  advance_id          uuid not null references public.volunteer_advances (id),
  category_id         uuid references public.expense_categories (id),
  spent_amount        numeric(14,2) not null default 0 check (spent_amount >= 0),
  returned_amount     numeric(14,2) not null default 0 check (returned_amount >= 0),
  returned_account_id uuid references public.accounts (id),
  settled_on          date not null,
  notes               text,
  settled_by          uuid default auth.uid(),
  created_at          timestamptz not null default now(),
  check (spent_amount + returned_amount > 0),
  check (spent_amount = 0 or category_id is not null),
  check (returned_amount = 0 or returned_account_id is not null)
);

create function public.issue_advance(p_holder uuid, p_amount numeric, p_account uuid, p_date date, p_event uuid default null, p_purpose text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.active_org(); v_year uuid; v_id uuid;
begin
  perform app.require_permission('advance.manage');
  perform app.check_amount(p_amount);
  if not exists (select 1 from public.organisation_memberships where organisation_id = v_org and user_id = p_holder and status = 'active') then
    raise exception 'the holder must be a member of this organisation';
  end if;
  if not exists (select 1 from public.accounts where id = p_account and is_active and organisation_id = v_org) then raise exception 'unknown or inactive account'; end if;
  select id into v_year from public.puja_years where organisation_id = v_org and p_date between start_date and end_date;
  if v_year is null then raise exception 'no year covers %', p_date using errcode = '22008'; end if;
  perform app.audit_ctx('issue_advance', p_purpose);
  insert into public.volunteer_advances (holder_id, event_id, year_id, account_id, amount, issued_on, purpose)
  values (p_holder, p_event, v_year, p_account, p_amount, p_date, p_purpose) returning id into v_id;
  perform app.post_ledger(v_year, p_account, p_date, 'out', p_amount, 'advance_issued', v_id, 'advance issued');
  perform app.audit_ctx(null, null);
  return v_id;
end $$;

-- Settle all or part of an advance: money spent (an expense) and/or money handed back (into an account).
create function public.settle_advance(p_advance uuid, p_date date, p_spent numeric, p_category uuid default null,
  p_returned numeric default 0, p_return_account uuid default null, p_notes text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare a public.volunteer_advances; v_id uuid; v_out numeric; v_org uuid := app.active_org(); v_ev uuid;
begin
  perform app.require_permission('advance.manage');
  select * into a from public.volunteer_advances where id = p_advance for update;
  if not found then raise exception 'advance not found'; end if;
  if a.status = 'settled' then raise exception 'this advance is already settled'; end if;
  if a.holder_id = auth.uid() then raise exception 'maker-checker: you cannot settle an advance issued to you' using errcode = '42501'; end if;
  p_spent := coalesce(p_spent, 0); p_returned := coalesce(p_returned, 0);
  if p_spent < 0 or p_returned < 0 or p_spent + p_returned <= 0 then raise exception 'enter an amount spent and/or returned' using errcode = '22003'; end if;
  select a.amount - coalesce(sum(spent_amount + returned_amount), 0) into v_out from public.advance_settlements where advance_id = a.id;
  if p_spent + p_returned > v_out then raise exception 'settlement exceeds what is outstanding (%)', v_out using errcode = '22003'; end if;
  if p_spent > 0 and not exists (select 1 from public.expense_categories where id = p_category and is_active and organisation_id = v_org) then
    raise exception 'an expense category is required for the amount spent';
  end if;
  perform app.audit_ctx('settle_advance', p_notes);
  insert into public.advance_settlements (advance_id, category_id, spent_amount, returned_amount, returned_account_id, settled_on, notes)
  values (a.id, case when p_spent > 0 then p_category end, p_spent, p_returned, case when p_returned > 0 then p_return_account end, p_date, p_notes)
  returning id into v_id;
  if p_returned > 0 then
    perform app.post_ledger(a.year_id, p_return_account, p_date, 'in', p_returned, 'advance_settled', v_id, 'advance returned');
  end if;
  if p_spent > 0 then
    -- The cash left when the advance was issued; the spend moves it from "advances held" to expense.
    perform app.post_journal(v_org, p_date, a.year_id, 'advance spent', 'advance_settled', v_id, null, null, 'advance-spend:' || v_id::text,
      jsonb_build_array(
        jsonb_build_object('account', app.ledger_acct_for_category(v_org, p_category), 'debit', p_spent, 'category_id', p_category, 'event_id', a.event_id),
        jsonb_build_object('account', app.ledger_acct(v_org, 'advances_receivable'), 'credit', p_spent)));
  end if;
  if v_out - p_spent - p_returned = 0 then update public.volunteer_advances set status = 'settled' where id = a.id; end if;
  perform app.audit_ctx(null, null);
  return v_id;
end $$;
create function app.guard_advance() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'advances are never deleted' using errcode = '42501'; end if;
  if (new.holder_id, new.amount, new.account_id, new.issued_on, new.year_id) is distinct from (old.holder_id, old.amount, old.account_id, old.issued_on, old.year_id)
     or (old.status = 'settled' and new.status <> 'settled') then
    raise exception 'an issued advance cannot be edited' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger volunteer_advances_guard before update or delete on public.volunteer_advances for each row execute function app.guard_advance();
create trigger advance_settlements_no_change before update or delete on public.advance_settlements for each row execute function app.forbid_change();

create view public.v_advance_status with (security_invoker = true) as
select a.id as advance_id, a.organisation_id, a.holder_id, a.event_id, a.year_id, a.amount as issued,
       coalesce(sum(s.spent_amount), 0)::numeric(14,2) as spent,
       coalesce(sum(s.returned_amount), 0)::numeric(14,2) as returned,
       (a.amount - coalesce(sum(s.spent_amount + s.returned_amount), 0))::numeric(14,2) as remaining, a.status
from public.volunteer_advances a left join public.advance_settlements s on s.advance_id = a.id group by a.id;

-- ------------------------------------------------------------------ bank statements and reconciliation
create table public.bank_statements (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null default app.active_org() references public.organisations (id),
  account_id      uuid not null references public.accounts (id),
  file_name       text,
  period_start    date not null,
  period_end      date not null,
  opening_balance numeric(14,2) not null,
  closing_balance numeric(14,2) not null,
  status          text not null default 'open' check (status in ('open', 'reconciled')),
  reconciled_by   uuid, reconciled_at timestamptz,
  imported_by     uuid default auth.uid(),
  imported_at     timestamptz not null default now(),
  check (period_end >= period_start)
);
create table public.bank_statement_lines (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null default app.active_org() references public.organisations (id),
  statement_id    uuid not null references public.bank_statements (id),
  line_date       date not null,
  description     text,
  reference       text,
  amount          numeric(14,2) not null check (amount <> 0),        -- money in is positive, money out negative
  is_duplicate    boolean not null default false,
  ignored         boolean not null default false,
  ignore_reason   text
);
create index bank_statement_lines_stmt_idx on public.bank_statement_lines (statement_id);
-- Matching history: unmatching closes a row, it never deletes one.
create table public.reconciliation_matches (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null default app.active_org() references public.organisations (id),
  line_id         uuid not null references public.bank_statement_lines (id),
  ledger_entry_id uuid not null references public.ledger_entries (id),
  method          text not null check (method in ('auto', 'manual')),
  matched_by      uuid default auth.uid(),
  matched_at      timestamptz not null default now(),
  unmatched_by    uuid, unmatched_at timestamptz, unmatch_reason text
);
create unique index reconciliation_line_active_uq on public.reconciliation_matches (line_id) where unmatched_at is null;
create unique index reconciliation_entry_active_uq on public.reconciliation_matches (ledger_entry_id) where unmatched_at is null;

create function public.import_bank_statement(p_account uuid, p_start date, p_end date, p_opening numeric, p_closing numeric,
  p_lines jsonb, p_file_name text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.active_org(); v_id uuid; l jsonb; v_amt numeric;
begin
  perform app.require_permission('reconcile.manage');
  if not exists (select 1 from public.accounts where id = p_account and organisation_id = v_org and type = 'bank') then
    raise exception 'statements can only be imported for a bank account';
  end if;
  perform app.audit_ctx('import_bank_statement', p_file_name);
  insert into public.bank_statements (account_id, file_name, period_start, period_end, opening_balance, closing_balance)
  values (p_account, p_file_name, p_start, p_end, p_opening, p_closing) returning id into v_id;
  for l in select * from jsonb_array_elements(p_lines) loop
    v_amt := (l ->> 'amount')::numeric;
    insert into public.bank_statement_lines (statement_id, line_date, description, reference, amount, is_duplicate)
    values (v_id, (l ->> 'date')::date, l ->> 'description', nullif(l ->> 'reference', ''), v_amt,
            -- the same date, amount and reference already imported for this account is a probable duplicate
            exists (select 1 from public.bank_statement_lines x join public.bank_statements s on s.id = x.statement_id
                     where s.account_id = p_account and s.id <> v_id and x.line_date = (l ->> 'date')::date and x.amount = v_amt
                       and coalesce(x.reference, '') = coalesce(l ->> 'reference', '')));
  end loop;
  perform app.audit_ctx(null, null);
  return v_id;
end $$;

-- Cash-book entries a statement line could be: same account, same sign and amount, date within the window.
create function public.suggest_matches(p_statement uuid)
returns table (line_id uuid, ledger_entry_id uuid, date_gap int)
language sql stable security definer set search_path = '' as $$
  select l.id, e.id, abs(e.entry_date - l.line_date)::int
  from public.bank_statement_lines l
  join public.bank_statements s on s.id = l.statement_id and s.organisation_id = app.active_org()
  join public.ledger_entries e on e.account_id = s.account_id and e.organisation_id = s.organisation_id
       and e.amount = abs(l.amount) and e.direction = case when l.amount > 0 then 'in' else 'out' end
       and abs(e.entry_date - l.line_date) <= app.setting_num('reconcile.date_window_days', 3)
  where l.statement_id = p_statement and not l.ignored and not l.is_duplicate
    and app.has_permission('reconcile.manage')
    and not exists (select 1 from public.reconciliation_matches m where (m.line_id = l.id or m.ledger_entry_id = e.id) and m.unmatched_at is null)
  order by l.id, 3;
$$;

create function public.match_line(p_line uuid, p_entry uuid, p_method text default 'manual') returns uuid
language plpgsql security definer set search_path = '' as $$
declare l public.bank_statement_lines; s public.bank_statements; e public.ledger_entries; v_id uuid; v_dir text;
begin
  perform app.require_permission('reconcile.manage');
  select * into l from public.bank_statement_lines where id = p_line for update;
  if not found then raise exception 'statement line not found'; end if;
  select * into s from public.bank_statements where id = l.statement_id;
  select * into e from public.ledger_entries where id = p_entry;
  if not found then raise exception 'ledger entry not found'; end if;
  if s.status = 'reconciled' then raise exception 'this statement is already reconciled'; end if;
  if e.account_id <> s.account_id then raise exception 'that entry belongs to another account'; end if;
  v_dir := case when l.amount > 0 then 'in' else 'out' end;
  if e.amount <> abs(l.amount) or e.direction <> v_dir then
    raise exception 'amount or direction does not match' using errcode = '23514';
  end if;
  if l.ignored then raise exception 'this line is ignored'; end if;
  perform app.audit_ctx('match_line', null);
  insert into public.reconciliation_matches (line_id, ledger_entry_id, method) values (l.id, e.id, p_method) returning id into v_id;
  perform app.audit_ctx(null, null);
  return v_id;
end $$;

-- Match every line that has exactly one candidate (and that candidate has exactly one line).
create function public.auto_match(p_statement uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  perform app.require_permission('reconcile.manage');
  for r in
    select s.line_id, s.ledger_entry_id from public.suggest_matches(p_statement) s
    where (select count(*) from public.suggest_matches(p_statement) a where a.line_id = s.line_id) = 1
      and (select count(*) from public.suggest_matches(p_statement) b where b.ledger_entry_id = s.ledger_entry_id) = 1
  loop
    perform public.match_line(r.line_id, r.ledger_entry_id, 'auto'); n := n + 1;
  end loop;
  return n;
end $$;

create function public.unmatch_line(p_line uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_permission('reconcile.manage');
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'a reason is required' using errcode = '22004'; end if;
  if exists (select 1 from public.bank_statement_lines l join public.bank_statements s on s.id = l.statement_id where l.id = p_line and s.status = 'reconciled') then
    raise exception 'this statement is already reconciled';
  end if;
  perform app.audit_ctx('unmatch_line', p_reason);
  update public.reconciliation_matches set unmatched_by = auth.uid(), unmatched_at = now(), unmatch_reason = p_reason
   where line_id = p_line and unmatched_at is null;
  if not found then raise exception 'that line is not matched'; end if;
  perform app.audit_ctx(null, null);
end $$;

create function public.ignore_line(p_line uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_permission('reconcile.manage');
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'a reason is required' using errcode = '22004'; end if;
  perform app.audit_ctx('ignore_line', p_reason);
  update public.bank_statement_lines set ignored = true, ignore_reason = p_reason
   where id = p_line and not exists (select 1 from public.reconciliation_matches m where m.line_id = p_line and m.unmatched_at is null);
  if not found then raise exception 'line not found or already matched'; end if;
  perform app.audit_ctx(null, null);
end $$;

-- Close a statement once every line is matched or ignored and the arithmetic holds.
create function public.finish_reconciliation(p_statement uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.bank_statements; v_open int; v_sum numeric;
begin
  perform app.require_permission('reconcile.manage');
  select * into s from public.bank_statements where id = p_statement for update;
  if not found then raise exception 'statement not found'; end if;
  if s.status = 'reconciled' then raise exception 'already reconciled'; end if;
  select count(*) into v_open from public.bank_statement_lines l
   where l.statement_id = s.id and not l.ignored and not l.is_duplicate
     and not exists (select 1 from public.reconciliation_matches m where m.line_id = l.id and m.unmatched_at is null);
  if v_open > 0 then raise exception '% line(s) are still unmatched', v_open using errcode = '23514'; end if;
  select coalesce(sum(amount), 0) into v_sum from public.bank_statement_lines where statement_id = s.id and not is_duplicate;
  if s.opening_balance + v_sum <> s.closing_balance then
    raise exception 'statement does not add up: opening % + lines % <> closing %', s.opening_balance, v_sum, s.closing_balance using errcode = '23514';
  end if;
  perform app.audit_ctx('finish_reconciliation', null);
  update public.bank_statements set status = 'reconciled', reconciled_by = auth.uid(), reconciled_at = now() where id = s.id;
  perform app.audit_ctx(null, null);
end $$;
create function app.guard_statement() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'statements are never deleted' using errcode = '42501'; end if;
  if (new.account_id, new.period_start, new.period_end, new.opening_balance, new.closing_balance)
     is distinct from (old.account_id, old.period_start, old.period_end, old.opening_balance, old.closing_balance) or
     (old.status = 'reconciled' and new.status <> 'reconciled') then
    raise exception 'a statement cannot be edited' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger bank_statements_guard before update or delete on public.bank_statements for each row execute function app.guard_statement();
create function app.guard_statement_line() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'statement lines are never deleted' using errcode = '42501'; end if;
  if (new.statement_id, new.line_date, new.amount, new.description, new.reference) is distinct from (old.statement_id, old.line_date, old.amount, old.description, old.reference) then
    raise exception 'statement lines cannot be edited' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger bank_statement_lines_guard before update or delete on public.bank_statement_lines for each row execute function app.guard_statement_line();
create trigger reconciliation_matches_guard before delete on public.reconciliation_matches for each row execute function app.forbid_change();

create view public.v_reconciliation_status with (security_invoker = true) as
select s.id as statement_id, s.organisation_id, s.account_id, s.period_start, s.period_end, s.status,
       count(l.id)::int as lines,
       count(l.id) filter (where exists (select 1 from public.reconciliation_matches m where m.line_id = l.id and m.unmatched_at is null))::int as matched,
       count(l.id) filter (where l.ignored)::int as ignored,
       count(l.id) filter (where l.is_duplicate)::int as duplicates,
       count(l.id) filter (where not l.ignored and not l.is_duplicate
                             and not exists (select 1 from public.reconciliation_matches m where m.line_id = l.id and m.unmatched_at is null))::int as unmatched
from public.bank_statements s left join public.bank_statement_lines l on l.statement_id = s.id group by s.id;

-- Cash-book entries on a bank account that no statement line accounts for (possible missing or timing items).
create view public.v_unreconciled_entries with (security_invoker = true) as
select e.organisation_id, e.id as ledger_entry_id, e.account_id, e.entry_date, e.direction, e.amount, e.source_type, e.memo
from public.ledger_entries e join public.accounts a on a.id = e.account_id and a.type = 'bank'
where e.source_type <> 'opening' and not exists (select 1 from public.reconciliation_matches m where m.ledger_entry_id = e.id and m.unmatched_at is null);

-- ------------------------------------------------------------------ security
do $$
declare t text;
begin
  foreach t in array array['account_transfers', 'volunteer_advances', 'advance_settlements', 'bank_statements',
                           'bank_statement_lines', 'reconciliation_matches'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy tenant_isolation on public.%I as restrictive for all to authenticated using (organisation_id = app.active_org()) with check (organisation_id = app.active_org())', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function app.audit_trigger()', t || '_audit', t);
  end loop;
end $$;
create policy account_transfers_read on public.account_transfers for select to authenticated using (app.has_permission('money.read_all'));
create policy volunteer_advances_read on public.volunteer_advances for select to authenticated using (holder_id = (select auth.uid()) or app.has_permission('money.read_all'));
create policy advance_settlements_read on public.advance_settlements for select to authenticated
  using (app.has_permission('money.read_all') or exists (select 1 from public.volunteer_advances a where a.id = advance_id and a.holder_id = (select auth.uid())));
create policy bank_statements_read on public.bank_statements for select to authenticated using (app.has_permission('reconcile.manage') or app.has_permission('money.read_all'));
create policy bank_statement_lines_read on public.bank_statement_lines for select to authenticated using (app.has_permission('reconcile.manage') or app.has_permission('money.read_all'));
create policy reconciliation_matches_read on public.reconciliation_matches for select to authenticated using (app.has_permission('reconcile.manage') or app.has_permission('money.read_all'));

create trigger account_transfers_same_org before insert or update on public.account_transfers for each row execute function app.check_same_org('from_account_id:accounts', 'to_account_id:accounts', 'year_id:puja_years');
create trigger volunteer_advances_same_org before insert or update on public.volunteer_advances for each row execute function app.check_same_org('event_id:events', 'year_id:puja_years', 'account_id:accounts');
create trigger advance_settlements_same_org before insert on public.advance_settlements for each row execute function app.check_same_org('advance_id:volunteer_advances', 'category_id:expense_categories', 'returned_account_id:accounts');
create trigger bank_statements_same_org before insert on public.bank_statements for each row execute function app.check_same_org('account_id:accounts');
create trigger bank_statement_lines_same_org before insert on public.bank_statement_lines for each row execute function app.check_same_org('statement_id:bank_statements');
create trigger reconciliation_matches_same_org before insert on public.reconciliation_matches for each row execute function app.check_same_org('line_id:bank_statement_lines', 'ledger_entry_id:ledger_entries');

revoke all on public.v_advance_status, public.v_reconciliation_status, public.v_unreconciled_entries from public, anon, authenticated;
grant select on public.v_advance_status, public.v_reconciliation_status, public.v_unreconciled_entries to authenticated;
revoke all on function public.transfer_funds(uuid, uuid, numeric, date, text), public.reverse_transfer(uuid, text),
  public.issue_advance(uuid, numeric, uuid, date, uuid, text), public.settle_advance(uuid, date, numeric, uuid, numeric, uuid, text),
  public.import_bank_statement(uuid, date, date, numeric, numeric, jsonb, text), public.suggest_matches(uuid),
  public.match_line(uuid, uuid, text), public.auto_match(uuid), public.unmatch_line(uuid, text), public.ignore_line(uuid, text),
  public.finish_reconciliation(uuid) from public, anon;
grant execute on function public.transfer_funds(uuid, uuid, numeric, date, text), public.reverse_transfer(uuid, text),
  public.issue_advance(uuid, numeric, uuid, date, uuid, text), public.settle_advance(uuid, date, numeric, uuid, numeric, uuid, text),
  public.import_bank_statement(uuid, date, date, numeric, numeric, jsonb, text), public.suggest_matches(uuid),
  public.match_line(uuid, uuid, text), public.auto_match(uuid), public.unmatch_line(uuid, text), public.ignore_line(uuid, text),
  public.finish_reconciliation(uuid) to authenticated;
