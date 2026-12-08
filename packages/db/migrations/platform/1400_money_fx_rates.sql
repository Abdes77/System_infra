-- Reference exchange rates (docs/design/part-14.md D7 and 3.1): what a provider published, public
-- data stored once for every tenant. No app role holds a privilege on the table; the client and
-- admin roles reach it only through the two functions below, SECURITY DEFINER with a fixed
-- search_path. Every table name in them is schema-qualified and aliased: a caller's temporary
-- table is searched before any schema for an unqualified name, and the OUT columns of
-- fx_rates_on are PL/pgSQL variables. History older than 120 days, and the correction of a
-- stored day, are written by the migrator role (tools/fx), never through these functions.

create table platform.fx_rates (
  provider text not null check (provider in ('ecb')),
  -- The day the provider published the rate for.
  day date not null,
  base text not null check (base ~ '^[A-Z]{3}$'),
  currency text not null check (currency ~ '^[A-Z]{3}$' and currency <> base),
  -- 1 `base` = `rate` `currency`.
  rate numeric(24,12) not null check (rate > 0),
  fetched_at timestamptz not null default now(),
  primary key (provider, day, currency)
);
-- 0001 gives erp_admin every table verb on a new platform table by default: take it back.
revoke all on platform.fx_rates from erp_admin;
revoke all on platform.fx_rates from erp_client;
revoke all on platform.fx_rates from public;

-- Stores the rates of `p_batch`, an array of {"day": "YYYY-MM-DD", "currency": "USD",
-- "rate": "1.0876"} (every value a JSON string), for provider `p_provider`, and returns how many
-- rows it inserted. A stored (provider, day, currency) is never changed: the row goes in with
-- `on conflict do nothing`. The whole batch is refused with INVALID_BATCH (the raise rolls the
-- call back, so nothing is written) when the provider is unknown, the batch is not an array or
-- holds more than 5,000 items, an item is not an object of exactly those three string keys, a
-- day is malformed, not a real date, after today (UTC), a Saturday or a Sunday, or more than
-- 120 days before today; a currency is not three capital letters or is the provider's base; a
-- rate is malformed or not above 0; or a rate differs by more than 50 % from the rate of the
-- latest earlier day of the same provider and currency at most 10 days before the item's day.
-- Items are taken in day order, so that rule also sees the items of this call stored before.
create function platform_api.fx_rates_put(p_provider text, p_batch jsonb)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, platform
as $fn$
declare
  v_base text;
  -- The UTC date: no session setting (TimeZone) moves it.
  v_today date := (now() at time zone 'utc')::date;
  v_item jsonb;
  v_day date;
  v_currency text;
  v_rate numeric;
  v_old numeric;
  v_added integer;
  v_count integer := 0;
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
       or (v_item ->> 'rate') !~ '^[0-9]{1,12}(\.[0-9]{1,12})?$' then
      raise exception 'INVALID_BATCH';
    end if;
    begin
      v_day := (v_item ->> 'day')::date;
      v_rate := (v_item ->> 'rate')::numeric;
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
    select (e.value ->> 'day')::date, e.value ->> 'currency', (e.value ->> 'rate')::numeric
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

-- The rates of the latest stored day not after `p_day`, one row per currency, the rate as text
-- without trailing zeros (`1.0876`, `150`). No row for a null day or when nothing is stored on
-- or before it; UNKNOWN_PROVIDER for a null provider or one other than `ecb`.
create function platform_api.fx_rates_on(p_provider text, p_day date)
returns table (day date, base text, currency text, rate text)
language plpgsql
security definer
set search_path = pg_catalog, platform
as $fn$
declare
  v_day date;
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
    select x.day, x.base, x.currency, trim_scale(x.rate)::text
      from platform.fx_rates x
     where x.provider = p_provider and x.day = v_day
     order by x.currency;
end
$fn$;

grant execute on function platform_api.fx_rates_put(text, jsonb) to erp_client, erp_admin;
grant execute on function platform_api.fx_rates_on(text, date) to erp_client, erp_admin;
