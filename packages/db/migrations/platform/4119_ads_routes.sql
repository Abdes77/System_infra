-- Advertising (track TADS, docs/design/part-41.md 7, autobuild/SPEC.md Q41.1117, TADI Q41.1604, step
-- TADSS05c): which tenant holds an advertising account, a Page, a lead form, a web hook or a result
-- target of a platform, and since when. One route belongs to at most one tenant, because its key is
-- the primary key, and nobody is ever given the leads of the tenant before it.
-- Built on `platform.schedule_hook_routes` (3722) and the style of 4115: erp_client holds no
-- privilege on the table and reaches it only through the five functions below (docs/HOWTO.md, "How to
-- add a definer function"); erp_admin gets the table verbs through the default privileges of 0001
-- (the tenant deletion and `pnpm ads:switch` need them). The functions trust the caller with the
-- tenant id (docs/contracts/tenancy.md §3), and each one that writes touches only a row of the tenant
-- it is given, or one that another tenant gave back at least 2 minutes ago.
-- The times stored and compared are the database's own (`ads_route_now`), so that the clocks of our
-- servers decide nothing about who gets a route and since when.
--
-- The columns:
-- `account_id`   the tenant's own row in `ads_accounts`; a hint that a put corrects, never followed
--                without a look at the tenant's rows.
-- `claim_id`     a `newId()` of the caller for each put. It stands for account and time of the claim:
--                only who knows the present one can release, so a late request releases nothing.
-- `claimed_at`   the last put of the holder.
-- `held_since`   the start of the unbroken hold: leads are given out from here on. A put of the
--                holder does not move it, nor does a release and a put of the same tenant while
--                nobody else took the route. A new holder, or a tenant that had lost it, starts anew.
-- `released_at`  given back, null while held. For 2 minutes nobody else gets the route: what the old
--                holder had under way has ended by then.
-- `kept_closed`  held for good after a managed account was closed; not a live route.
-- `lost`         released because the tenant no longer controls the thing, not because it gave it
--                back: what came in since may be somebody else's.
-- `created_at`   since when the row is the present tenant's.
create table platform.ads_routes (
  platform text not null,
  kind text not null,
  external_id text not null,
  tenant_id uuid not null,
  account_id uuid not null,
  claim_id uuid not null,
  claimed_at timestamptz not null,
  held_since timestamptz not null,
  released_at timestamptz,
  kept_closed boolean not null default false,
  lost boolean not null default false,
  created_at timestamptz not null default now(),
  constraint ads_routes_pkey primary key (platform, kind, external_id),
  constraint ads_routes_tenant_id_fkey foreign key (tenant_id) references platform.tenants (id),
  constraint ads_routes_platform_check
    check (platform in ('google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon')),
  -- The same list as ADS_ROUTE_KINDS in packages/db/src/ads-lists.ts.
  constraint ads_routes_kind_check check (kind in ('account', 'page', 'form', 'hook', 'target')),
  constraint ads_routes_external_id_length check (char_length(external_id) between 1 and 500),
  constraint ads_routes_external_id_control
    check (external_id !~ '[\u0001-\u001f\u007f-\u009f]'),
  constraint ads_routes_kept_closed_held check (not kept_closed or released_at is null),
  constraint ads_routes_lost_released check (not lost or released_at is not null)
);
create index ads_routes_tenant_id_idx on platform.ads_routes (tenant_id);

-- The time a claim or a release is written with. The caller's is only checked (`ads_checked_now`):
-- one that is off by a few minutes would else end the 2 minutes early, or begin a hold before the
-- release of the tenant before. With the row of `ads_test_clock` it is the caller's.
-- Called by definer functions only; no app role may execute it.
create function platform.ads_route_now(p_now pg_catalog.timestamptz)
returns pg_catalog.timestamptz
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_now pg_catalog.timestamptz := platform.ads_checked_now(p_now);
begin
  perform 1 from platform.ads_test_clock c where c.only_row;
  if found then
    return v_now;
  end if;
  return pg_catalog.clock_timestamp();
end
$fn$;

-- The claim of a route for an account of the tenant, under a claim id of the caller:
--   `held`   the tenant held it: account and claim id are replaced, `held_since` stays.
--   `new`    it was free, or this tenant had given it back, or another one had 2 minutes ago or
--            longer. `held_since` stays only for the same tenant that had not lost it; else it is
--            now, never before the release.
--   `taken`  another tenant holds it or gave it back less than 2 minutes ago. Nothing is written,
--            and nothing is said about that tenant.
-- `TENANT_NOT_FOUND` for an unknown or closed tenant. The tenant's row is locked first, against its
-- deletion, then the route's: `tenants.delete` takes them in the same order. Of two claims at once
-- the second waits for the first and then sees what it wrote. The time is read after the waiting: a
-- claim that waited for the deletion of the holder begins when that ended, not when it was asked.
create function platform_api.ads_route_put(
  p_platform pg_catalog.text,
  p_kind pg_catalog.text,
  p_external_id pg_catalog.text,
  p_tenant_id pg_catalog.uuid,
  p_account_id pg_catalog.uuid,
  p_claim_id pg_catalog.uuid,
  p_now pg_catalog.timestamptz
)
returns pg_catalog.text
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_now pg_catalog.timestamptz := platform.ads_route_now(p_now);
  v_holder pg_catalog.uuid;
  v_released_at pg_catalog.timestamptz;
  v_lost pg_catalog.bool;
  v_there pg_catalog.bool;
  v_same pg_catalog.bool;
begin
  perform 1 from platform.tenants t
    where t.id = p_tenant_id and t.status = 'active'
      for no key update;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
  -- Again when another claim made the row after it was looked for.
  loop
    select r.tenant_id, r.released_at, r.lost into v_holder, v_released_at, v_lost
      from platform.ads_routes r
     where r.platform = p_platform and r.kind = p_kind and r.external_id = p_external_id
       for update;
    v_there := found;
    v_now := platform.ads_route_now(p_now);
    insert into platform.ads_routes
      (platform, kind, external_id, tenant_id, account_id, claim_id, claimed_at, held_since, created_at)
    values
      (p_platform, p_kind, p_external_id, p_tenant_id, p_account_id, p_claim_id, v_now, v_now, v_now)
    on conflict (platform, kind, external_id) do nothing;
    if found then
      return 'new';
    end if;
    exit when v_there;
  end loop;
  v_same := v_holder = p_tenant_id;
  if not v_same and (v_released_at is null
                     or v_released_at > v_now - '2 minutes'::pg_catalog.interval) then
    return 'taken';
  end if;
  update platform.ads_routes r
     set tenant_id = p_tenant_id,
         account_id = p_account_id,
         claim_id = p_claim_id,
         claimed_at = v_now,
         held_since = case when v_same and not v_lost then r.held_since
                           else greatest(v_now, v_released_at) end,
         created_at = case when v_same then r.created_at else greatest(v_now, v_released_at) end,
         released_at = null,
         kept_closed = false,
         lost = false
   where r.platform = p_platform and r.kind = p_kind and r.external_id = p_external_id;
  return case when v_released_at is null then 'held' else 'new' end;
end
$fn$;

-- The release, only while the tenant holds the route under exactly this claim id: true when it did.
-- The row stays, so that `held_since` and the 2 minutes are known.
--   `p_keep`  does not release: it marks the route of a closed managed account as kept. Everybody
--             else still gets `taken`; a put of the holder takes the mark away, and so does a release.
--   `p_lost`  releases, and the next hold begins anew also for the same tenant.
-- Both together, or a null, are `INVALID_RELEASE`. A release is never earlier than the claim it ends.
create function platform_api.ads_route_remove(
  p_platform pg_catalog.text,
  p_kind pg_catalog.text,
  p_external_id pg_catalog.text,
  p_tenant_id pg_catalog.uuid,
  p_claim_id pg_catalog.uuid,
  p_now pg_catalog.timestamptz,
  p_keep pg_catalog.bool default false,
  p_lost pg_catalog.bool default false
)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_now pg_catalog.timestamptz := platform.ads_route_now(p_now);
begin
  if p_keep is null or p_lost is null or (p_keep and p_lost) then
    raise exception 'INVALID_RELEASE';
  end if;
  update platform.ads_routes r
     set released_at = case when p_keep then null
                            else greatest(v_now, r.claimed_at, r.held_since) end,
         kept_closed = p_keep,
         lost = p_lost
   where r.platform = p_platform and r.kind = p_kind and r.external_id = p_external_id
     and r.tenant_id = p_tenant_id and r.claim_id = p_claim_id and r.released_at is null;
  return found;
end
$fn$;

-- The tenant and account that hold a route now; no row for one nobody holds, a released one
-- included. Nothing else of the route.
create function platform_api.ads_route_find(
  p_platform pg_catalog.text,
  p_kind pg_catalog.text,
  p_external_id pg_catalog.text,
  p_now pg_catalog.timestamptz
)
returns table (tenant_id pg_catalog.uuid, account_id pg_catalog.uuid)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  perform platform.ads_checked_now(p_now);
  return query
    select r.tenant_id, r.account_id from platform.ads_routes r
     where r.platform = p_platform and r.kind = p_kind and r.external_id = p_external_id
       and r.released_at is null;
end
$fn$;

-- The routes the tenant holds, the kept ones included, never a released one.
create function platform_api.ads_routes_of(p_tenant_id pg_catalog.uuid)
returns table (
  platform pg_catalog.text,
  kind pg_catalog.text,
  external_id pg_catalog.text,
  account_id pg_catalog.uuid,
  claim_id pg_catalog.uuid,
  claimed_at pg_catalog.timestamptz,
  held_since pg_catalog.timestamptz,
  kept_closed pg_catalog.bool
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select r.platform, r.kind, r.external_id, r.account_id, r.claim_id, r.claimed_at, r.held_since,
         r.kept_closed
    from platform.ads_routes r
   where r.tenant_id = p_tenant_id and r.released_at is null
   order by r.platform, r.kind, r.external_id
$fn$;

-- Deletes the tenant's rows released more than 100 days ago, at most 1,000 a call, and answers how
-- many. Who takes such a route later, the same tenant too, starts a new hold. A row another call
-- holds is passed by, so that this never waits with rows of its own locked.
create function platform_api.ads_routes_clear(
  p_tenant_id pg_catalog.uuid,
  p_now pg_catalog.timestamptz
)
returns pg_catalog.int4
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_now pg_catalog.timestamptz := platform.ads_checked_now(p_now);
  v_count pg_catalog.int4;
begin
  with picked as materialized (
    select r.platform, r.kind, r.external_id
      from platform.ads_routes r
     where r.tenant_id = p_tenant_id
       and r.released_at < v_now - '100 days'::pg_catalog.interval
     order by r.released_at
     limit 1000
       for update skip locked
  )
  delete from platform.ads_routes r
   using picked p
   where r.platform = p.platform and r.kind = p.kind and r.external_id = p.external_id;
  get diagnostics v_count = row_count;
  return v_count;
end
$fn$;

revoke all on function platform.ads_route_now(pg_catalog.timestamptz)
  from public, erp_client, erp_admin;
revoke all on function platform_api.ads_route_put(
  pg_catalog.text, pg_catalog.text, pg_catalog.text, pg_catalog.uuid, pg_catalog.uuid,
  pg_catalog.uuid, pg_catalog.timestamptz
) from public;
revoke all on function platform_api.ads_route_remove(
  pg_catalog.text, pg_catalog.text, pg_catalog.text, pg_catalog.uuid, pg_catalog.uuid,
  pg_catalog.timestamptz, pg_catalog.bool, pg_catalog.bool
) from public;
revoke all on function platform_api.ads_route_find(
  pg_catalog.text, pg_catalog.text, pg_catalog.text, pg_catalog.timestamptz
) from public;
revoke all on function platform_api.ads_routes_of(pg_catalog.uuid) from public;
revoke all on function platform_api.ads_routes_clear(pg_catalog.uuid, pg_catalog.timestamptz)
  from public;
grant execute on function platform_api.ads_route_put(
  pg_catalog.text, pg_catalog.text, pg_catalog.text, pg_catalog.uuid, pg_catalog.uuid,
  pg_catalog.uuid, pg_catalog.timestamptz
) to erp_client, erp_admin;
grant execute on function platform_api.ads_route_remove(
  pg_catalog.text, pg_catalog.text, pg_catalog.text, pg_catalog.uuid, pg_catalog.uuid,
  pg_catalog.timestamptz, pg_catalog.bool, pg_catalog.bool
) to erp_client, erp_admin;
grant execute on function platform_api.ads_route_find(
  pg_catalog.text, pg_catalog.text, pg_catalog.text, pg_catalog.timestamptz
) to erp_client, erp_admin;
grant execute on function platform_api.ads_routes_of(pg_catalog.uuid) to erp_client, erp_admin;
grant execute on function platform_api.ads_routes_clear(pg_catalog.uuid, pg_catalog.timestamptz)
  to erp_client, erp_admin;
