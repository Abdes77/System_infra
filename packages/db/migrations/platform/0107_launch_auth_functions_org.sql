-- F-01, part 1b (docs/design/part-01.md sections 2.1 and 3.1): the keyed functions the sign-in
-- library and the billing code will reach the tables `organization`, `member`, `invitation` and
-- `subscription` of schema `auth` through, instead of table grants. Each function reads or
-- changes only the rows of one key value (an organization id, a slug, a Stripe id, a member,
-- invitation or user id), runs with its owner's rights (erp_migrator, the role that runs this
-- file) under a fixed search_path, and is granted by name to erp_client and erp_admin. Nothing
-- here builds SQL from its input.
--
-- The rules of 0100, kept by every function here:
-- - `security definer set search_path = pg_catalog, auth, pg_temp` (pg_temp last: 0120).
-- - Rows come back as `setof jsonb` (`to_jsonb(row)`), so the client role needs nothing in `auth`.
-- - A null, empty (`''`) or wildcard (`'%'`) key, or an empty array of keys, matches no row.
-- - An array of more than 200 keys raises `AUTH_TOO_MANY_KEYS`.
-- - A list takes `p_limit, p_offset`, is ordered by `(created_at, id)` and returns at most 200
--   rows per call (a larger or null `p_limit` reads as 200).
-- - An insert takes the row as `jsonb`; an update takes a patch as `jsonb`. A key outside the
--   table's columns (insert) or the writable list (update) raises `AUTH_COLUMN_NOT_WRITABLE`,
--   with the column as the detail. A column the patch does not name keeps its value.
-- An error is `raise exception '<CODE>'`: SQLSTATE P0001, the code as the whole message.
-- Each organization is a tenant (its id is the tenant id); a subscription belongs to the
-- organization its `reference_id` names.

-- organization ---------------------------------------------------------------------------------

create function platform_api.auth_organization_get(p_ids uuid[])
returns setof jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
begin
  if cardinality(p_ids) > 200 then
    raise exception 'AUTH_TOO_MANY_KEYS';
  end if;
  return query
    select to_jsonb(o) from auth.organization o
     where o.id = any (p_ids)
     order by o.created_at, o.id;
end
$fn$;

create function platform_api.auth_organization_by_slug(p_slug text)
returns setof jsonb
language sql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
  select to_jsonb(o) from auth.organization o
   where o.slug = p_slug and p_slug not in ('', '%')
$fn$;

-- The organizations holding a Stripe customer id. The column is not unique: the caller treats
-- more than one row as no single owner (`tenantOfCustomer` in packages/server/src/billing/store.ts).
create function platform_api.auth_organization_by_customer(p_stripe_customer_id text)
returns setof jsonb
language sql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
  select to_jsonb(o) from auth.organization o
   where o.stripe_customer_id = p_stripe_customer_id and p_stripe_customer_id not in ('', '%')
   order by o.created_at, o.id
   limit 200
$fn$;

create function platform_api.auth_organization_insert(p_row jsonb)
returns setof jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
declare
  v_column text;
begin
  select k into v_column from jsonb_object_keys(p_row) k
   where k <> all (array['id', 'name', 'slug', 'logo', 'created_at', 'metadata',
                         'stripe_customer_id'])
   limit 1;
  if v_column is not null then
    raise exception 'AUTH_COLUMN_NOT_WRITABLE' using detail = v_column;
  end if;
  return query
    insert into auth.organization as o
      (id, name, slug, logo, created_at, metadata, stripe_customer_id)
    select r.id, r.name, r.slug, r.logo, coalesce(r.created_at, now()), r.metadata,
           r.stripe_customer_id
      from jsonb_populate_record(null::auth.organization, p_row) r
    returning to_jsonb(o);
end
$fn$;

create function platform_api.auth_organization_update(p_id uuid, p_patch jsonb)
returns setof jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
declare
  v_column text;
begin
  select k into v_column from jsonb_object_keys(p_patch) k
   where k <> all (array['name', 'logo', 'metadata'])
   limit 1;
  if v_column is not null then
    raise exception 'AUTH_COLUMN_NOT_WRITABLE' using detail = v_column;
  end if;
  return query
    update auth.organization as o set
      name = case when p_patch ? 'name' then r.name else o.name end,
      logo = case when p_patch ? 'logo' then r.logo else o.logo end,
      metadata = case when p_patch ? 'metadata' then r.metadata else o.metadata end
      from jsonb_populate_record(null::auth.organization, p_patch) r
     where o.id = p_id
    returning to_jsonb(o);
end
$fn$;

-- member ---------------------------------------------------------------------------------------

create function platform_api.auth_member_get(p_id uuid)
returns setof jsonb
language sql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
  select to_jsonb(m) from auth.member m where m.id = p_id
$fn$;

-- The members of one organization; with `p_user_id`, that user's row of it only. A null
-- organization lists nothing, whatever the user.
create function platform_api.auth_member_list(
  p_organization_id uuid, p_user_id uuid, p_limit int, p_offset int
) returns setof jsonb
language sql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
  select to_jsonb(m) from auth.member m
   where m.organization_id = p_organization_id
     and (p_user_id is null or m.user_id = p_user_id)
   order by m.created_at, m.id
   limit least(greatest(coalesce(p_limit, 200), 0), 200)
  offset greatest(coalesce(p_offset, 0), 0)
$fn$;

-- The memberships of one user, across organizations (the organizations a user may switch to).
create function platform_api.auth_member_by_user(p_user_id uuid, p_limit int, p_offset int)
returns setof jsonb
language sql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
  select to_jsonb(m) from auth.member m
   where m.user_id = p_user_id
   order by m.created_at, m.id
   limit least(greatest(coalesce(p_limit, 200), 0), 200)
  offset greatest(coalesce(p_offset, 0), 0)
$fn$;

create function platform_api.auth_member_count(p_organization_id uuid)
returns integer
language sql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
  select count(*)::int from auth.member m where m.organization_id = p_organization_id
$fn$;

create function platform_api.auth_member_insert(p_row jsonb)
returns setof jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
declare
  v_column text;
begin
  select k into v_column from jsonb_object_keys(p_row) k
   where k <> all (array['id', 'organization_id', 'user_id', 'role', 'created_at'])
   limit 1;
  if v_column is not null then
    raise exception 'AUTH_COLUMN_NOT_WRITABLE' using detail = v_column;
  end if;
  return query
    insert into auth.member as m (id, organization_id, user_id, role, created_at)
    select r.id, r.organization_id, r.user_id, coalesce(r.role, 'member'),
           coalesce(r.created_at, now())
      from jsonb_populate_record(null::auth.member, p_row) r
    returning to_jsonb(m);
end
$fn$;

create function platform_api.auth_member_update(p_id uuid, p_patch jsonb)
returns setof jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
declare
  v_column text;
begin
  select k into v_column from jsonb_object_keys(p_patch) k
   where k <> all (array['role'])
   limit 1;
  if v_column is not null then
    raise exception 'AUTH_COLUMN_NOT_WRITABLE' using detail = v_column;
  end if;
  return query
    update auth.member as m set
      role = case when p_patch ? 'role' then r.role else m.role end
      from jsonb_populate_record(null::auth.member, p_patch) r
     where m.id = p_id
    returning to_jsonb(m);
end
$fn$;

create function platform_api.auth_member_delete(p_id uuid)
returns setof jsonb
language sql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
  delete from auth.member m where m.id = p_id
  returning to_jsonb(m)
$fn$;

-- invitation -----------------------------------------------------------------------------------

create function platform_api.auth_invitation_get(p_id uuid)
returns setof jsonb
language sql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
  select to_jsonb(i) from auth.invitation i where i.id = p_id
$fn$;

create function platform_api.auth_invitation_list(
  p_organization_id uuid, p_limit int, p_offset int
) returns setof jsonb
language sql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
  select to_jsonb(i) from auth.invitation i
   where i.organization_id = p_organization_id
   order by i.created_at, i.id
   limit least(greatest(coalesce(p_limit, 200), 0), 200)
  offset greatest(coalesce(p_offset, 0), 0)
$fn$;

-- Open: pending and not expired (`isOpen` in packages/server/src/auth/members.ts).
create function platform_api.auth_invitation_count_open(p_organization_id uuid)
returns integer
language sql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
  select count(*)::int from auth.invitation i
   where i.organization_id = p_organization_id
     and i.status = 'pending' and i.expires_at > now()
$fn$;

-- The invitations of the last 24 hours, whatever their status (`invitationsInLastDay` in
-- packages/server/src/auth/members.ts).
create function platform_api.auth_invitation_count_recent(p_organization_id uuid)
returns integer
language sql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
  select count(*)::int from auth.invitation i
   where i.organization_id = p_organization_id
     and i.created_at > now() - interval '24 hours'
$fn$;

create function platform_api.auth_invitation_insert(p_row jsonb)
returns setof jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
declare
  v_column text;
begin
  select k into v_column from jsonb_object_keys(p_row) k
   where k <> all (array['id', 'organization_id', 'email', 'role', 'status', 'expires_at',
                         'created_at', 'inviter_id'])
   limit 1;
  if v_column is not null then
    raise exception 'AUTH_COLUMN_NOT_WRITABLE' using detail = v_column;
  end if;
  return query
    insert into auth.invitation as i
      (id, organization_id, email, role, status, expires_at, created_at, inviter_id)
    select r.id, r.organization_id, r.email, r.role, coalesce(r.status, 'pending'),
           r.expires_at, coalesce(r.created_at, now()), r.inviter_id
      from jsonb_populate_record(null::auth.invitation, p_row) r
    returning to_jsonb(i);
end
$fn$;

-- With `p_expect_status` the row changes only while its status still has that value, so of two
-- callers claiming one invitation (pending -> accepted) one changes it and the other gets 0.
-- Returns the number of rows changed (0 or 1); the caller reads the row by its id.
create function platform_api.auth_invitation_update(
  p_id uuid, p_patch jsonb, p_expect_status text
) returns integer
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
declare
  v_column text;
  v_count integer;
begin
  select k into v_column from jsonb_object_keys(p_patch) k
   where k <> all (array['status'])
   limit 1;
  if v_column is not null then
    raise exception 'AUTH_COLUMN_NOT_WRITABLE' using detail = v_column;
  end if;
  update auth.invitation as i set
    status = case when p_patch ? 'status' then r.status else i.status end
    from jsonb_populate_record(null::auth.invitation, p_patch) r
   where i.id = p_id
     and (p_expect_status is null or i.status = p_expect_status);
  get diagnostics v_count = row_count;
  return v_count;
end
$fn$;

-- subscription ---------------------------------------------------------------------------------

create function platform_api.auth_subscription_by_stripe_id(p_stripe_subscription_id text)
returns setof jsonb
language sql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
  select to_jsonb(s) from auth.subscription s
   where s.stripe_subscription_id = p_stripe_subscription_id
     and p_stripe_subscription_id not in ('', '%')
$fn$;

-- `saveSubscription` of packages/server/src/billing/store.ts in one call: the row is inserted the
-- first time and updated after (keyed by `stripe_subscription_id`); a row that belongs to another
-- organization is left alone and nothing comes back. When it wrote a row with a Stripe customer
-- id, the organization gets that customer id if it has none. Takes the columns of that upsert
-- only; `id`, `plan` and `reference_id` are written on insert and never changed after.
create function platform_api.auth_subscription_save(p_row jsonb)
returns setof jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
declare
  v_column text;
  v_saved jsonb;
  v_reference uuid;
begin
  select k into v_column from jsonb_object_keys(p_row) k
   where k <> all (array['id', 'plan', 'reference_id', 'stripe_subscription_id',
                         'stripe_customer_id', 'status', 'seats', 'period_start', 'period_end',
                         'cancel_at_period_end', 'canceled_at', 'ended_at', 'billing_interval'])
   limit 1;
  if v_column is not null then
    raise exception 'AUTH_COLUMN_NOT_WRITABLE' using detail = v_column;
  end if;
  if p_row is null or coalesce(p_row ->> 'stripe_subscription_id', '') in ('', '%') then
    return;
  end if;
  insert into auth.subscription as s
    (id, plan, reference_id, stripe_subscription_id, stripe_customer_id, status, seats,
     period_start, period_end, cancel_at_period_end, canceled_at, ended_at, billing_interval)
  select r.id, r.plan, r.reference_id, r.stripe_subscription_id, r.stripe_customer_id,
         coalesce(r.status, 'incomplete'), r.seats, r.period_start, r.period_end,
         coalesce(r.cancel_at_period_end, false), r.canceled_at, r.ended_at, r.billing_interval
    from jsonb_populate_record(null::auth.subscription, p_row) r
  on conflict (stripe_subscription_id) do update set
    stripe_customer_id = coalesce(excluded.stripe_customer_id, s.stripe_customer_id),
    status = excluded.status,
    seats = excluded.seats,
    period_start = excluded.period_start,
    period_end = excluded.period_end,
    cancel_at_period_end = excluded.cancel_at_period_end,
    canceled_at = excluded.canceled_at,
    ended_at = excluded.ended_at,
    billing_interval = excluded.billing_interval
  where s.reference_id = excluded.reference_id
  returning to_jsonb(s), s.reference_id into v_saved, v_reference;
  if v_saved is null then
    return;
  end if;
  if coalesce(p_row ->> 'stripe_customer_id', '') <> '' then
    update auth.organization as o set stripe_customer_id = p_row ->> 'stripe_customer_id'
     where o.id = v_reference and o.stripe_customer_id is null;
  end if;
  return next v_saved;
end
$fn$;

-- The seat quantity of the organization's current subscription (active, trialing or past due,
-- `SEATED_STATUSES` of store.ts; the newest period first), or null when it has none.
create function platform_api.auth_subscription_seats(p_tenant_id uuid)
returns integer
language sql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
  select s.seats from auth.subscription s
   where s.reference_id = p_tenant_id
     and s.status in ('active', 'trialing', 'past_due') and s.seats is not null
   order by s.period_start desc nulls last, s.id
   limit 1
$fn$;

-- The Stripe customer of the tenant: its organization's, else its newest subscription's; null
-- when it has none.
create function platform_api.auth_customer_of_tenant(p_tenant_id uuid)
returns text
language sql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
  select coalesce(
    (select o.stripe_customer_id from auth.organization o where o.id = p_tenant_id),
    (select s.stripe_customer_id from auth.subscription s
      where s.reference_id = p_tenant_id and s.stripe_customer_id is not null
      order by s.period_start desc nulls last, s.id
      limit 1))
$fn$;

-- Executable by erp_client and erp_admin only (erp_admin also holds it through the default
-- privileges of 0001; PUBLIC never, as 0001 already arranges).
revoke execute on function
  platform_api.auth_organization_get(uuid[]),
  platform_api.auth_organization_by_slug(text),
  platform_api.auth_organization_by_customer(text),
  platform_api.auth_organization_insert(jsonb),
  platform_api.auth_organization_update(uuid, jsonb),
  platform_api.auth_member_get(uuid),
  platform_api.auth_member_list(uuid, uuid, int, int),
  platform_api.auth_member_by_user(uuid, int, int),
  platform_api.auth_member_count(uuid),
  platform_api.auth_member_insert(jsonb),
  platform_api.auth_member_update(uuid, jsonb),
  platform_api.auth_member_delete(uuid),
  platform_api.auth_invitation_get(uuid),
  platform_api.auth_invitation_list(uuid, int, int),
  platform_api.auth_invitation_count_open(uuid),
  platform_api.auth_invitation_count_recent(uuid),
  platform_api.auth_invitation_insert(jsonb),
  platform_api.auth_invitation_update(uuid, jsonb, text),
  platform_api.auth_subscription_by_stripe_id(text),
  platform_api.auth_subscription_save(jsonb),
  platform_api.auth_subscription_seats(uuid),
  platform_api.auth_customer_of_tenant(uuid)
from public;

grant execute on function
  platform_api.auth_organization_get(uuid[]),
  platform_api.auth_organization_by_slug(text),
  platform_api.auth_organization_by_customer(text),
  platform_api.auth_organization_insert(jsonb),
  platform_api.auth_organization_update(uuid, jsonb),
  platform_api.auth_member_get(uuid),
  platform_api.auth_member_list(uuid, uuid, int, int),
  platform_api.auth_member_by_user(uuid, int, int),
  platform_api.auth_member_count(uuid),
  platform_api.auth_member_insert(jsonb),
  platform_api.auth_member_update(uuid, jsonb),
  platform_api.auth_member_delete(uuid),
  platform_api.auth_invitation_get(uuid),
  platform_api.auth_invitation_list(uuid, int, int),
  platform_api.auth_invitation_count_open(uuid),
  platform_api.auth_invitation_count_recent(uuid),
  platform_api.auth_invitation_insert(jsonb),
  platform_api.auth_invitation_update(uuid, jsonb, text),
  platform_api.auth_subscription_by_stripe_id(text),
  platform_api.auth_subscription_save(jsonb),
  platform_api.auth_subscription_seats(uuid),
  platform_api.auth_customer_of_tenant(uuid)
to erp_client, erp_admin;
