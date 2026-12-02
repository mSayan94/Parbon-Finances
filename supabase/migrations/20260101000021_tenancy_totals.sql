-- dashboard_totals is SECURITY DEFINER and reads views that therefore run as their owner (no RLS),
-- so it must filter by organisation itself.
create or replace function public.dashboard_totals(p_year_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_permission('totals.read');
  if not exists (select 1 from public.puja_years where id = p_year_id and organisation_id = app.active_org()) then
    raise exception 'unknown year' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'fund', (select to_jsonb(fs) from public.v_fund_summary fs where fs.year_id = p_year_id),
    'accounts_all_time', coalesce((select jsonb_agg(to_jsonb(ab) order by ab.sort_order, ab.name)
                                    from public.v_account_balances ab
                                    join public.accounts a on a.id = ab.account_id and a.organisation_id = app.active_org()
                                   where ab.is_active), '[]'::jsonb),
    'accounts_year', coalesce((select jsonb_agg(to_jsonb(ay)) from public.v_account_balances_year ay where ay.year_id = p_year_id), '[]'::jsonb),
    'by_category', coalesce((select jsonb_agg(jsonb_build_object(
          'category_id', dc.id, 'name', dc.name, 'color', dc.color,
          'committed', x.committed, 'received', x.received) order by dc.sort_order, dc.name)
        from public.donor_categories dc
        cross join lateral (select coalesce(sum(committed_amount), 0) as committed, coalesce(sum(received), 0) as received
                            from public.v_pledge_status where year_id = p_year_id and donor_category_id = dc.id) x
        where dc.organisation_id = app.active_org() and (dc.is_active or x.committed > 0)), '[]'::jsonb),
    'budget', coalesce((select jsonb_agg(to_jsonb(b) order by b.category) from public.v_budget_vs_actual b where b.year_id = p_year_id), '[]'::jsonb)
  );
end $$;
