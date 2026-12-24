-- Repairs of 4030 after its second independent reading (TIMPL1R1). Two of the four functions of the
-- shelf are written again; what is not named here is word for word as in 4030, whose comments say
-- why each check comes where it does.
--
--  1. `intake_profile_withdraw` held the lock of the whole shelf while it waited for the row of its
--     tenant, without a limit. The wait now has one (`intake_profiles_lock_tenant` below).
--  2. `intake_profiles_by_signature` took an array of any size. Beyond the limits of an offer (20
--     signatures, each 64 lower-case hexadecimal characters) it now finds nothing.

-- The row of one tenant, locked by whoever holds the lock of the shelf (`intake_profiles_lock`):
-- that lock first, then this row, never the other way round, so that no two wait in a ring. True,
-- or false when there is no such tenant. Everybody who changes the shelf waits behind the caller,
-- so the wait for the row has a limit: after 5 seconds `SHELF_BUSY`, which means that nothing was
-- changed and the same call may be made again. The limit is for this wait alone: the setting the
-- caller had is put back, here after the lock and by the undone statement after a refusal (a `set`
-- clause of the function would do the same, but a function of this schema has none besides
-- `search_path`, which `client-functions.test.ts` checks). `p_to_delete`: the tenant is about to be
-- deleted, so the row is locked as the delete itself locks it, and nobody adds a row that names the
-- tenant in the meantime.
create function platform.intake_profiles_lock_tenant(
  p_tenant_id pg_catalog.uuid,
  p_to_delete pg_catalog.bool
)
returns pg_catalog.bool
language plpgsql
volatile
security invoker
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_had pg_catalog.text := current_setting('lock_timeout');
  v_found pg_catalog.bool;
begin
  begin
    perform set_config('lock_timeout', '5s', true);
    if p_to_delete then
      perform 1 from platform.tenants t where t.id = p_tenant_id for update;
    else
      perform 1 from platform.tenants t where t.id = p_tenant_id for no key update;
    end if;
    v_found := found;
  exception
    when lock_not_available then
      raise exception 'SHELF_BUSY';
  end;
  perform set_config('lock_timeout', v_had, true);
  return v_found;
end
$fn$;
revoke all on function platform.intake_profiles_lock_tenant(pg_catalog.uuid, pg_catalog.bool)
  from public;
grant execute on function platform.intake_profiles_lock_tenant(pg_catalog.uuid, pg_catalog.bool)
  to erp_admin;

-- As in 4030, but for the lock of the tenant's row.
create or replace function platform_api.intake_profile_withdraw(
  p_tenant_id pg_catalog.uuid,
  p_offer_id pg_catalog.uuid
)
returns pg_catalog.void
language plpgsql
volatile
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_state pg_catalog.text;
  v_profile pg_catalog.uuid;
  v_text pg_catalog.jsonb;
begin
  if p_tenant_id is null or p_offer_id is null then
    return;
  end if;
  perform platform.intake_profiles_lock();
  if not platform.intake_profiles_lock_tenant(p_tenant_id, false) then
    return;
  end if;

  select o.state, o.profile_id into v_state, v_profile
    from platform.intake_profile_offers o
   where o.id = p_offer_id and o.tenant_id = p_tenant_id
     for update;
  if not found then
    if exists (select 1 from platform.intake_profile_offers o where o.id = p_offer_id) then
      return;
    end if;
    if (select count(*) from platform.intake_profile_offers o
         where o.tenant_id = p_tenant_id and o.offered_by is null) >= 200 then
      raise exception 'TOO_MANY_OFFERS';
    end if;
    insert into platform.intake_profile_offers (id, tenant_id, state, signatures)
    values (p_offer_id, p_tenant_id, 'withdrawn', '{}')
    on conflict (id) do nothing;
    return;
  end if;
  if v_state = 'withdrawn' then
    return;
  end if;

  update platform.intake_profile_offers o
     set state = 'withdrawn', body = null, unfamiliar = '{}'
   where o.id = p_offer_id;
  if v_state <> 'published' then
    return;
  end if;

  select p.body into v_text
    from platform.intake_profiles p
   where p.id = v_profile and p.state in ('published', 'retired')
     for update;
  if not found then
    return;
  end if;
  if exists (select 1 from platform.intake_profile_offers o
              where o.profile_id = v_profile and o.state = 'published'
                and o.tenant_id <> p_tenant_id and o.body = v_text) then
    return;
  end if;
  update platform.intake_profiles p
     set state = 'withdrawn', body = null, updated_at = now()
   where p.id = v_profile;
  update platform.intake_profile_offers o
     set state = 'offered', profile_id = null, reviewed_by = null, reviewed_at = null
   where o.profile_id = v_profile and o.state = 'published';
end
$fn$;

-- As in 4030, but for the two limits. They are asked before any profile is read. A signature that
-- stands twice is no fault here: two sheets of one shape have the same one.
create or replace function platform_api.intake_profiles_by_signature(p_signatures pg_catalog.text[])
returns table (
  id pg_catalog.uuid,
  name pg_catalog.text,
  version pg_catalog.int4,
  signatures pg_catalog.text[],
  body pg_catalog.jsonb
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select p.id, p.name, p.version, p.signatures, p.body
    from platform.intake_profiles p
   where cardinality(p_signatures) <= 20
     and not exists (select 1 from unnest(p_signatures) as s
                      where s is null or s !~ '^[0-9a-f]{64}$')
     and p.state = 'published' and p.signatures && p_signatures
   order by (select count(*) from unnest(p.signatures) as s where s = any (p_signatures)) desc,
            p.published_at desc, p.id desc
   limit 20
$fn$;

revoke all on function platform_api.intake_profile_withdraw(pg_catalog.uuid, pg_catalog.uuid)
  from public;
revoke all on function platform_api.intake_profiles_by_signature(pg_catalog.text[]) from public;
grant execute on function platform_api.intake_profile_withdraw(pg_catalog.uuid, pg_catalog.uuid)
  to erp_client, erp_admin;
grant execute on function platform_api.intake_profiles_by_signature(pg_catalog.text[])
  to erp_client, erp_admin;
