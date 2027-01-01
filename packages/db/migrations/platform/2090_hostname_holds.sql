-- Which names of a customer's own a workspace has held (keeper's repairs 19; docs/THREAT_MODEL.md,
-- row PD-10). A name that another workspace held before is given to a new one only after a proof
-- tied to that workspace (packages/server/src/domain-proof.ts); this table says which names those
-- are, for the workspace names, the portal names and any later kind alike.
--
-- It holds no name: `name_hash` is an HMAC-SHA256 of the name under a key the database does not
-- have, in hex. `tenant_id` is the workspace that held the name last, so that it takes its own name
-- back without a proof; it becomes null when that workspace is deleted. The row itself stays on
-- purpose: a customer that left may leave its DNS record behind, and what remains is the keyed hash
-- and the time.
--
-- Additive: no function of 0126, 2002 to 2004 or 3111 is re-created, so a file that re-creates one
-- of them can be applied before or after this one.
create table platform.hostname_holds (
  name_hash text primary key,
  tenant_id uuid references platform.tenants (id) on delete set null,
  held_at timestamptz not null default now(),
  constraint hostname_holds_name_hash_check check (name_hash ~ '^[0-9a-f]{64}$')
);
-- For the deletion of a tenant, which looks for the rows that name it.
create index hostname_holds_tenant_idx on platform.hostname_holds (tenant_id);

-- 0001 gives erp_admin every table verb on a new platform table by default: take it back. Nobody
-- but the two functions reads or writes the table.
revoke all on platform.hostname_holds from erp_admin;
revoke all on platform.hostname_holds from erp_client;
revoke all on platform.hostname_holds from public;

-- Notes that the tenant holds the name of the hash now. The same holder is written again only when
-- the row is older than a day (the periodic check calls this every hour). An unknown tenant writes
-- nothing: false. `p_as_of` is when the caller saw the tenant hold the name (null: now): what another
-- tenant noted after that stands, so a caller that is late never takes a name back.
create function platform_api.hostname_hold(
  p_tenant_id pg_catalog.uuid, p_name_hash pg_catalog.text, p_as_of pg_catalog.timestamptz
)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  perform 1 from platform.tenants t where t.id = p_tenant_id for key share;
  if not found then
    return false;
  end if;
  insert into platform.hostname_holds as h (name_hash, tenant_id, held_at)
  values (p_name_hash, p_tenant_id, now())
  on conflict (name_hash) do update
    set tenant_id = excluded.tenant_id, held_at = excluded.held_at
    where case when h.tenant_id is distinct from excluded.tenant_id
               then h.held_at <= coalesce(p_as_of, now())
               else h.held_at < now() - '1 day'::pg_catalog.interval end;
  return true;
end
$fn$;

-- Whether somebody other than the tenant held the name of the hash last, a workspace deleted since
-- included. It does not say who.
create function platform_api.hostname_held_by_other(
  p_tenant_id pg_catalog.uuid, p_name_hash pg_catalog.text
)
returns pg_catalog.bool
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select exists (
    select 1 from platform.hostname_holds h
     where h.name_hash = p_name_hash and h.tenant_id is distinct from p_tenant_id
  )
$fn$;

-- erp_admin too: 0001 gives it every new function of the schema by default.
revoke all on function platform_api.hostname_hold(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.timestamptz
) from public, erp_admin;
revoke all on function platform_api.hostname_held_by_other(pg_catalog.uuid, pg_catalog.text)
  from public, erp_admin;
grant execute on function platform_api.hostname_hold(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.timestamptz
) to erp_client;
grant execute on function platform_api.hostname_held_by_other(pg_catalog.uuid, pg_catalog.text)
  to erp_client;
