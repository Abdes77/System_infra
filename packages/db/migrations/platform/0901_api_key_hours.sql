-- The use of the API keys per UTC hour (track T09A, docs/design/part-09.md section 3.1): calls,
-- errors and at most five caller addresses of one key in one hour. It lives in the platform
-- database; erp_client holds no privilege on the table and reaches it only through the three
-- functions below (docs/HOWTO.md, "How to add a definer function": pg_temp last, every type
-- schema-qualified, granted by name); erp_admin gets the table verbs through the default
-- privileges of 0001 (the tenant deletion removes the tenant's rows). Each function takes a tenant
-- id, trusts the caller with it (docs/contracts/tenancy.md §3) and reaches only that tenant's rows.
create table platform.api_key_hours (
  tenant_id uuid not null references platform.tenants (id),
  key_id uuid not null,
  hour timestamptz not null,
  calls int not null default 0,
  errors int not null default 0,
  addresses text[] not null default '{}',
  primary key (tenant_id, key_id, hour)
);

-- Adds calls and errors to the row of one key and hour, in one upsert, so calls at the same moment
-- all count. `INVALID_HOUR` unless the hour is a whole UTC hour; `INVALID_COUNT` for a missing or
-- negative count. An address is cut to 64 characters and added when it is not stored already and
-- fewer than five are.
create function platform_api.api_key_usage_add(
  p_tenant_id pg_catalog.uuid,
  p_key_id pg_catalog.uuid,
  p_hour pg_catalog.timestamptz,
  p_calls pg_catalog.int4,
  p_errors pg_catalog.int4,
  p_address pg_catalog.text
)
returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_address pg_catalog.text := left(p_address, 64);
begin
  if p_hour is null or not isfinite(p_hour) or p_hour <> date_trunc('hour', p_hour, 'UTC') then
    raise exception 'INVALID_HOUR';
  end if;
  if p_calls is null or p_errors is null or p_calls < 0 or p_errors < 0 then
    raise exception 'INVALID_COUNT';
  end if;
  insert into platform.api_key_hours as h (tenant_id, key_id, hour, calls, errors, addresses)
  values (
    p_tenant_id, p_key_id, p_hour, p_calls, p_errors,
    array_remove(array[v_address], null)
  )
  on conflict (tenant_id, key_id, hour) do update
    set calls = h.calls + excluded.calls,
        errors = h.errors + excluded.errors,
        addresses = case
          when v_address is null or v_address = any (h.addresses) or cardinality(h.addresses) >= 5
            then h.addresses
          else array_append(h.addresses, v_address)
        end;
end
$fn$;

-- The tenant's rows with `p_from <= hour < p_to`, by key and hour. `INVALID_RANGE` for a missing
-- bound, a range over 35 days (of 24 hours, whatever the session time zone) or an end before the
-- start.
create function platform_api.api_key_usage_of(
  p_tenant_id pg_catalog.uuid,
  p_from pg_catalog.timestamptz,
  p_to pg_catalog.timestamptz
)
returns table (
  key_id pg_catalog.uuid,
  hour pg_catalog.timestamptz,
  calls pg_catalog.int4,
  errors pg_catalog.int4,
  addresses pg_catalog.text[]
)
language plpgsql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if p_from is null or p_to is null or p_to < p_from
     or p_to - p_from > '35 days'::pg_catalog.interval then
    raise exception 'INVALID_RANGE';
  end if;
  return query
    select h.key_id, h.hour, h.calls, h.errors, h.addresses
      from platform.api_key_hours h
     where h.tenant_id = p_tenant_id and h.hour >= p_from and h.hour < p_to
     order by h.key_id, h.hour;
end
$fn$;

-- Deletes the tenant's rows older than 100 days (of 24 hours), the oldest first, at most 5,000 a
-- call, and answers how many.
create function platform_api.api_key_usage_prune(p_tenant_id pg_catalog.uuid)
returns pg_catalog.int4
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_deleted pg_catalog.int4;
begin
  delete from platform.api_key_hours h
   where h.tenant_id = p_tenant_id
     and (h.key_id, h.hour) in (
       select o.key_id, o.hour
         from platform.api_key_hours o
        where o.tenant_id = p_tenant_id
          and o.hour < now() - '2400 hours'::pg_catalog.interval
        order by o.hour, o.key_id
        limit 5000
     );
  get diagnostics v_deleted = row_count;
  return v_deleted;
end
$fn$;

alter function platform_api.api_key_usage_add(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.timestamptz, pg_catalog.int4, pg_catalog.int4,
  pg_catalog.text
) owner to erp_migrator;
alter function platform_api.api_key_usage_of(
  pg_catalog.uuid, pg_catalog.timestamptz, pg_catalog.timestamptz
) owner to erp_migrator;
alter function platform_api.api_key_usage_prune(pg_catalog.uuid) owner to erp_migrator;
revoke all on function platform_api.api_key_usage_add(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.timestamptz, pg_catalog.int4, pg_catalog.int4,
  pg_catalog.text
) from public;
revoke all on function platform_api.api_key_usage_of(
  pg_catalog.uuid, pg_catalog.timestamptz, pg_catalog.timestamptz
) from public;
revoke all on function platform_api.api_key_usage_prune(pg_catalog.uuid) from public;
grant execute on function platform_api.api_key_usage_add(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.timestamptz, pg_catalog.int4, pg_catalog.int4,
  pg_catalog.text
) to erp_client, erp_admin;
grant execute on function platform_api.api_key_usage_of(
  pg_catalog.uuid, pg_catalog.timestamptz, pg_catalog.timestamptz
) to erp_client, erp_admin;
grant execute on function platform_api.api_key_usage_prune(pg_catalog.uuid)
  to erp_client, erp_admin;
