-- Monthly turnover on the platforms: what drivers earned on Bolt and Uber (as recorded in their weekly settlements,
-- after the platforms' own fees), next to what the fleet kept from it (rent + commission). A week counts in the
-- month its Monday falls in, like profit.
create or replace function public.fleet_turnover(p_from date, p_to date, p_currency text)
returns table (month date, bolt double precision, uber double precision, fleet_income double precision, drivers integer, weeks integer)
language sql
stable
set search_path = ''
as $$
  select date_trunc('month', s.week_start)::date as month,
    coalesce(sum(public.convert_currency(s.bolt_earnings, s.currency, p_currency, s.week_start)), 0),
    coalesce(sum(public.convert_currency(s.uber_earnings, s.currency, p_currency, s.week_start)), 0),
    coalesce(sum(public.convert_currency(s.vehicle_rent + s.fleet_commission, s.currency, p_currency, s.week_start)), 0),
    count(distinct s.driver_id)::integer,
    count(*)::integer
  from public.weekly_settlements s
  where s.week_start between p_from and p_to
  group by 1
  order by 1;
$$;
revoke all on function public.fleet_turnover(date, date, text) from public, anon;
grant execute on function public.fleet_turnover(date, date, text) to authenticated;
