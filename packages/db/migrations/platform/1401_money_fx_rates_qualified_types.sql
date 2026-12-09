-- Hardens the two reference-rate functions of 1400_money_fx_rates.sql (docs/design/part-14.md 3.1)
-- against two things a caller controls in its own session. The rules they apply are unchanged.
--
-- 1. Type names. With `search_path = pg_catalog, platform` the caller's temporary schema is still
--    searched first for an unqualified relation or TYPE name. 1400 qualified every table but no
--    type: a caller who created the type `pg_temp.date` and a cast to it with a function of its
--    own had that function run inside fx_rates_put, as the owner of the function (erp_migrator).
--    Every type name in the bodies below is written `pg_catalog.<type>`, in the declarations and
--    in the casts, so no name in them is looked up in the temporary schema. The search_path
--    stays the value docs/contracts/tenancy.md §3 fixes.
-- 2. The rate pattern. 1400 wrote the decimal point as `\.` in an ordinary string. A caller who
--    set `standard_conforming_strings = off` had it read as `.` (any character), so `1e3`, `0x10`
--    and `1_5` passed as rates. The point is `[.]` now: no setting changes what it means.
--
-- `create or replace` keeps the owner and the grants; the grants are restated by name all the same.

create or replace function platform_api.fx_rates_put(p_provider pg_catalog.text, p_batch pg_catalog.jsonb)
returns pg_catalog.int4
language plpgsql
security definer
set search_path = pg_catalog, platform
as $fn$
declare
  v_base pg_catalog.text;
  -- The UTC date: no session setting (TimeZone) moves it.
  v_today pg_catalog.date := (now() at time zone 'utc')::pg_catalog.date;
  v_item pg_catalog.jsonb;
  v_day pg_catalog.date;
  v_currency pg_catalog.text;
  v_rate pg_catalog.numeric;
  v_old pg_catalog.numeric;
  v_added pg_catalog.int4;
  v_count pg_catalog.int4 := 0;
begin
  v_base := case p_provider when 'ecb' then 'EUR' end;
  if v_base is null then
    raise exception 'INVALID_BATCH';
  end if;
  if p_batch is null or jsonb_typeof(p_batch) <> 'array' or jsonb_array_length(p_batch) > 5000 then
    raise exception 'INVALID_BATCH';
  end if;

  -- Every item is checked before anything is written.
  for v_item in select e.value from jsonb_array_elements(p_batch) e loop
    if jsonb_typeof(v_item) <> 'object'
       or (select count(*) from jsonb_object_keys(v_item) k) <> 3
       or jsonb_typeof(v_item -> 'day') is distinct from 'string'
       or jsonb_typeof(v_item -> 'currency') is distinct from 'string'
       or jsonb_typeof(v_item -> 'rate') is distinct from 'string' then
      raise exception 'INVALID_BATCH';
    end if;
    if (v_item ->> 'day') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       or (v_item ->> 'currency') !~ '^[A-Z]{3}$'
       or (v_item ->> 'currency') = v_base
       or (v_item ->> 'rate') !~ '^[0-9]{1,12}([.][0-9]{1,12})?$' then
      raise exception 'INVALID_BATCH';
    end if;
    begin
      v_day := (v_item ->> 'day')::pg_catalog.date;
      v_rate := (v_item ->> 'rate')::pg_catalog.numeric;
    exception when invalid_text_representation or datetime_field_overflow
                   or invalid_datetime_format or numeric_value_out_of_range then
      raise exception 'INVALID_BATCH';
    end;
    if v_day > v_today
       or v_day < v_today - 120
       or extract(isodow from v_day) in (6, 7)
       or v_rate <= 0 then
      raise exception 'INVALID_BATCH';
    end if;
  end loop;

  -- In day order, so the 50 % rule sees the earlier days of this call once they are stored.
  for v_day, v_currency, v_rate in
    select (e.value ->> 'day')::pg_catalog.date, e.value ->> 'currency',
           (e.value ->> 'rate')::pg_catalog.numeric
      from jsonb_array_elements(p_batch) e
     order by 1, 2
  loop
    v_old := null;
    select x.rate into v_old
      from platform.fx_rates x
     where x.provider = p_provider
       and x.currency = v_currency
       and x.day < v_day
       and x.day >= v_day - 10
     order by x.day desc
     limit 1;
    if v_old is not null and abs(v_rate - v_old) > v_old * 0.5 then
      raise exception 'INVALID_BATCH';
    end if;
    insert into platform.fx_rates as x (provider, day, base, currency, rate)
    values (p_provider, v_day, v_base, v_currency, v_rate)
    on conflict do nothing;
    get diagnostics v_added = row_count;
    v_count := v_count + v_added;
  end loop;
  return v_count;
end
$fn$;

create or replace function platform_api.fx_rates_on(p_provider pg_catalog.text, p_day pg_catalog.date)
returns table (day pg_catalog.date, base pg_catalog.text, currency pg_catalog.text, rate pg_catalog.text)
language plpgsql
security definer
set search_path = pg_catalog, platform
as $fn$
declare
  v_day pg_catalog.date;
begin
  if p_provider is null or p_provider <> 'ecb' then
    raise exception 'UNKNOWN_PROVIDER';
  end if;
  if p_day is null then
    return;
  end if;
  select max(x.day) into v_day
    from platform.fx_rates x
   where x.provider = p_provider and x.day <= p_day;
  if v_day is null then
    return;
  end if;
  return query
    select x.day, x.base, x.currency, trim_scale(x.rate)::pg_catalog.text
      from platform.fx_rates x
     where x.provider = p_provider and x.day = v_day
     order by x.currency;
end
$fn$;

grant execute on function platform_api.fx_rates_put(text, jsonb) to erp_client, erp_admin;
grant execute on function platform_api.fx_rates_on(text, date) to erp_client, erp_admin;
