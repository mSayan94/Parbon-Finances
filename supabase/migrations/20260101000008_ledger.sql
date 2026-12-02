-- Books: the append-only ledger and gapless document numbers.

create table public.ledger_entries (
  id                uuid primary key default gen_random_uuid(),
  seq               bigint generated always as identity,        -- deterministic order
  year_id           uuid not null references public.puja_years (id),
  account_id        uuid not null references public.accounts (id),
  entry_date        date not null,
  direction         text not null check (direction in ('in', 'out')),
  amount            numeric(14,2) not null check (amount > 0),
  source_type       text not null check (source_type in
                      ('opening', 'donation_payment', 'expense_payment', 'donor_funded_in', 'donor_funded_out')),
  source_id         uuid,
  reverses_entry_id uuid unique references public.ledger_entries (id),
  memo              text,
  created_by        uuid default auth.uid(),
  created_at        timestamptz not null default now()
);
create index ledger_year_account_idx on public.ledger_entries (year_id, account_id);
create index ledger_source_idx on public.ledger_entries (source_type, source_id);
-- One opening entry per account per year.
create unique index ledger_opening_uq on public.ledger_entries (year_id, account_id)
  where source_type = 'opening' and reverses_entry_id is null;

create table public.document_sequences (
  kind       text not null references public.document_kinds (kind),
  scope_key  uuid not null,              -- the year, or the zero uuid when the pattern does not reset
  last_value bigint not null default 0,
  primary key (kind, scope_key)
);

-- Row-locked counter: the number rolls back with the transaction, so none is skipped.
create function app.next_doc_no(p_kind text, p_year_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare k public.document_kinds; v_label text; v_n bigint;
begin
  select * into k from public.document_kinds where kind = p_kind;
  if not found then raise exception 'unknown document kind %', p_kind; end if;
  select label into v_label from public.puja_years where id = p_year_id;
  insert into public.document_sequences as ds (kind, scope_key, last_value)
  values (p_kind, case when k.reset_per_year then p_year_id else '00000000-0000-0000-0000-000000000000'::uuid end, 1)
  on conflict (kind, scope_key) do update set last_value = ds.last_value + 1
  returning last_value into v_n;
  return k.prefix || '-' || case when k.reset_per_year then v_label || '-' else '' end || lpad(v_n::text, k.padding, '0');
end $$;

-- Internal ledger writer.
create function app.post_ledger(
  p_year_id uuid, p_account_id uuid, p_date date, p_direction text, p_amount numeric,
  p_source_type text, p_source_id uuid, p_memo text, p_reverses uuid default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  insert into public.ledger_entries
    (year_id, account_id, entry_date, direction, amount, source_type, source_id, reverses_entry_id, memo, created_by)
  values (p_year_id, p_account_id, p_date, p_direction, p_amount, p_source_type, p_source_id, p_reverses, p_memo, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

-- Reverse every not-yet-reversed entry of a source (opposite direction, same account).
create function app.reverse_source(p_source_id uuid, p_date date, p_memo text) returns int
language plpgsql security definer set search_path = '' as $$
declare e public.ledger_entries; n int := 0;
begin
  for e in
    select le.* from public.ledger_entries le
    where le.source_id = p_source_id and le.reverses_entry_id is null
      and not exists (select 1 from public.ledger_entries r where r.reverses_entry_id = le.id)
    order by le.seq
  loop
    perform app.post_ledger(e.year_id, e.account_id, p_date,
      case e.direction when 'in' then 'out' else 'in' end, e.amount, e.source_type, e.source_id, p_memo, e.id);
    n := n + 1;
  end loop;
  return n;
end $$;
