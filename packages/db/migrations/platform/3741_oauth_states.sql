-- OAuth flows in progress (track TOAU, docs/design/part-37.md section 3, autobuild/SPEC.md Q37.61):
-- the vendor's callback reaches the app host and names no tenant until its state is found, so the
-- one-time states live here, in the platform database. Only the SHA-256 (hex) of a state is
-- stored, never the state; the PKCE code verifier only sealed (the connection secret box of
-- packages/server/src/connectors/secret-box.ts), never in clear. A row lives 10 minutes.
-- erp_client holds no privilege on the table and reaches it only through the three functions
-- below (docs/HOWTO.md, "How to add a definer function": pg_temp last, every type
-- schema-qualified, granted by name); erp_admin gets the table verbs through the default
-- privileges of 0001 (the tenant deletion removes the tenant's rows).
create table platform.oauth_states (
  state_hash text primary key,
  tenant_id uuid not null references platform.tenants (id),
  connection_id uuid not null,
  code_verifier_box jsonb not null,
  created_at timestamptz not null default now(),
  constraint oauth_states_hash_check check (state_hash ~ '^[0-9a-f]{64}$'),
  constraint oauth_states_box_check check (
    jsonb_typeof(code_verifier_box) = 'object' and octet_length(code_verifier_box::text) <= 2048
  )
);
create index oauth_states_tenant_idx on platform.oauth_states (tenant_id, created_at);

-- Stores a new state of the tenant's connection. An unknown or closed tenant: `TENANT_NOT_FOUND`
-- (the tenant row is locked against its deletion, as `inbox_route_claim` does). The tenant's rows
-- older than 10 minutes go first; then `OAUTH_STATE_LIMIT` when the tenant holds 20 live rows
-- already. A hash that is stored already raises the unique violation: a state is never
-- overwritten. Trusts the caller with the tenant id (docs/contracts/tenancy.md §3) and touches
-- only that tenant's rows.
create function platform_api.oauth_state_put(
  p_state_hash pg_catalog.text,
  p_tenant_id pg_catalog.uuid,
  p_connection_id pg_catalog.uuid,
  p_verifier_box pg_catalog.jsonb
)
returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_live pg_catalog.int4;
begin
  perform 1 from platform.tenants t
    where t.id = p_tenant_id and t.status = 'active'
      for no key update;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
  delete from platform.oauth_states s
   where s.tenant_id = p_tenant_id
     and s.created_at <= pg_catalog.now() - '10 minutes'::pg_catalog.interval;
  select pg_catalog.count(*)::pg_catalog.int4 into v_live
    from platform.oauth_states s
   where s.tenant_id = p_tenant_id;
  if v_live >= 20 then
    raise exception 'OAUTH_STATE_LIMIT';
  end if;
  insert into platform.oauth_states (state_hash, tenant_id, connection_id, code_verifier_box)
  values (p_state_hash, p_tenant_id, p_connection_id, p_verifier_box);
end
$fn$;

-- The row of a state, consumed: deleted in one statement, so of two takes of one hash at once
-- exactly one gets it. Answered only when it is less than 10 minutes old and its tenant is active;
-- an expired row is deleted all the same and nothing is answered; an unknown hash answers nothing.
create function platform_api.oauth_state_take(p_state_hash pg_catalog.text)
returns table (
  tenant_id pg_catalog.uuid,
  connection_id pg_catalog.uuid,
  code_verifier_box pg_catalog.jsonb
)
language sql
volatile
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  with taken as (
    delete from platform.oauth_states s
     where s.state_hash = p_state_hash
    returning s.tenant_id, s.connection_id, s.code_verifier_box, s.created_at
  )
  select k.tenant_id, k.connection_id, k.code_verifier_box
    from taken k
    join platform.tenants t on t.id = k.tenant_id and t.status = 'active'
   where k.created_at > pg_catalog.now() - '10 minutes'::pg_catalog.interval
$fn$;

-- The row of a state, not consumed (no delete, no update): the callback and the finish open the
-- verifier box with it before `oauth_state_take`. Answered only when it is less than 10 minutes
-- old and its tenant is active; otherwise nothing.
create function platform_api.oauth_state_peek(p_state_hash pg_catalog.text)
returns table (
  tenant_id pg_catalog.uuid,
  connection_id pg_catalog.uuid,
  code_verifier_box pg_catalog.jsonb
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select s.tenant_id, s.connection_id, s.code_verifier_box
    from platform.oauth_states s
    join platform.tenants t on t.id = s.tenant_id and t.status = 'active'
   where s.state_hash = p_state_hash
     and s.created_at > pg_catalog.now() - '10 minutes'::pg_catalog.interval
$fn$;

revoke all on function platform_api.oauth_state_put(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.uuid, pg_catalog.jsonb
) from public;
revoke all on function platform_api.oauth_state_take(pg_catalog.text) from public;
revoke all on function platform_api.oauth_state_peek(pg_catalog.text) from public;
grant execute on function platform_api.oauth_state_put(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.uuid, pg_catalog.jsonb
) to erp_client, erp_admin;
grant execute on function platform_api.oauth_state_take(pg_catalog.text) to erp_client, erp_admin;
grant execute on function platform_api.oauth_state_peek(pg_catalog.text) to erp_client, erp_admin;
