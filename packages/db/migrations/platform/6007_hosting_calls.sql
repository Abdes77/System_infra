-- Which calls to the hosting about a customer's name are under way (keeper's repairs 65). The server
-- (packages/server/src/domain-calls.ts) notes a call before it asks and takes the note back once the
-- hosting answered; a note nobody takes back runs out. While a note stands no other workspace gets the
-- name, as the name of a workspace, a portal or a website: `HOSTNAME_TAKEN`, as while the row was there.
-- The workspace the call is for is not held up.
--
-- Additive: one table, one trigger on each of the three tables of names, two functions. No function that
-- gives a name is re-created; the trigger takes the lock per name they take (4500), so a note and a new
-- row of the same name never pass each other. A free address (`subdomain`) is not looked
-- at: none of the calls noted here is about one.
create table platform.hosting_calls (
  id uuid primary key,
  -- Whom the call is for; null once that workspace is deleted, and then it is everybody else's note.
  tenant_id uuid references platform.tenants (id) on delete set null,
  hostname text not null,
  until timestamptz not null
);
create index hosting_calls_hostname_idx on platform.hosting_calls (hostname);
create index hosting_calls_tenant_idx on platform.hosting_calls (tenant_id);

-- Nobody but the functions below and the deletion of a tenant reads or writes the table.
revoke all on platform.hosting_calls from public;
revoke all on platform.hosting_calls from erp_client;
revoke all on platform.hosting_calls from erp_admin;
grant select, delete on platform.hosting_calls to erp_admin;

-- Runs as whoever writes the row: the functions that give a name (their owner), or erp_admin.
create function platform.hostname_not_under_way() returns trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('platform.hostname:' || new.hostname, 0)
  );
  if exists (
    select 1 from platform.hosting_calls c
     where c.hostname = new.hostname and c.tenant_id is distinct from new.tenant_id
       and c.until > pg_catalog.clock_timestamp()
  ) then
    raise exception 'HOSTNAME_TAKEN';
  end if;
  return new;
end
$fn$;

revoke all on function platform.hostname_not_under_way() from public;

create trigger hostname_not_under_way before insert on platform.tenant_domains
  for each row when (new.kind = 'custom') execute function platform.hostname_not_under_way();
create trigger hostname_not_under_way before insert on platform.portal_domains
  for each row execute function platform.hostname_not_under_way();
create trigger hostname_not_under_way before insert on platform.site_domains
  for each row when (new.kind = 'custom') execute function platform.hostname_not_under_way();

-- Notes the call `p_call` about the name for `p_seconds`; the same call again: from now on. False, and
-- nothing noted, when the name is another workspace's by now or the workspace is not there.
create function platform_api.hosting_call_begin(
  p_tenant_id pg_catalog.uuid, p_hostname pg_catalog.text, p_call pg_catalog.uuid,
  p_seconds pg_catalog.int4
)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if p_hostname is null or p_hostname = '' or length(p_hostname) > 253 or p_call is null
     or p_seconds is null or p_seconds < 1 or p_seconds > 600 then
    raise exception 'INVALID_LEASE';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('platform.hostname:' || p_hostname, 0)
  );
  -- Before any note is touched, as the deletion of the tenant does it.
  perform 1 from platform.tenants t where t.id = p_tenant_id for key share;
  if not found then
    return false;
  end if;
  -- What ran out, whoever's it was, but for what somebody else is taking away now.
  delete from platform.hosting_calls c
   where c.id in (
     select o.id from platform.hosting_calls o
      where o.until <= pg_catalog.clock_timestamp() and o.id <> p_call
      order by o.id
      limit 100
        for update skip locked
   );
  if exists (select 1 from platform.tenant_domains d
              where d.hostname = p_hostname and d.tenant_id <> p_tenant_id)
     or exists (select 1 from platform.portal_domains d
                 where d.hostname = p_hostname and d.tenant_id <> p_tenant_id)
     or exists (select 1 from platform.site_domains d
                 where d.hostname = p_hostname and d.tenant_id <> p_tenant_id) then
    return false;
  end if;
  insert into platform.hosting_calls as c (id, tenant_id, hostname, until)
  values (p_call, p_tenant_id, p_hostname,
          pg_catalog.clock_timestamp() + pg_catalog.make_interval(secs => p_seconds))
  on conflict (id) do update set until = excluded.until
   where c.tenant_id = p_tenant_id and c.hostname = p_hostname;
  return found;
end
$fn$;

-- Takes the tenant's note back: the hosting answered. No such note is no error.
create function platform_api.hosting_call_end(
  p_tenant_id pg_catalog.uuid, p_call pg_catalog.uuid
)
returns void
language sql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  delete from platform.hosting_calls c where c.id = p_call and c.tenant_id = p_tenant_id
$fn$;

-- erp_admin too: 0001 gives it every new function of the schema by default.
revoke all on function platform_api.hosting_call_begin(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.uuid, pg_catalog.int4
) from public, erp_admin;
revoke all on function platform_api.hosting_call_end(pg_catalog.uuid, pg_catalog.uuid)
  from public, erp_admin;
grant execute on function platform_api.hosting_call_begin(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.uuid, pg_catalog.int4
) to erp_client;
grant execute on function platform_api.hosting_call_end(pg_catalog.uuid, pg_catalog.uuid)
  to erp_client;
