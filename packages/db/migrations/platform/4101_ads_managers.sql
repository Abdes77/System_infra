-- The manager credential of each advertising platform (track TADH, docs/design/part-41.md section 7,
-- autobuild/SPEC.md Q41.408, Q41.410, Q41.411), and the staff permission that reads its state
-- (Q41.413).
-- One row per platform. Staff (erp_admin, the table itself) put a credential in as `inbox`,
-- encrypted for a key only the client side holds. The client side (erp_client, only through the
-- five functions below) opens it under a lease, seals it as `box` and empties `inbox`. Neither
-- column ever holds a plain value.
-- The lease is a random id, not its time: a timestamptz reaches JavaScript in milliseconds and
-- would never compare equal again. Setting a new credential clears the lease, so the store of a
-- refresh of the old one finds its id gone and writes nothing; the check on both lease columns
-- keeps a writer from clearing the time and leaving the id.
create table platform.ads_managers (
  platform text primary key,
  external_id text not null,
  billing_id text,
  box jsonb,
  inbox text,
  expires_at timestamptz,
  lease_id uuid,
  lease_until timestamptz,
  state text not null,
  last_error text,
  set_by uuid,
  set_at timestamptz,
  verified_at timestamptz,
  check_requested_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ads_managers_platform_check
    check (platform in ('google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon')),
  constraint ads_managers_external_id_check check (char_length(external_id) between 1 and 100),
  constraint ads_managers_billing_id_check check (char_length(billing_id) between 1 and 100),
  constraint ads_managers_box_check
    check (jsonb_typeof(box) = 'object' and octet_length(box::text) <= 65536),
  constraint ads_managers_inbox_check check (char_length(inbox) between 1 and 32768),
  constraint ads_managers_lease_check check ((lease_id is null) = (lease_until is null)),
  constraint ads_managers_state_check check (state in ('received', 'ready', 'failed')),
  constraint ads_managers_last_error_check
    check (last_error in (
      'inbox_mismatch', 'inbox_unreadable', 'sign_in_again', 'bad_shape', 'secrets_unavailable'
    ))
);

-- The platform's row, or nothing: `box` sealed and `inbox` encrypted, as they are stored. The id of
-- a running lease is not answered (only its holder can store), nor who set the credential.
create function platform_api.ads_manager_get(p_platform pg_catalog.text)
returns table (
  platform pg_catalog.text,
  external_id pg_catalog.text,
  billing_id pg_catalog.text,
  box pg_catalog.jsonb,
  inbox pg_catalog.text,
  expires_at pg_catalog.timestamptz,
  lease_until pg_catalog.timestamptz,
  state pg_catalog.text,
  last_error pg_catalog.text,
  set_at pg_catalog.timestamptz,
  verified_at pg_catalog.timestamptz,
  check_requested_at pg_catalog.timestamptz
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select m.platform, m.external_id, m.billing_id, m.box, m.inbox, m.expires_at, m.lease_until,
         m.state, m.last_error, m.set_at, m.verified_at, m.check_requested_at
    from platform.ads_managers m
   where m.platform = p_platform
$fn$;

-- Takes the lease of the platform's row for 1 to 120 seconds under an id the caller made up, and
-- answers its end; null while a lease runs (whoever asks) and when there is no row.
-- `ADS_MANAGER_INPUT`: no id, or a time outside 1 to 120 seconds. Of two calls at once the second
-- waits for the row and then sees the first one's lease.
create function platform_api.ads_manager_lease(
  p_platform pg_catalog.text,
  p_lease_id pg_catalog.uuid,
  p_seconds pg_catalog.int4
)
returns pg_catalog.timestamptz
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_until pg_catalog.timestamptz;
begin
  if p_lease_id is null or p_seconds is null or p_seconds < 1 or p_seconds > 120 then
    raise exception 'ADS_MANAGER_INPUT';
  end if;
  update platform.ads_managers m
     set lease_id = p_lease_id,
         lease_until = pg_catalog.clock_timestamp() + pg_catalog.make_interval(secs => p_seconds)
   where m.platform = p_platform
     and (m.lease_until is null or m.lease_until <= pg_catalog.clock_timestamp())
  returning m.lease_until into v_until;
  return v_until;
end
$fn$;

-- Writes the outcome of the work done under the lease, empties `inbox`, answers an asked check and
-- ends the lease; answers whether it wrote. It writes only while the row holds the lease id: not
-- after a new credential was set, nor after another took over a lease that ran out. A lease that
-- ran out and nobody took still writes, so a refresh token the platform just rotated is not lost.
-- `p_verified`: a token was just issued for the credential. `ADS_MANAGER_INPUT`: a value the
-- table's checks refuse; their own error would name the whole row, the sealed values included.
create function platform_api.ads_manager_store(
  p_platform pg_catalog.text,
  p_lease_id pg_catalog.uuid,
  p_box pg_catalog.jsonb,
  p_expires_at pg_catalog.timestamptz,
  p_state pg_catalog.text,
  p_last_error pg_catalog.text,
  p_verified pg_catalog.bool
)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  update platform.ads_managers m
     set box = p_box,
         inbox = null,
         expires_at = p_expires_at,
         lease_id = null,
         lease_until = null,
         state = p_state,
         last_error = p_last_error,
         verified_at = case when p_verified then pg_catalog.now() else m.verified_at end,
         check_requested_at = null,
         updated_at = pg_catalog.now()
   where m.platform = p_platform and m.lease_id = p_lease_id;
  return found;
exception
  when check_violation or not_null_violation then
    raise exception 'ADS_MANAGER_INPUT';
end
$fn$;

-- Ends the lease and touches nothing else, after a failure that will pass: the inbox, the state and
-- an asked check stay, and the next caller need not wait for the lease to run out. Answers whether
-- the row held the lease id.
create function platform_api.ads_manager_release(
  p_platform pg_catalog.text,
  p_lease_id pg_catalog.uuid
)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  update platform.ads_managers m
     set lease_id = null, lease_until = null
   where m.platform = p_platform and m.lease_id = p_lease_id;
  return found;
end
$fn$;

-- The platform accepted a request made with the credential (Meta and TikTok issue no token to prove
-- it): sets `verified_at` when the credential is `ready` and was not verified yet, else nothing.
-- Answers whether it wrote.
create function platform_api.ads_manager_verified(p_platform pg_catalog.text)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  update platform.ads_managers m
     set verified_at = pg_catalog.now(), updated_at = pg_catalog.now()
   where m.platform = p_platform and m.state = 'ready' and m.verified_at is null;
  return found;
end
$fn$;

-- The client role only: the default privileges of 0001 gave erp_admin every one of them, and the
-- staff side cannot seal a box.
revoke all on function platform_api.ads_manager_get(pg_catalog.text) from public, erp_admin;
revoke all on function platform_api.ads_manager_lease(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.int4
) from public, erp_admin;
revoke all on function platform_api.ads_manager_store(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.jsonb, pg_catalog.timestamptz, pg_catalog.text,
  pg_catalog.text, pg_catalog.bool
) from public, erp_admin;
revoke all on function platform_api.ads_manager_release(pg_catalog.text, pg_catalog.uuid)
  from public, erp_admin;
revoke all on function platform_api.ads_manager_verified(pg_catalog.text) from public, erp_admin;
grant execute on function platform_api.ads_manager_get(pg_catalog.text) to erp_client;
grant execute on function platform_api.ads_manager_lease(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.int4
) to erp_client;
grant execute on function platform_api.ads_manager_store(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.jsonb, pg_catalog.timestamptz, pg_catalog.text,
  pg_catalog.text, pg_catalog.bool
) to erp_client;
grant execute on function platform_api.ads_manager_release(pg_catalog.text, pg_catalog.uuid)
  to erp_client;
grant execute on function platform_api.ads_manager_verified(pg_catalog.text) to erp_client;

-- `advertising.read` for the seeded role `support` (`STAFF_ROLES`; docs/HOWTO.md, "Add a staff
-- permission"), written like `1205_fleet_staff_permissions.sql`: only added, once. `owner` holds
-- every name by definition; `advertising.money` goes to nobody else.
update staff.roles
   set permissions = array(select distinct unnest(permissions || '{advertising.read}')),
       version = version + 1,
       updated_at = now()
 where key = 'support'
   and not (permissions @> '{advertising.read}');
