-- Track T01A after merging main (track TSEC1): the SECURITY DEFINER functions of track T01A follow
-- both rules of docs/contracts/tenancy.md §3 and of packages/db/test/security/definer-rules.ts.
--
-- 1. Types. Every type name in the bodies of T01A's functions is written with its schema
--    (`pg_catalog.text`, `pg_catalog.int4`, `'1 day'::pg_catalog.interval`), as 0090 did for the
--    functions before part 1, so no type a caller creates in its own temporary schema is looked
--    up inside them (finding F-17). The search_path stays `pg_catalog, <schema>, pg_temp`
--    (0120, 0121). The rules, arguments, results and grants of each function are unchanged: each
--    body below is the one of its latest T01A migration with the type names qualified.
-- 2. Order. The migrator applies every file not yet applied, whatever its number, so a database
--    that had T01A's files before 0090 arrived got 0090's versions of `platform.signup_insert`,
--    `platform_api.domain_request` and `platform_api.provision_tenant` (without the reserved
--    names of 0105 and 0125, the hostname rule of 0124 and the tenant domain of 0105) and its
--    grant of `platform_api.branding_set` to erp_client, which 0102 had revoked (finding F-02).
--    This file re-creates those three as T01A has them and revokes the grant again. On a database
--    migrated in order (0090 before 0100) it changes nothing but the type names.
--
-- `create or replace` keeps the owner and the grants.

CREATE OR REPLACE FUNCTION platform.signup_insert(p_id uuid, p_email text, p_user_id uuid, p_company_name text, p_subdomain text, p_plan_key text, p_seats integer, p_status text)
 RETURNS SETOF platform.signups
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'platform', 'pg_temp'
AS $function$
declare
  v_row platform.signups;
begin
  -- The same id again: the existing row, unchanged.
  if exists (select 1 from platform.signups s where s.id = p_id) then
    return query select * from platform.signups s where s.id = p_id;
    return;
  end if;
  if p_subdomain is null or p_subdomain !~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$' then
    raise exception 'INVALID_SUBDOMAIN';
  end if;
  if platform.subdomain_reserved(p_subdomain) then
    raise exception 'RESERVED_SUBDOMAIN';
  end if;
  if exists (select 1 from platform.tenants t where t.subdomain = p_subdomain)
     or exists (select 1 from platform.signups s
                 where s.subdomain = p_subdomain and s.status in ('paid', 'provisioned')) then
    raise exception 'SUBDOMAIN_TAKEN';
  end if;
  if p_plan_key is null or not exists (select 1 from platform.plans p where p.key = p_plan_key) then
    raise exception 'UNKNOWN_PLAN';
  end if;
  if p_seats is null or p_seats < 1 then
    raise exception 'INVALID_SEATS';
  end if;
  insert into platform.signups
    (id, email, user_id, company_name, subdomain, plan_key, seats, status, created_at)
  values
    (p_id, p_email, p_user_id, p_company_name, p_subdomain, p_plan_key, p_seats, p_status, now())
  returning * into v_row;
  return next v_row;
end
$function$;

CREATE OR REPLACE FUNCTION platform_api.auth_counter_hit(p_key text, p_window_seconds integer)
 RETURNS TABLE(count integer, expires_at timestamp with time zone)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'auth', 'pg_temp'
AS $function$
  with hashed as (
    select 'rate-limit:' || p_key as identifier,
           substring(sha256(convert_to('rate-limit:' || p_key, 'UTF8')) from 1 for 16) as b
     where p_key not in ('', '%') and p_window_seconds >= 1
  ), keyed as (
    select h.identifier,
           encode(set_byte(set_byte(h.b, 6, (get_byte(h.b, 6) & 15) | 128),
                           8, (get_byte(h.b, 8) & 63) | 128), 'hex')::pg_catalog.uuid as id
      from hashed h
  )
  insert into auth.verification as v (id, identifier, value, expires_at)
  select k.id, k.identifier, '1', now() + make_interval(secs => p_window_seconds) from keyed k
  on conflict (id) do update
    set value = case when v.expires_at <= now() then '1' else (v.value::pg_catalog.int4 + 1)::pg_catalog.text end,
        expires_at = case when v.expires_at <= now() then excluded.expires_at
                          else v.expires_at end,
        updated_at = now()
  returning v.value::pg_catalog.int4, v.expires_at
$function$;

CREATE OR REPLACE FUNCTION platform_api.auth_invitation_count_open(p_organization_id uuid)
 RETURNS integer
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'auth', 'pg_temp'
AS $function$
  select count(*)::pg_catalog.int4 from auth.invitation i
   where i.organization_id = p_organization_id
     and i.status = 'pending' and i.expires_at > now()
$function$;

CREATE OR REPLACE FUNCTION platform_api.auth_invitation_count_recent(p_organization_id uuid)
 RETURNS integer
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'auth', 'pg_temp'
AS $function$
  select count(*)::pg_catalog.int4 from auth.invitation i
   where i.organization_id = p_organization_id
     and i.created_at > now() - '24 hours'::pg_catalog.interval
$function$;

CREATE OR REPLACE FUNCTION platform_api.auth_invitation_insert(p_row jsonb)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'auth', 'pg_temp'
AS $function$
declare
  v_column pg_catalog.text;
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
$function$;

CREATE OR REPLACE FUNCTION platform_api.auth_invitation_update(p_id uuid, p_patch jsonb, p_expect_status text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'auth', 'pg_temp'
AS $function$
declare
  v_column pg_catalog.text;
  v_count pg_catalog.int4;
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
$function$;

CREATE OR REPLACE FUNCTION platform_api.auth_member_count(p_organization_id uuid)
 RETURNS integer
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'auth', 'pg_temp'
AS $function$
  select count(*)::pg_catalog.int4 from auth.member m where m.organization_id = p_organization_id
$function$;

CREATE OR REPLACE FUNCTION platform_api.auth_member_insert(p_row jsonb)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'auth', 'pg_temp'
AS $function$
declare
  v_column pg_catalog.text;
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
$function$;

CREATE OR REPLACE FUNCTION platform_api.auth_member_update(p_id uuid, p_patch jsonb)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'auth', 'pg_temp'
AS $function$
declare
  v_column pg_catalog.text;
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
$function$;

CREATE OR REPLACE FUNCTION platform_api.auth_organization_insert(p_row jsonb)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'auth', 'pg_temp'
AS $function$
declare
  v_column pg_catalog.text;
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
$function$;

CREATE OR REPLACE FUNCTION platform_api.auth_organization_update(p_id uuid, p_patch jsonb)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'auth', 'pg_temp'
AS $function$
declare
  v_column pg_catalog.text;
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
$function$;

CREATE OR REPLACE FUNCTION platform_api.auth_session_delete_by_user(p_user_id uuid, p_ids uuid[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'auth', 'pg_temp'
AS $function$
declare
  v_count pg_catalog.int4;
begin
  if cardinality(p_ids) > 200 then
    raise exception 'AUTH_TOO_MANY_KEYS';
  end if;
  delete from auth.session s
   where s.user_id = p_user_id
     and s.id = any (p_ids);
  get diagnostics v_count = row_count;
  return v_count;
end
$function$;

CREATE OR REPLACE FUNCTION platform_api.auth_session_insert(p_row jsonb)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'auth', 'pg_temp'
AS $function$
declare
  v_column pg_catalog.text;
  v_row auth.session;
begin
  select k into v_column from jsonb_object_keys(p_row) k
   where k <> all (array['id', 'expires_at', 'token', 'created_at', 'updated_at', 'ip_address',
                         'user_agent', 'user_id', 'active_organization_id', 'tenant_id',
                         'support_staff_id', 'handoff_id', 'host'])
   limit 1;
  if v_column is not null then
    raise exception 'AUTH_COLUMN_NOT_WRITABLE' using detail = v_column;
  end if;
  v_row := jsonb_populate_record(null::auth.session, p_row);
  if v_row.support_staff_id is not null and v_row.handoff_id is null then
    raise exception 'AUTH_HANDOFF_REQUIRED';
  end if;
  if v_row.handoff_id is not null then
    -- A session without an id is never stored; it must not pass as "no session yet" either.
    if v_row.id is null then
      raise exception 'AUTH_HANDOFF_MISMATCH';
    end if;
    update platform.handoffs h set session_id = v_row.id
     where h.id = v_row.handoff_id
       and h.session_id is null
       and h.used_at is not null
       and h.used_at > now() - '2 minutes'::pg_catalog.interval
       and h.user_id = v_row.user_id
       and h.tenant_id = v_row.tenant_id
       and h.staff_id is not distinct from v_row.support_staff_id;
    if not found then
      raise exception 'AUTH_HANDOFF_MISMATCH';
    end if;
    if exists (select 1 from auth.session s where s.handoff_id = v_row.handoff_id) then
      raise exception 'AUTH_HANDOFF_MISMATCH';
    end if;
  end if;
  return query
    insert into auth.session as s
      (id, expires_at, token, created_at, updated_at, ip_address, user_agent, user_id,
       active_organization_id, tenant_id, support_staff_id, handoff_id, host)
    values
      (v_row.id, v_row.expires_at, v_row.token, coalesce(v_row.created_at, now()),
       v_row.updated_at, v_row.ip_address, v_row.user_agent, v_row.user_id,
       v_row.active_organization_id, v_row.tenant_id, v_row.support_staff_id, v_row.handoff_id,
       v_row.host)
    returning to_jsonb(s);
end
$function$;

CREATE OR REPLACE FUNCTION platform_api.auth_session_update(p_token text, p_patch jsonb)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'auth', 'pg_temp'
AS $function$
declare
  v_column pg_catalog.text;
begin
  select k into v_column from jsonb_object_keys(p_patch) k
   where k <> all (array['expires_at', 'updated_at', 'active_organization_id'])
   limit 1;
  if v_column is not null then
    raise exception 'AUTH_COLUMN_NOT_WRITABLE' using detail = v_column;
  end if;
  return query
    update auth.session as s set
      expires_at = case when not p_patch ? 'expires_at' then s.expires_at
                        when s.support_staff_id is null then r.expires_at
                        else least(s.expires_at, r.expires_at) end,
      updated_at = case when p_patch ? 'updated_at' then r.updated_at else s.updated_at end,
      active_organization_id = case when p_patch ? 'active_organization_id'
                                    then r.active_organization_id
                                    else s.active_organization_id end
      from jsonb_populate_record(null::auth.session, p_patch) r
     where s.token = p_token and p_token not in ('', '%')
    returning to_jsonb(s);
end
$function$;

CREATE OR REPLACE FUNCTION platform_api.auth_subscription_save(p_row jsonb)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'auth', 'pg_temp'
AS $function$
declare
  v_column pg_catalog.text;
  v_saved pg_catalog.jsonb;
  v_reference pg_catalog.uuid;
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
$function$;

CREATE OR REPLACE FUNCTION platform_api.auth_user_insert(p_row jsonb)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'auth', 'pg_temp'
AS $function$
declare
  v_column pg_catalog.text;
begin
  select k into v_column from jsonb_object_keys(p_row) k
   where k <> all (array['id', 'name', 'email', 'email_verified', 'image', 'created_at',
                         'updated_at', 'stripe_customer_id'])
   limit 1;
  if v_column is not null then
    raise exception 'AUTH_COLUMN_NOT_WRITABLE' using detail = v_column;
  end if;
  return query
    insert into auth."user" as u
      (id, name, email, email_verified, image, created_at, updated_at, stripe_customer_id)
    select r.id, r.name, r.email, coalesce(r.email_verified, false), r.image,
           coalesce(r.created_at, now()), coalesce(r.updated_at, now()), r.stripe_customer_id
      from jsonb_populate_record(null::auth."user", p_row) r
    returning to_jsonb(u);
end
$function$;

CREATE OR REPLACE FUNCTION platform_api.auth_user_update(p_id uuid, p_patch jsonb)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'auth', 'pg_temp'
AS $function$
declare
  v_column pg_catalog.text;
begin
  select k into v_column from jsonb_object_keys(p_patch) k
   where k <> all (array['name', 'image', 'email_verified', 'updated_at'])
   limit 1;
  if v_column is not null then
    raise exception 'AUTH_COLUMN_NOT_WRITABLE' using detail = v_column;
  end if;
  return query
    update auth."user" as u set
      name = case when p_patch ? 'name' then r.name else u.name end,
      image = case when p_patch ? 'image' then r.image else u.image end,
      email_verified = case when p_patch ? 'email_verified' then r.email_verified
                            else u.email_verified end,
      updated_at = case when p_patch ? 'updated_at' then r.updated_at else u.updated_at end
      from jsonb_populate_record(null::auth."user", p_patch) r
     where u.id = p_id
    returning to_jsonb(u);
end
$function$;

CREATE OR REPLACE FUNCTION platform_api.auth_verification_delete_expired(p_identifier text)
 RETURNS integer
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'auth', 'pg_temp'
AS $function$
  with gone as (
    delete from auth.verification v
     where v.expires_at < now()
       and (p_identifier is null
            or (p_identifier not in ('', '%') and v.identifier = p_identifier))
    returning 1
  )
  select count(*)::pg_catalog.int4 from gone
$function$;

CREATE OR REPLACE FUNCTION platform_api.auth_verification_insert(p_row jsonb)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'auth', 'pg_temp'
AS $function$
declare
  v_column pg_catalog.text;
begin
  select k into v_column from jsonb_object_keys(p_row) k
   where k <> all (array['id', 'identifier', 'value', 'expires_at', 'created_at', 'updated_at'])
   limit 1;
  if v_column is not null then
    raise exception 'AUTH_COLUMN_NOT_WRITABLE' using detail = v_column;
  end if;
  return query
    insert into auth.verification as v (id, identifier, value, expires_at, created_at, updated_at)
    select r.id, r.identifier, r.value, r.expires_at, coalesce(r.created_at, now()),
           coalesce(r.updated_at, now())
      from jsonb_populate_record(null::auth.verification, p_row) r
    returning to_jsonb(v);
end
$function$;

CREATE OR REPLACE FUNCTION platform_api.auth_verification_update(p_id uuid, p_patch jsonb)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'auth', 'pg_temp'
AS $function$
declare
  v_column pg_catalog.text;
begin
  select k into v_column from jsonb_object_keys(p_patch) k
   where k <> all (array['value', 'expires_at', 'updated_at'])
   limit 1;
  if v_column is not null then
    raise exception 'AUTH_COLUMN_NOT_WRITABLE' using detail = v_column;
  end if;
  return query
    update auth.verification as v set
      value = case when p_patch ? 'value' then r.value else v.value end,
      expires_at = case when p_patch ? 'expires_at' then r.expires_at else v.expires_at end,
      updated_at = case when p_patch ? 'updated_at' then r.updated_at else v.updated_at end
      from jsonb_populate_record(null::auth.verification, p_patch) r
     where v.id = p_id
    returning to_jsonb(v);
end
$function$;

CREATE OR REPLACE FUNCTION platform_api.billing_stage(p_tenant_id uuid)
 RETURNS TABLE(stage text, restricted_at timestamp with time zone, shut_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'platform', 'pg_temp'
AS $function$
declare
  v_since pg_catalog.timestamptz;
  v_grace_days pg_catalog.int4;
  v_grace_until pg_catalog.timestamptz;
  v_shut_days pg_catalog.int4;
  v_shut_until pg_catalog.timestamptz;
  v_restricted pg_catalog.timestamptz;
  v_shut pg_catalog.timestamptz;
begin
  select b.past_due_since, coalesce(o.grace_days, 14), o.grace_until,
         coalesce(o.shut_days, 30), o.shut_until
    into v_since, v_grace_days, v_grace_until, v_shut_days, v_shut_until
    from platform.tenants t
    left join platform.tenant_overrides o on o.tenant_id = t.id
    left join platform.tenant_billing b on b.tenant_id = t.id
   where t.id = p_tenant_id;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
  if v_since is null then
    return query select 'ok'::pg_catalog.text, null::pg_catalog.timestamptz, null::pg_catalog.timestamptz;
    return;
  end if;
  v_restricted := coalesce(v_grace_until, v_since + v_grace_days * '1 day'::pg_catalog.interval);
  v_shut := coalesce(v_shut_until,
                     v_restricted + greatest(v_shut_days - v_grace_days, 0) * '1 day'::pg_catalog.interval);
  return query select
    case when now() < v_restricted then 'past_due'
         when now() < v_shut then 'restricted'
         else 'shut' end,
    v_restricted,
    v_shut;
end
$function$;

CREATE OR REPLACE FUNCTION platform_api.domain_check_record(p_tenant_id uuid, p_hostname text, p_ok boolean)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'platform', 'pg_temp'
AS $function$
declare
  v_failing pg_catalog.timestamptz;
begin
  if p_ok is null then -- no outcome: nothing to record
    raise exception 'DOMAIN_NOT_FOUND';
  end if;
  update platform.tenant_domains d
     set checked_at = now(),
         failing_since = case when p_ok then null else coalesce(d.failing_since, now()) end
   where d.tenant_id = p_tenant_id and d.hostname = p_hostname and d.kind = 'custom'
  returning d.failing_since into v_failing;
  if not found then
    raise exception 'DOMAIN_NOT_FOUND';
  end if;
  return v_failing;
end
$function$;

CREATE OR REPLACE FUNCTION platform_api.domain_deactivate(p_tenant_id uuid, p_hostname text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'platform', 'pg_temp'
AS $function$
declare
  v_ended pg_catalog.int4;
begin
  delete from platform.tenant_domains d
   where d.tenant_id = p_tenant_id and d.hostname = p_hostname and d.kind = 'custom';
  if not found then
    raise exception 'DOMAIN_NOT_FOUND';
  end if;
  delete from auth.session s
   where s.tenant_id = p_tenant_id and s.host = p_hostname;
  get diagnostics v_ended = row_count;
  return v_ended;
end
$function$;

CREATE OR REPLACE FUNCTION platform_api.domain_due(p_tenant_id uuid)
 RETURNS TABLE(hostname text, status text, requested_at timestamp with time zone, checked_at timestamp with time zone, failing_since timestamp with time zone)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'platform', 'pg_temp'
AS $function$
  select d.hostname, d.status, d.requested_at, d.checked_at, d.failing_since
    from platform.tenant_domains d
   where d.tenant_id = p_tenant_id and d.kind = 'custom'
     and (d.status = 'pending'
          or (d.status = 'active'
              and (d.checked_at is null
                   or d.checked_at <= now() - '60 minutes'::pg_catalog.interval
                   or d.failing_since <= now() - '48 hours'::pg_catalog.interval)))
   order by d.requested_at, d.hostname
$function$;

CREATE OR REPLACE FUNCTION platform_api.domain_request(p_tenant_id uuid, p_hostname text)
 RETURNS TABLE(hostname text, kind text, status text, verified_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'platform', 'pg_temp'
AS $function$
declare
  v_app_domain pg_catalog.text;
begin
  -- The app domain is the part of the tenant's own subdomain address after `<subdomain>.`.
  select substr(d.hostname, length(t.subdomain) + 2)
    into v_app_domain
    from platform.tenants t
    join platform.tenant_domains d on d.tenant_id = t.id and d.kind = 'subdomain'
   where t.id = p_tenant_id and t.status = 'active'
   order by d.hostname
   limit 1;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
  if p_hostname is null
     or length(p_hostname) > 253
     or p_hostname !~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?[.])+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$' then
    raise exception 'INVALID_HOSTNAME';
  end if;
  if p_hostname = v_app_domain or p_hostname like '%.' || v_app_domain then
    raise exception 'RESERVED_HOSTNAME';
  end if;
  if exists (select 1 from platform.tenant_domains d where d.hostname = p_hostname) then
    raise exception 'HOSTNAME_TAKEN';
  end if;
  if (select count(*) from platform.tenant_domains d
       where d.tenant_id = p_tenant_id and d.kind = 'custom') >= 10 then
    raise exception 'TOO_MANY_DOMAINS';
  end if;
  return query
    insert into platform.tenant_domains as d (hostname, tenant_id, kind, status, verified_at)
    values (p_hostname, p_tenant_id, 'custom', 'pending', null)
    returning d.hostname, d.kind, d.status, d.verified_at;
end
$function$;

CREATE OR REPLACE FUNCTION platform_api.provision_tenant(p_signup_id uuid, p_tenant_id uuid, p_owner_user_id uuid, p_hostname text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'platform', 'pg_temp'
AS $function$
declare
  v_signup platform.signups;
  v_region pg_catalog.text;
  v_constraint pg_catalog.text;
begin
  select * into v_signup from platform.signups s where s.id = p_signup_id for update;
  if not found then
    raise exception 'SIGNUP_NOT_FOUND';
  end if;
  if v_signup.status = 'provisioned' then
    return v_signup.tenant_id;
  end if;
  if v_signup.status <> 'paid' then
    raise exception 'SIGNUP_NOT_PAID';
  end if;
  if platform.subdomain_reserved(v_signup.subdomain) then
    raise exception 'RESERVED_SUBDOMAIN';
  end if;
  if exists (select 1 from platform.tenants t where t.subdomain = v_signup.subdomain) then
    raise exception 'SUBDOMAIN_TAKEN';
  end if;
  if p_hostname is null or p_hostname <> lower(p_hostname)
     or left(p_hostname, length(v_signup.subdomain) + 1) <> v_signup.subdomain || '.' then
    raise exception 'INVALID_HOSTNAME';
  end if;

  select d.region into v_region from platform.databases d where d.id = 'main';
  begin
    insert into platform.tenants
      (id, name, subdomain, status, region, database_id, plan_key, created_at)
    values
      (p_tenant_id, v_signup.company_name, v_signup.subdomain, 'active', v_region, 'main',
       v_signup.plan_key, now());
    insert into platform.tenant_domains (hostname, tenant_id, kind, status, verified_at)
    values (p_hostname, p_tenant_id, 'subdomain', 'active', now());
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'tenants_pkey' then
      raise;
    end if;
    raise exception 'SUBDOMAIN_TAKEN';
  end;
  insert into platform.tenant_billing (tenant_id, billing_user_id, updated_at)
  values (p_tenant_id, p_owner_user_id, now());
  update platform.signups s set status = 'provisioned', tenant_id = p_tenant_id
   where s.id = p_signup_id;
  update platform.funnel_events f set tenant_id = p_tenant_id
   where f.signup_id = p_signup_id and f.tenant_id is null;
  return p_tenant_id;
end
$function$;

-- F-02: branding_set belongs to erp_admin only (0102), whatever order 0090 was applied in.
revoke execute on function platform_api.branding_set(uuid, jsonb) from erp_client;
