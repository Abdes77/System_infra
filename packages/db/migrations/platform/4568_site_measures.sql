-- How the tenants' websites do, as numbers by website and hour (docs/design/part-45.md section 13;
-- autobuild/SPEC.md Q45.1206; step TWS12S07b): how many requests there were, how many ended in an
-- error of ours, were slow or were refused as robots, and how many entries failed. No path, no address
-- and no host. Kept 72 hours (the part `sites` of the fleet tick deletes older rows); a measure and no
-- record: what cannot be written is lost.
--
-- erp_client holds no privilege on the table and reaches it only through the function below;
-- erp_admin gets the table verbs through the default privileges of 0001 (the alarms and the staff read
-- it, the tick and the deletion of a tenant delete rows).

create table platform.site_measures (
  tenant_id uuid not null references platform.tenants (id),
  -- The site in `tenant.sites` of the tenant's database; no foreign key reaches there.
  site_id uuid not null,
  -- The hour the requests were answered in, by the clock of the app that answered.
  hour timestamptz not null,
  kind text not null,
  count bigint not null,
  primary key (tenant_id, site_id, hour, kind),
  constraint site_measures_kind_check
    check (kind in ('requests', 'errors', 'slow', 'refused', 'failed_entries')),
  constraint site_measures_count_check check (count > 0)
);
-- The alarms read the newest hours of everybody, the cleaning the oldest.
create index site_measures_hour_idx on platform.site_measures (hour);

-- Adds a list of 1 to 500 counts, each `{ "tenantId", "siteId", "hour", "kind", "count" }`, and answers
-- how many rows of the table it changed. All or nothing: `INVALID_BATCH`, and nothing is written, when
-- it is no such list, or when an hour is no whole hour, more than a day old or still to come (a minute
-- is let pass, for clocks differ). Left out without an error, for what happened meanwhile is nobody's
-- mistake: a pair of tenant and site without a name in `site_domains`, and a tenant whose row is locked
-- by its deletion, for which nothing here ever waits.
-- The rows are taken in the order of the key, so two calls with the same websites never wait for each
-- other in a circle. The commit does not wait for the disk, as for `door_count`.
create function platform_api.site_measures_add(p_rows pg_catalog.jsonb)
returns pg_catalog.int4
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_added pg_catalog.int4;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array'
    or jsonb_array_length(p_rows) not between 1 and 500
  then
    raise exception 'INVALID_BATCH';
  end if;
  -- The forms first and alone: nothing is cast that was not looked at.
  if exists (
    select from jsonb_array_elements(p_rows) r
     where jsonb_typeof(r) <> 'object'
        or coalesce(r ->> 'tenantId', '') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        or coalesce(r ->> 'siteId', '') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        or coalesce(r ->> 'hour', '') !~ '^20[0-9]{2}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])T([01][0-9]|2[0-3]):00:00\.000Z$'
        or coalesce(r ->> 'kind', '') not in ('requests', 'errors', 'slow', 'refused', 'failed_entries')
        or coalesce(r ->> 'count', '') !~ '^[1-9][0-9]{0,8}$'
  ) then
    raise exception 'INVALID_BATCH';
  end if;
  begin
    if exists (
      select from jsonb_array_elements(p_rows) r
       where (r ->> 'hour')::pg_catalog.timestamptz
             not between date_trunc('hour', now()) - interval '24 hours' and now() + interval '1 minute'
    ) then
      raise exception 'INVALID_BATCH';
    end if;
  exception
    -- A day that is none, as the 31st of February.
    when datetime_field_overflow then raise exception 'INVALID_BATCH';
  end;
  perform set_config('synchronous_commit', 'off', true);
  with given as materialized (
    select (r ->> 'tenantId')::pg_catalog.uuid as tenant_id,
           (r ->> 'siteId')::pg_catalog.uuid as site_id,
           (r ->> 'hour')::pg_catalog.timestamptz as hour,
           r ->> 'kind' as kind,
           sum((r ->> 'count')::pg_catalog.int8)::pg_catalog.int8 as n
      from jsonb_array_elements(p_rows) r
     group by 1, 2, 3, 4
  ), there as materialized (
    select t.id from platform.tenants t
     where t.id in (select g.tenant_id from given g)
     order by t.id
       for key share skip locked
  )
  insert into platform.site_measures as m (tenant_id, site_id, hour, kind, count)
  select g.tenant_id, g.site_id, g.hour, g.kind, g.n
    from given g
    join there on there.id = g.tenant_id
   where exists (select from platform.site_domains d
                  where d.tenant_id = g.tenant_id and d.site_id = g.site_id)
   order by g.tenant_id, g.site_id, g.hour, g.kind
  on conflict (tenant_id, site_id, hour, kind) do update set count = m.count + excluded.count;
  get diagnostics v_added = row_count;
  return v_added;
end
$fn$;

revoke all on function platform_api.site_measures_add(pg_catalog.jsonb) from public;
grant execute on function platform_api.site_measures_add(pg_catalog.jsonb) to erp_client, erp_admin;

-- The reports of 4565 as staff read and clean them: the newest of everybody in whatever state, the
-- e-mail addresses that are left, and the open reports the alarm counts.
create index site_reports_at_idx on platform.site_reports (at desc, id);
create index site_reports_email_idx on platform.site_reports (at) where email is not null;
create index site_reports_alarm_idx on platform.site_reports (tenant_id, site_id, at)
  where state = 'open' and new_sender;
