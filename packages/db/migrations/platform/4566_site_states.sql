-- What staff see of every website in their list (docs/design/part-45.md section 13; autobuild/SPEC.md
-- Q45.1208; step TWS12S01): its state and whether it waits for staff. The truth stands in the
-- tenant's database, which no SQL joins with this one, so this is a copy. The job `sites.state` writes
-- it after each change of a website and `sites.states` compares it once a day
-- (packages/server/src/sites/state-job.ts). Whether a website is shown is never read from it.
--
-- erp_client holds no privilege on the table and reaches it only through the functions below
-- (docs/HOWTO.md, "How to add a definer function"); erp_admin gets the table verbs through the default
-- privileges of 0001 (the staff list reads it, the deletion of a tenant deletes its rows). Every
-- function trusts the caller with the tenant id (tenancy.md section 3) and reaches only the rows of
-- that tenant.

create table platform.site_states (
  tenant_id uuid not null references platform.tenants (id),
  -- The site in `tenant.sites` of the tenant's database; no foreign key reaches there.
  site_id uuid not null,
  status text not null,
  stopped_code text,
  -- A version of the site is flagged and staff have not cleared it.
  flagged boolean not null,
  -- The time of the yes that is live.
  live_at timestamptz,
  -- When the copy last became another one, by the clock of this database.
  changed_at timestamptz not null default now(),
  -- When the site was read, by the clock of the tenant's database: of two readings the later counts.
  read_at timestamptz not null,
  -- How far the nightly look has come (track TWS12, step S06a): its day, the last version it looked
  -- at (null: the site is done for that day) and how many looks of that day failed.
  looked_on date,
  look_after uuid,
  look_failed int not null default 0,
  -- The tenant is part of the key, so a site id sent by one tenant can never stand in the way of
  -- another tenant's site (as in 4500).
  primary key (tenant_id, site_id),
  constraint site_states_status_check check (status in ('new', 'live', 'paused', 'stopped')),
  -- As `tenant.sites` has it (tenant migration 4502).
  constraint site_states_stopped_code_set check ((status = 'stopped') = (stopped_code is not null)),
  constraint site_states_stopped_code_check check (stopped_code ~ '^[a-z][a-z0-9_]{0,63}$'),
  constraint site_states_look_failed_check check (look_failed >= 0)
);
-- The list of staff, the newest change first: of everybody, of one tenant, and of what waits.
create index site_states_changed_idx on platform.site_states (changed_at desc, site_id);
create index site_states_tenant_idx on platform.site_states (tenant_id, changed_at desc, site_id);
create index site_states_flagged_idx on platform.site_states (changed_at desc, site_id)
  where flagged;

-- Writes what was read of a site of the tenant. `p_read_at` is `statement_timestamp()` of the tenant's
-- database, asked by a statement of its own before the rows were read: they are at least as new as it
-- says, and what a later reader did not see was committed after its reading and has an event of its
-- own. So a reading older than the stored one changes nothing and answers false, whichever of two
-- writers comes last (the conflict locks the row before it compares). `changed_at` moves only when
-- something but `read_at` is another. `TENANT_NOT_FOUND` for an unknown tenant; a closed one is known.
create function platform_api.site_state_put(
  p_tenant_id pg_catalog.uuid, p_site_id pg_catalog.uuid, p_status pg_catalog.text,
  p_stopped_code pg_catalog.text, p_flagged pg_catalog.bool, p_live_at pg_catalog.timestamptz,
  p_read_at pg_catalog.timestamptz
)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  -- The lock holds off only the deletion of the tenant: one that is under way ends first, and then
  -- there is no tenant.
  perform 1 from platform.tenants t where t.id = p_tenant_id for key share;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
  insert into platform.site_states as s
    (tenant_id, site_id, status, stopped_code, flagged, live_at, read_at)
  values (p_tenant_id, p_site_id, p_status, p_stopped_code, p_flagged, p_live_at, p_read_at)
  on conflict (tenant_id, site_id) do update
     set status = excluded.status,
         stopped_code = excluded.stopped_code,
         flagged = excluded.flagged,
         live_at = excluded.live_at,
         read_at = excluded.read_at,
         changed_at = case
           when (s.status, s.stopped_code, s.flagged, s.live_at)
                is distinct from
                (excluded.status, excluded.stopped_code, excluded.flagged, excluded.live_at)
           then now()
           else s.changed_at
         end
   where s.read_at <= excluded.read_at;
  return found;
end
$fn$;

-- Every row of the tenant, by the id of the site. An unknown tenant: no row.
create function platform_api.site_states_of(p_tenant_id pg_catalog.uuid)
returns table (
  site_id pg_catalog.uuid, status pg_catalog.text, stopped_code pg_catalog.text,
  flagged pg_catalog.bool, live_at pg_catalog.timestamptz, changed_at pg_catalog.timestamptz,
  read_at pg_catalog.timestamptz, looked_on pg_catalog.date, look_after pg_catalog.uuid,
  look_failed pg_catalog.int4
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select s.site_id, s.status, s.stopped_code, s.flagged, s.live_at, s.changed_at, s.read_at,
         s.looked_on, s.look_after, s.look_failed
    from platform.site_states s
   where s.tenant_id = p_tenant_id
   order by s.site_id
$fn$;

-- Keeps how far the look of the day `p_day` has come on a site of the tenant: the last version it
-- looked at (null: done) and how many looks of that day failed so far. False, and nothing changed,
-- when the site has no row or the row is of a later day.
create function platform_api.site_look_note(
  p_tenant_id pg_catalog.uuid, p_site_id pg_catalog.uuid, p_day pg_catalog.date,
  p_after pg_catalog.uuid, p_failed pg_catalog.int4
)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  update platform.site_states s
     set looked_on = p_day, look_after = p_after, look_failed = p_failed
   where s.tenant_id = p_tenant_id and s.site_id = p_site_id
     and p_day is not null
     and (s.looked_on is null or s.looked_on <= p_day);
  return found;
end
$fn$;

revoke all on function platform_api.site_state_put(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.bool,
  pg_catalog.timestamptz, pg_catalog.timestamptz
) from public;
revoke all on function platform_api.site_states_of(pg_catalog.uuid) from public;
revoke all on function platform_api.site_look_note(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.date, pg_catalog.uuid, pg_catalog.int4
) from public;
grant execute on function platform_api.site_state_put(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.bool,
  pg_catalog.timestamptz, pg_catalog.timestamptz
) to erp_client, erp_admin;
grant execute on function platform_api.site_states_of(pg_catalog.uuid) to erp_client, erp_admin;
grant execute on function platform_api.site_look_note(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.date, pg_catalog.uuid, pg_catalog.int4
) to erp_client, erp_admin;

-- `sites.read` for the seeded role `support` (`STAFF_ROLES`; docs/HOWTO.md, "Add a staff permission"),
-- written like 4101: only added, once. `owner` holds every name by definition; `sites.manage`,
-- `sites.switch` and `sites.mainDomain` go to nobody else.
update staff.roles
   set permissions = array(select distinct unnest(permissions || '{sites.read}')),
       version = version + 1,
       updated_at = now()
 where key = 'support'
   and not (permissions @> '{sites.read}');
