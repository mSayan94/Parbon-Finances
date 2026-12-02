-- Release 3: double-entry accounting.
-- Every money movement the app already records in ledger_entries (the per-account cash book) is mirrored,
-- in the same transaction, into balanced journal entries. Journals are append-only: a mistake is corrected
-- by a reversal and a new entry, never by an edit.

-- ------------------------------------------------------------------ chart of accounts
create table public.ledger_accounts (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null default app.active_org() references public.organisations (id),
  code            text not null,
  name            text not null check (btrim(name) <> ''),
  type            text not null check (type in ('asset', 'liability', 'equity', 'income', 'expense')),
  system_key      text,
  account_id      uuid references public.accounts (id),             -- the cash/bank/pass-through account this mirrors
  category_id     uuid references public.expense_categories (id),   -- the expense category this mirrors
  is_active       boolean not null default true,
  created_at      timestamptz not null default now()
);
create unique index ledger_accounts_code_uq on public.ledger_accounts (organisation_id, code);
create unique index ledger_accounts_system_uq on public.ledger_accounts (organisation_id, system_key) where system_key is not null;
create unique index ledger_accounts_account_uq on public.ledger_accounts (account_id) where account_id is not null;
create unique index ledger_accounts_category_uq on public.ledger_accounts (category_id) where category_id is not null;

create table public.journal_entries (
  id               uuid primary key default gen_random_uuid(),
  organisation_id  uuid not null default app.active_org() references public.organisations (id),
  entry_no         text not null,
  entry_date       date not null,
  year_id          uuid not null references public.puja_years (id),
  memo             text,
  source_type      text,
  source_id        uuid,
  ledger_entry_id  uuid unique references public.ledger_entries (id),
  reverses_id      uuid unique references public.journal_entries (id),
  idempotency_key  text,
  posted_by        uuid default auth.uid(),
  posted_at        timestamptz not null default now(),
  unique (organisation_id, entry_no)
);
create unique index journal_entries_idem_uq on public.journal_entries (organisation_id, idempotency_key) where idempotency_key is not null;
create index journal_entries_year_idx on public.journal_entries (year_id, entry_date);
create index journal_entries_source_idx on public.journal_entries (source_type, source_id);

create table public.journal_lines (
  id                uuid primary key default gen_random_uuid(),
  organisation_id   uuid not null default app.active_org() references public.organisations (id),
  entry_id          uuid not null references public.journal_entries (id),
  ledger_account_id uuid not null references public.ledger_accounts (id),
  debit             numeric(14,2) not null default 0 check (debit >= 0),
  credit            numeric(14,2) not null default 0 check (credit >= 0),
  memo              text,
  fund_id           uuid references public.funds (id),
  event_id          uuid references public.events (id),
  category_id       uuid references public.expense_categories (id),
  check ((debit > 0 and credit = 0) or (credit > 0 and debit = 0))
);
create index journal_lines_entry_idx on public.journal_lines (entry_id);
create index journal_lines_account_idx on public.journal_lines (ledger_account_id);

insert into public.document_kinds (kind, prefix, padding, reset_per_year) values ('journal', 'JV', 5, false) on conflict (kind) do nothing;

-- Every journal balances. Checked when the transaction commits, so a multi-line entry can be built line by line.
create function app.assert_balanced() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_dr numeric; v_cr numeric;
begin
  select coalesce(sum(debit), 0), coalesce(sum(credit), 0) into v_dr, v_cr from public.journal_lines where entry_id = new.entry_id;
  if v_dr <> v_cr then
    raise exception 'journal entry does not balance: debits % credits %', v_dr, v_cr using errcode = '23514';
  end if;
  return null;
end $$;
create constraint trigger journal_lines_balanced after insert on public.journal_lines
  deferrable initially deferred for each row execute function app.assert_balanced();

create trigger journal_entries_no_change before update or delete on public.journal_entries for each row execute function app.forbid_change();
create trigger journal_entries_no_truncate before truncate on public.journal_entries for each statement execute function app.forbid_change();
create trigger journal_lines_no_change before update or delete on public.journal_lines for each row execute function app.forbid_change();
create trigger journal_lines_no_truncate before truncate on public.journal_lines for each statement execute function app.forbid_change();
create trigger ledger_accounts_no_delete before delete on public.ledger_accounts for each row execute function app.forbid_change();

-- ------------------------------------------------------------------ ledger account helpers (explicit organisation)
create function app.next_ledger_code(p_org uuid, p_type text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_base int := case p_type when 'asset' then 1000 when 'liability' then 2000 when 'equity' then 3000 when 'income' then 4000 else 5000 end; v_n int;
begin
  select count(*) into v_n from public.ledger_accounts where organisation_id = p_org and type = p_type;
  return (v_base + v_n + 1)::text;
end $$;

create function app.ledger_acct(p_org uuid, p_key text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_type text;
begin
  select id into v_id from public.ledger_accounts where organisation_id = p_org and system_key = p_key;
  if found then return v_id; end if;
  v_type := case p_key
    when 'opening_equity' then 'equity'
    when 'donation_income' then 'income' when 'sponsorship_income' then 'income'
    when 'accounts_payable' then 'liability'
    when 'transfer_clearing' then 'asset' when 'advances_receivable' then 'asset' when 'gateway_clearing' then 'asset'
    else null end;
  if v_type is null then raise exception 'unknown system ledger account %', p_key; end if;
  insert into public.ledger_accounts (organisation_id, code, name, type, system_key)
  values (p_org, app.next_ledger_code(p_org, v_type), replace(p_key, '_', ' '), v_type, p_key) returning id into v_id;
  return v_id;
end $$;

create function app.ledger_acct_for_account(p_org uuid, p_account_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_name text;
begin
  select id into v_id from public.ledger_accounts where account_id = p_account_id;
  if found then return v_id; end if;
  select name into v_name from public.accounts where id = p_account_id;
  insert into public.ledger_accounts (organisation_id, code, name, type, account_id)
  values (p_org, app.next_ledger_code(p_org, 'asset'), v_name, 'asset', p_account_id) returning id into v_id;
  return v_id;
end $$;

create function app.ledger_acct_for_category(p_org uuid, p_category_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_name text;
begin
  select id into v_id from public.ledger_accounts where category_id = p_category_id;
  if found then return v_id; end if;
  select name into v_name from public.expense_categories where id = p_category_id;
  insert into public.ledger_accounts (organisation_id, code, name, type, category_id)
  values (p_org, app.next_ledger_code(p_org, 'expense'), v_name, 'expense', p_category_id) returning id into v_id;
  return v_id;
end $$;

create function app.mirror_account() returns trigger language plpgsql security definer set search_path = '' as $$
begin perform app.ledger_acct_for_account(new.organisation_id, new.id); return null; end $$;
create function app.mirror_category() returns trigger language plpgsql security definer set search_path = '' as $$
begin perform app.ledger_acct_for_category(new.organisation_id, new.id); return null; end $$;
create trigger accounts_ledger after insert on public.accounts for each row execute function app.mirror_account();
create trigger expense_categories_ledger after insert on public.expense_categories for each row execute function app.mirror_category();

-- ------------------------------------------------------------------ the core writer
create function app.next_journal_no(p_org uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare k public.document_kinds; v_n bigint;
begin
  select * into k from public.document_kinds where kind = 'journal';
  insert into public.document_sequences as ds (organisation_id, kind, scope_key, last_value)
  values (p_org, 'journal', '00000000-0000-0000-0000-000000000000'::uuid, 1)
  on conflict (organisation_id, kind, scope_key) do update set last_value = ds.last_value + 1
  returning last_value into v_n;
  return k.prefix || '-' || lpad(v_n::text, k.padding, '0');
end $$;

-- p_lines: [{ "account": uuid, "debit": n, "credit": n, "fund_id": uuid?, "event_id": uuid?, "category_id": uuid?, "memo": text? }]
-- A repeated idempotency key returns the entry already posted instead of posting twice.
create function app.post_journal(
  p_org uuid, p_date date, p_year_id uuid, p_memo text, p_source_type text, p_source_id uuid,
  p_ledger_entry_id uuid, p_reverses uuid, p_idem text, p_lines jsonb
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; l jsonb; v_dr numeric := 0; v_cr numeric := 0; v_n int := 0;
begin
  if p_idem is not null then
    select id into v_id from public.journal_entries where organisation_id = p_org and idempotency_key = p_idem;
    if found then return v_id; end if;
  end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    v_dr := v_dr + coalesce((l ->> 'debit')::numeric, 0);
    v_cr := v_cr + coalesce((l ->> 'credit')::numeric, 0);
    v_n := v_n + 1;
  end loop;
  if v_n < 2 then raise exception 'a journal needs at least two lines' using errcode = '23514'; end if;
  if v_dr <> v_cr then raise exception 'journal entry does not balance: debits % credits %', v_dr, v_cr using errcode = '23514'; end if;
  insert into public.journal_entries (organisation_id, entry_no, entry_date, year_id, memo, source_type, source_id,
                                      ledger_entry_id, reverses_id, idempotency_key)
  values (p_org, app.next_journal_no(p_org), p_date, p_year_id, p_memo, p_source_type, p_source_id,
          p_ledger_entry_id, p_reverses, p_idem) returning id into v_id;
  for l in select * from jsonb_array_elements(p_lines) loop
    insert into public.journal_lines (organisation_id, entry_id, ledger_account_id, debit, credit, memo, fund_id, event_id, category_id)
    values (p_org, v_id, (l ->> 'account')::uuid, coalesce((l ->> 'debit')::numeric, 0), coalesce((l ->> 'credit')::numeric, 0),
            l ->> 'memo', nullif(l ->> 'fund_id', '')::uuid, nullif(l ->> 'event_id', '')::uuid, nullif(l ->> 'category_id', '')::uuid);
  end loop;
  return v_id;
end $$;

-- ------------------------------------------------------------------ mirroring the cash book
create function app.journal_from_ledger(e public.ledger_entries) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_asset uuid; v_counter uuid; v_cat uuid; v_event uuid; v_fund uuid; v_lines jsonb;
begin
  v_asset := app.ledger_acct_for_account(e.organisation_id, e.account_id);
  case e.source_type
    when 'opening' then v_counter := app.ledger_acct(e.organisation_id, 'opening_equity');
    when 'donation_payment' then v_counter := app.ledger_acct(e.organisation_id, 'donation_income');
    when 'donor_funded_in' then v_counter := app.ledger_acct(e.organisation_id, 'donation_income');
    when 'sponsorship_payment' then v_counter := app.ledger_acct(e.organisation_id, 'sponsorship_income');
    when 'transfer' then v_counter := app.ledger_acct(e.organisation_id, 'transfer_clearing');
    when 'advance_issued' then v_counter := app.ledger_acct(e.organisation_id, 'advances_receivable');
    when 'advance_settled' then v_counter := app.ledger_acct(e.organisation_id, 'advances_receivable');
    when 'expense_payment', 'donor_funded_out' then
      select x.category_id, c.event_id, c.fund_id into v_cat, v_event, v_fund
        from public.expense_payments ep join public.expenses x on x.id = ep.expense_id
        left join public.expense_classification c on c.expense_id = x.id where ep.id = e.source_id;
      v_counter := app.ledger_acct_for_category(e.organisation_id, v_cat);
    else raise exception 'no journal mapping for source type %', e.source_type;
  end case;
  if e.direction = 'in' then
    v_lines := jsonb_build_array(
      jsonb_build_object('account', v_asset, 'debit', e.amount),
      jsonb_build_object('account', v_counter, 'credit', e.amount, 'category_id', v_cat, 'event_id', v_event, 'fund_id', v_fund));
  else
    v_lines := jsonb_build_array(
      jsonb_build_object('account', v_counter, 'debit', e.amount, 'category_id', v_cat, 'event_id', v_event, 'fund_id', v_fund),
      jsonb_build_object('account', v_asset, 'credit', e.amount));
  end if;
  return app.post_journal(e.organisation_id, e.entry_date, e.year_id, e.memo, e.source_type, e.source_id, e.id,
                          (select j.id from public.journal_entries j where j.ledger_entry_id = e.reverses_entry_id),
                          'ledger:' || e.id::text, v_lines);
end $$;

create function app.mirror_ledger_entry() returns trigger
language plpgsql security definer set search_path = '' as $$
begin perform app.journal_from_ledger(new); return null; end $$;

-- ------------------------------------------------------------------ manual journals and reversals
create function public.post_journal(p_date date, p_memo text, p_lines jsonb, p_idempotency_key text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.active_org(); v_year uuid; v_status text; l jsonb; v_lines jsonb := '[]'::jsonb; v_acct uuid;
begin
  perform app.require_permission('journal.post');
  if nullif(btrim(coalesce(p_memo, '')), '') is null then raise exception 'a memo is required' using errcode = '22004'; end if;
  select id, status into v_year, v_status from public.puja_years where organisation_id = v_org and p_date between start_date and end_date;
  if v_year is null then raise exception 'no year covers %', p_date using errcode = '22008'; end if;
  if v_status <> 'open' then raise exception 'the period is closed; reopen the year first' using errcode = '23514'; end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    select id into v_acct from public.ledger_accounts where organisation_id = v_org and code = l ->> 'account_code' and is_active;
    if v_acct is null then raise exception 'unknown or inactive ledger account %', l ->> 'account_code'; end if;
    v_lines := v_lines || jsonb_build_array((l - 'account_code') || jsonb_build_object('account', v_acct));
  end loop;
  perform app.audit_ctx('post_journal', p_memo);
  v_acct := app.post_journal(v_org, p_date, v_year, btrim(p_memo), 'manual', null, null, null, p_idempotency_key, v_lines);
  perform app.audit_ctx(null, null);
  return v_acct;
end $$;

-- Corrections: reverse, then post the right entry. Entries that mirror the cash book are reversed by voiding their source.
create function public.reverse_journal(p_entry_id uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare j public.journal_entries; v_status text; v_lines jsonb; v_id uuid;
begin
  perform app.require_permission('journal.post');
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'a reason is required' using errcode = '22004'; end if;
  select * into j from public.journal_entries where id = p_entry_id and organisation_id = app.active_org() for update;
  if not found then raise exception 'journal entry not found'; end if;
  if j.ledger_entry_id is not null then raise exception 'this entry mirrors the cash book; void its source instead' using errcode = '23514'; end if;
  if j.reverses_id is not null then raise exception 'a reversal cannot itself be reversed' using errcode = '23514'; end if;
  if exists (select 1 from public.journal_entries where reverses_id = j.id) then raise exception 'already reversed' using errcode = '23514'; end if;
  select status into v_status from public.puja_years where id = j.year_id;
  if v_status <> 'open' then raise exception 'the period is closed; reopen the year first' using errcode = '23514'; end if;
  select jsonb_agg(jsonb_build_object('account', ledger_account_id, 'debit', credit, 'credit', debit, 'fund_id', fund_id, 'event_id', event_id, 'category_id', category_id))
    into v_lines from public.journal_lines where entry_id = j.id;
  perform app.audit_ctx('reverse_journal', p_reason);
  v_id := app.post_journal(j.organisation_id, app.local_today(), j.year_id, 'reversal of ' || j.entry_no || ': ' || p_reason, 'reversal', j.id, null, j.id, null, v_lines);
  perform app.audit_ctx(null, null);
  return v_id;
end $$;

-- ------------------------------------------------------------------ reports and integrity
create view public.v_trial_balance with (security_invoker = true) as
select a.organisation_id, a.id as ledger_account_id, a.code, a.name, a.type,
       coalesce(sum(l.debit), 0)::numeric(14,2) as debit_total, coalesce(sum(l.credit), 0)::numeric(14,2) as credit_total,
       (coalesce(sum(l.debit), 0) - coalesce(sum(l.credit), 0))::numeric(14,2) as net_debit
from public.ledger_accounts a left join public.journal_lines l on l.ledger_account_id = a.id
group by a.id;

-- Income and expenditure for one year: income less expense, by account.
create function public.income_expenditure(p_year_id uuid)
returns table (code text, name text, type text, amount numeric)
language sql stable security invoker set search_path = '' as $$
  select a.code, a.name, a.type,
         (case a.type when 'income' then coalesce(sum(l.credit - l.debit), 0) else coalesce(sum(l.debit - l.credit), 0) end)::numeric
  from public.ledger_accounts a
  join public.journal_lines l on l.ledger_account_id = a.id
  join public.journal_entries j on j.id = l.entry_id and j.year_id = p_year_id
  where a.type in ('income', 'expense')
  group by a.id order by a.type desc, a.code;
$$;

-- Balance sheet as of a date: assets, liabilities, equity, and the surplus to date.
create function public.balance_sheet(p_as_of date)
returns table (section text, code text, name text, amount numeric)
language sql stable security invoker set search_path = '' as $$
  with bal as (
    select a.id, a.code, a.name, a.type,
           coalesce(sum(l.debit - l.credit), 0) as net_debit
    from public.ledger_accounts a
    left join public.journal_lines l on l.ledger_account_id = a.id
    left join public.journal_entries j on j.id = l.entry_id
    where j.entry_date <= p_as_of or j.id is null
    group by a.id)
  select 'asset', code, name, net_debit::numeric from bal where type = 'asset' and net_debit <> 0
  union all select 'liability', code, name, (-net_debit)::numeric from bal where type = 'liability' and net_debit <> 0
  union all select 'equity', code, name, (-net_debit)::numeric from bal where type = 'equity' and net_debit <> 0
  union all select 'equity', '', 'surplus to date', (-sum(net_debit))::numeric from bal where type in ('income', 'expense')
  order by 1, 2;
$$;

-- Everything that must agree with something else; ok = false means the books are wrong.
create view public.v_books_integrity with (security_invoker = true) as
select 'journal_balanced'::text as check_code, j.organisation_id, j.id::text as subject,
       (select coalesce(sum(debit), 0) - coalesce(sum(credit), 0) from public.journal_lines where entry_id = j.id) = 0 as ok
from public.journal_entries j
union all
select 'asset_matches_cash_book', a.organisation_id, a.name,
       coalesce((select sum(case direction when 'in' then amount else -amount end) from public.ledger_entries where account_id = a.account_id), 0)
       = coalesce((select sum(l.debit - l.credit) from public.journal_lines l where l.ledger_account_id = a.id), 0)
from public.ledger_accounts a where a.account_id is not null
union all
select 'every_cash_entry_has_a_journal', e.organisation_id, e.id::text,
       exists (select 1 from public.journal_entries j where j.ledger_entry_id = e.id)
from public.ledger_entries e;

-- ------------------------------------------------------------------ security
do $$
declare t text;
begin
  foreach t in array array['ledger_accounts', 'journal_entries', 'journal_lines'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy tenant_isolation on public.%I as restrictive for all to authenticated using (organisation_id = app.active_org()) with check (organisation_id = app.active_org())', t);
    execute format('create policy %I on public.%I for select to authenticated using (app.has_permission(''money.read_all'') or app.has_permission(''report.read''))', t || '_read', t);
  end loop;
end $$;
create trigger ledger_accounts_audit after insert or update or delete on public.ledger_accounts for each row execute function app.audit_trigger();
create trigger journal_entries_audit after insert on public.journal_entries for each row execute function app.audit_trigger();
-- Names can be edited (and an account retired) by whoever manages lists; codes and types cannot.
grant update (name, is_active) on public.ledger_accounts to authenticated;
create policy ledger_accounts_upd on public.ledger_accounts for update to authenticated
  using (app.has_permission('lookups.manage')) with check (app.has_permission('lookups.manage'));
create trigger ledger_accounts_tenant before update on public.ledger_accounts for each row execute function app.enforce_tenant();
create trigger journal_lines_same_org before insert on public.journal_lines for each row execute function app.check_same_org('entry_id:journal_entries', 'ledger_account_id:ledger_accounts', 'fund_id:funds', 'event_id:events', 'category_id:expense_categories');

revoke all on public.v_trial_balance, public.v_books_integrity from public, anon, authenticated;
grant select on public.v_trial_balance, public.v_books_integrity to authenticated;
revoke all on function public.post_journal(date, text, jsonb, text), public.reverse_journal(uuid, text),
  public.income_expenditure(uuid), public.balance_sheet(date) from public, anon;
grant execute on function public.post_journal(date, text, jsonb, text), public.reverse_journal(uuid, text),
  public.income_expenditure(uuid), public.balance_sheet(date) to authenticated;

-- Last on purpose: the back-fill queues deferred balance checks, and a table cannot be altered with checks pending.
-- Back-fill: accounts, categories and every existing cash-book entry, in the order they were posted.
do $$
declare a record; e public.ledger_entries;
begin
  for a in select id, organisation_id from public.accounts loop perform app.ledger_acct_for_account(a.organisation_id, a.id); end loop;
  for a in select id, organisation_id from public.expense_categories loop perform app.ledger_acct_for_category(a.organisation_id, a.id); end loop;
  for e in select * from public.ledger_entries order by seq loop perform app.journal_from_ledger(e); end loop;
end $$;
create trigger ledger_entries_journal after insert on public.ledger_entries
  for each row execute function app.mirror_ledger_entry();
