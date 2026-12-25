-- The shelf of learned import profiles (track TIMPL1, docs/design/part-40-changes.md L7, L9 and
-- section 7). A workspace offers how the columns of a file map to fields; staff publish the offer
-- as a profile that names no workspace; any workspace may then read the profile. Two tables, so
-- that a profile knows nobody: an offer names its tenant, a profile holds no reference to one, and
-- an offer points at the profile it stands behind. erp_client holds no privilege on either and
-- reaches them only through the four functions of `platform_api` below, none of which publishes;
-- erp_admin gets the table verbs through the default privileges of 0001 (staff review the offers).

-- What the table checks and `platform_api.intake_profile_offer` both ask, so that the two never
-- differ: true or false, never an error (an array of any number of dimensions may come in).
-- 1 to 20 signatures: 64 lower-case hexadecimal characters each, none null, none twice.
create function platform.intake_signatures_ok(p_signatures pg_catalog.text[])
returns pg_catalog.bool
language sql
immutable
security invoker
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select p_signatures is not null
     and coalesce(array_ndims(p_signatures), 0) = 1
     and cardinality(p_signatures) <= 20
     and not exists (select 1 from unnest(p_signatures) as s
                      where s is null or s !~ '^[0-9a-f]{64}$')
     and (select count(distinct s) from unnest(p_signatures) as s) = cardinality(p_signatures)
$fn$;

-- At most 2,000 headers of 1 to 60 characters, none null; none at all is good.
create function platform.intake_headers_ok(p_headers pg_catalog.text[])
returns pg_catalog.bool
language sql
immutable
security invoker
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select p_headers is not null
     and coalesce(array_ndims(p_headers), 1) = 1
     and cardinality(p_headers) <= 2000
     and not exists (select 1 from unnest(p_headers) as h
                      where h is null or char_length(h) not between 1 and 60)
$fn$;

revoke all on function platform.intake_signatures_ok(pg_catalog.text[]) from public;
revoke all on function platform.intake_headers_ok(pg_catalog.text[]) from public;
-- A table check runs as the role that writes: staff write both tables.
grant execute on function platform.intake_signatures_ok(pg_catalog.text[]) to erp_admin;
grant execute on function platform.intake_headers_ok(pg_catalog.text[]) to erp_admin;

create table platform.intake_profiles (
  id uuid primary key,
  name text not null,
  version int not null default 1,
  state text not null,
  signatures text[] not null,
  body jsonb,
  published_by uuid,
  published_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint intake_profiles_name_check check (char_length(name) between 1 and 80),
  constraint intake_profiles_version_check check (version >= 1),
  constraint intake_profiles_state_check check (state in ('published', 'retired', 'withdrawn')),
  constraint intake_profiles_signatures_check check (platform.intake_signatures_ok(signatures)),
  constraint intake_profiles_body_gone check ((body is null) = (state = 'withdrawn')),
  constraint intake_profiles_body_check check (
    jsonb_typeof(body) = 'object' and octet_length(body::text) <= 65536
  )
);
create index intake_profiles_signatures_idx on platform.intake_profiles
  using gin (signatures) where state = 'published';

-- An offer. A row without `offered_by` is a remembered withdrawal: the withdrawal came before the
-- offer it withdraws, and the row keeps that offer, sent again later, from being taken. It holds
-- no text and no signature.
create table platform.intake_profile_offers (
  id uuid primary key,
  tenant_id uuid not null references platform.tenants (id),
  offered_by uuid,
  offered_at timestamptz not null default now(),
  state text not null,
  signatures text[] not null,
  body jsonb,
  unfamiliar text[] not null default '{}',
  profile_id uuid,
  reviewed_by uuid,
  reviewed_at timestamptz,
  reason text,
  constraint intake_profile_offers_state_check check (
    state in ('offered', 'published', 'rejected', 'withdrawn')
  ),
  constraint intake_profile_offers_signatures_check check (
    case when offered_by is null
      then state = 'withdrawn' and cardinality(signatures) = 0
      else platform.intake_signatures_ok(signatures)
    end
  ),
  constraint intake_profile_offers_body_gone check (
    (body is null) = (state in ('rejected', 'withdrawn'))
  ),
  constraint intake_profile_offers_body_check check (
    jsonb_typeof(body) = 'object' and octet_length(body::text) <= 65536
  ),
  constraint intake_profile_offers_unfamiliar_check check (
    platform.intake_headers_ok(unfamiliar) and (body is not null or cardinality(unfamiliar) = 0)
  ),
  constraint intake_profile_offers_reason_check check (
    reason in ('not_a_known_system', 'looks_like_data', 'duplicate', 'wrong_mapping')
  )
);
create index intake_profile_offers_tenant_idx
  on platform.intake_profile_offers (tenant_id, offered_at);

-- The one lock of the shelf, held until the transaction ends. Whoever changes what stands behind a
-- profile (a withdrawal, staff who publish, reject, rename or retire, the deletion of a tenant)
-- takes it before any row lock and reads only in later statements, so that each sees what the one
-- before it committed and none waits for another in a ring.
create function platform.intake_profiles_lock()
returns pg_catalog.void
language sql
volatile
security invoker
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select pg_advisory_xact_lock(hashtextextended('platform.intake_profiles', 0))
$fn$;
revoke all on function platform.intake_profiles_lock() from public;
grant execute on function platform.intake_profiles_lock() to erp_admin;

-- A workspace's offer. Everything is checked here first and refused with a code alone: a broken
-- table check would print the row, and with it the text, in the detail of its error. The tenant's
-- row is locked before the count, so the offers of one tenant run one after the other. The same id
-- again, whoever sends it, does nothing: the server sends an offer again after a failure, and an
-- id that belongs to somebody else is not told. `on conflict`: two tenants that send one id at the
-- same moment hold two different locks, and the second waits here for the first.
create function platform_api.intake_profile_offer(
  p_tenant_id pg_catalog.uuid,
  p_offer_id pg_catalog.uuid,
  p_offered_by pg_catalog.uuid,
  p_signatures pg_catalog.text[],
  p_body pg_catalog.jsonb,
  p_unfamiliar pg_catalog.text[]
)
returns pg_catalog.void
language plpgsql
volatile
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if p_tenant_id is null or p_offer_id is null or p_offered_by is null or p_body is null
     or not platform.intake_signatures_ok(p_signatures)
     or not platform.intake_headers_ok(p_unfamiliar)
     or jsonb_typeof(p_body) <> 'object'
     or octet_length(p_body::pg_catalog.text) > 65536 then
    raise exception 'INVALID_OFFER';
  end if;
  perform 1 from platform.tenants t
    where t.id = p_tenant_id and t.status = 'active'
      for no key update;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
  if exists (select 1 from platform.intake_profile_offers o where o.id = p_offer_id) then
    return;
  end if;
  if (select count(*) from platform.intake_profile_offers o
       where o.tenant_id = p_tenant_id and o.state = 'offered') >= 50 then
    raise exception 'TOO_MANY_OFFERS';
  end if;
  insert into platform.intake_profile_offers
    (id, tenant_id, offered_by, offered_at, state, signatures, body, unfamiliar)
  values
    (p_offer_id, p_tenant_id, p_offered_by, now(), 'offered', p_signatures, p_body, p_unfamiliar)
  on conflict (id) do nothing;
end
$fn$;

-- The offers of one tenant (a closed one too), newest first; the text only while an offer is open;
-- remembered withdrawals are left out. An unknown tenant: no row.
create function platform_api.intake_profile_offers_of(p_tenant_id pg_catalog.uuid)
returns table (
  id pg_catalog.uuid,
  state pg_catalog.text,
  offered_by pg_catalog.uuid,
  offered_at pg_catalog.timestamptz,
  reviewed_at pg_catalog.timestamptz,
  reason pg_catalog.text,
  profile_name pg_catalog.text,
  body pg_catalog.jsonb
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select o.id, o.state, o.offered_by, o.offered_at, o.reviewed_at, o.reason, p.name,
         case when o.state = 'offered' then o.body end
    from platform.intake_profile_offers o
    left join platform.intake_profiles p on p.id = o.profile_id
   where o.tenant_id = p_tenant_id and o.offered_by is not null
   order by o.offered_at desc, o.id desc
$fn$;

-- A tenant (a closed one too) takes an offer back, also after it was published (L9): the offer's
-- text goes at once. The profile behind which it stood stays only when a published offer of
-- another tenant stands behind it with the very text the profile holds; else the profile is
-- withdrawn with its text, and the other offers behind it are open again. The lock comes first and
-- every read is a later statement, which sees what the transaction before it committed. An id
-- nobody has is remembered, so that the offer, when it comes after its withdrawal, is not taken.
-- An offer of another tenant, an unknown tenant, a null: nothing, and no error.
create function platform_api.intake_profile_withdraw(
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
  perform 1 from platform.tenants t where t.id = p_tenant_id for no key update;
  if not found then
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

-- The published profiles that share a signature with a file: those that share the most first, then
-- the newest; at most 20. No time, no count and no state, so that an answer tells nothing of who
-- offered a profile or how many did.
create function platform_api.intake_profiles_by_signature(p_signatures pg_catalog.text[])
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
   where p.state = 'published' and p.signatures && p_signatures
   order by (select count(*) from unnest(p.signatures) as s where s = any (p_signatures)) desc,
            p.published_at desc, p.id desc
   limit 20
$fn$;

revoke all on function platform_api.intake_profile_offer(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text[], pg_catalog.jsonb,
  pg_catalog.text[]) from public;
revoke all on function platform_api.intake_profile_offers_of(pg_catalog.uuid) from public;
revoke all on function platform_api.intake_profile_withdraw(pg_catalog.uuid, pg_catalog.uuid)
  from public;
revoke all on function platform_api.intake_profiles_by_signature(pg_catalog.text[]) from public;
grant execute on function platform_api.intake_profile_offer(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text[], pg_catalog.jsonb,
  pg_catalog.text[]) to erp_client, erp_admin;
grant execute on function platform_api.intake_profile_offers_of(pg_catalog.uuid)
  to erp_client, erp_admin;
grant execute on function platform_api.intake_profile_withdraw(pg_catalog.uuid, pg_catalog.uuid)
  to erp_client, erp_admin;
grant execute on function platform_api.intake_profiles_by_signature(pg_catalog.text[])
  to erp_client, erp_admin;
