-- Shared validation used by the workflow functions.

create function app.check_amount(p_amount numeric) returns void
language plpgsql stable security definer set search_path = '' as $$
declare v_min numeric := app.setting_num('amount.min', 0.01); v_max numeric := app.setting_num('amount.max');
begin
  if p_amount is null or p_amount <= 0 then
    raise exception 'amount must be greater than zero' using errcode = '22003';
  end if;
  if p_amount < v_min then raise exception 'amount is below the minimum of %', v_min using errcode = '22003'; end if;
  if v_max is not null and p_amount > v_max then
    raise exception 'amount is above the maximum of %', v_max using errcode = '22003';
  end if;
end $$;

-- A business date must exist, sit inside the year, and not be too far ahead.
create function app.check_date(p_date date, p_year_id uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
declare y public.puja_years;
begin
  if p_date is null then raise exception 'a date is required' using errcode = '22004'; end if;
  select * into y from public.puja_years where id = p_year_id;
  if not found then raise exception 'unknown puja year'; end if;
  if y.status <> 'open' then raise exception 'puja year % is closed', y.label using errcode = '55000'; end if;
  if app.setting_bool('date.window_enforced', true) and (p_date < y.start_date or p_date > y.end_date) then
    raise exception 'date % is outside the year (% to %)', p_date, y.start_date, y.end_date using errcode = '22008';
  end if;
  if p_date > app.local_today() + app.setting_num('date.future_allowance_days', 0)::int then
    raise exception 'date % is in the future', p_date using errcode = '22008';
  end if;
end $$;

create function app.has_active_proof(p_kind text, p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.attachments a
    where a.superseded_by is null and a.removed_at is null
      and case p_kind
            when 'donation_payment' then a.donation_payment_id = p_id
            when 'expense' then a.expense_id = p_id
            when 'expense_payment' then a.expense_payment_id = p_id
          end);
$$;
