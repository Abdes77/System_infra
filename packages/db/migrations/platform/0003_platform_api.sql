-- The narrow functions of schema platform_api (docs/contracts/tenancy.md §3). Each is
-- SECURITY DEFINER with a fixed search_path, owned by erp_migrator (the role that runs this
-- file) and granted by name: erp_client and erp_admin, except signup_create_staff, which only
-- erp_admin may call. An error is `raise exception '<CODE>'`: SQLSTATE P0001, the code as the
-- whole message. Arguments are prefixed `p_` so that they never shadow a column.

-- Shared by signup_create and signup_create_staff. Lives in `platform`, which no app role reaches.
create function platform.signup_insert(
  p_id uuid, p_email text, p_user_id uuid, p_company_name text, p_subdomain text,
  p_plan_key text, p_seats int, p_status text
) returns setof platform.signups
language plpgsql
set search_path = pg_catalog, platform
as $fn$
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
  if p_subdomain in ('admin', 'app', 'api', 'www', 'staging') then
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
$fn$;

create function platform_api.resolve_host(p_host text)
returns table (
  tenant_id uuid, status text, database_id text, region text, name text, branding jsonb
)
language sql
security definer
set search_path = pg_catalog, platform
as $fn$
  select t.id, t.status, t.database_id, t.region, t.name, t.branding
    from platform.tenant_domains d
    join platform.tenants t on t.id = d.tenant_id
   where d.hostname = p_host and d.status = 'active'
$fn$;

create function platform_api.tenant_runtime(p_tenant_id uuid)
returns table (
  status text, database_id text, plan_key text, features jsonb, limits jsonb,
  past_due_since timestamptz, grace_until timestamptz, billing_user_id uuid, locked boolean
)
language sql
security definer
set search_path = pg_catalog, platform
as $fn$
  select t.status, t.database_id, t.plan_key,
         (select coalesce(jsonb_agg(k.key order by k.key collate "C"), '[]'::jsonb)
            from (select pf.feature_key as key
                    from platform.plan_features pf
                   where pf.plan_key = t.plan_key
                     and coalesce(o.features -> pf.feature_key, 'null'::jsonb) <> 'false'::jsonb
                  union
                  select e.key
                    from jsonb_each(coalesce(o.features, '{}'::jsonb)) e
                   where e.value = 'true'::jsonb) k),
         coalesce(p.limits, '{}'::jsonb) || coalesce(o.limits, '{}'::jsonb),
         b.past_due_since, o.grace_until, b.billing_user_id,
         coalesce(
           b.past_due_since is not null
           and now() > coalesce(o.grace_until,
                                b.past_due_since + coalesce(o.grace_days, 14) * interval '1 day'),
           false)
    from platform.tenants t
    left join platform.plans p on p.key = t.plan_key
    left join platform.tenant_overrides o on o.tenant_id = t.id
    left join platform.tenant_billing b on b.tenant_id = t.id
   where t.id = p_tenant_id
$fn$;

create function platform_api.template_version(p_template_id uuid, p_version int)
returns table (template_id uuid, key text, version int, doc jsonb, published_at timestamptz)
language sql
security definer
set search_path = pg_catalog, platform
as $fn$
  select v.template_id, t.key, v.version, v.doc, v.published_at
    from platform.template_versions v
    join platform.templates t on t.id = v.template_id
   where v.template_id = p_template_id and v.version = p_version and v.status = 'published'
$fn$;

create function platform_api.latest_template(p_key text)
returns table (template_id uuid, key text, version int, doc jsonb, published_at timestamptz)
language sql
security definer
set search_path = pg_catalog, platform
as $fn$
  select v.template_id, t.key, v.version, v.doc, v.published_at
    from platform.templates t
    join platform.template_versions v on v.template_id = t.id and v.status = 'published'
   where t.key = p_key
   order by v.version desc
   limit 1
$fn$;

create function platform_api.signup_create(
  p_id uuid, p_email text, p_user_id uuid, p_company_name text, p_subdomain text,
  p_plan_key text, p_seats int
) returns setof platform.signups
language sql
security definer
set search_path = pg_catalog, platform
as $fn$
  select * from platform.signup_insert(
    p_id, p_email, p_user_id, p_company_name, p_subdomain, p_plan_key, p_seats, 'started')
$fn$;

create function platform_api.signup_create_staff(
  p_id uuid, p_email text, p_user_id uuid, p_company_name text, p_subdomain text,
  p_plan_key text, p_seats int
) returns setof platform.signups
language sql
security definer
set search_path = pg_catalog, platform
as $fn$
  select * from platform.signup_insert(
    p_id, p_email, p_user_id, p_company_name, p_subdomain, p_plan_key, p_seats, 'paid')
$fn$;

create function platform_api.signup_get(p_id uuid)
returns setof platform.signups
language sql
security definer
set search_path = pg_catalog, platform
as $fn$
  select * from platform.signups s where s.id = p_id
$fn$;

create function platform_api.signup_mark_paid(p_id uuid)
returns setof platform.signups
language plpgsql
security definer
set search_path = pg_catalog, platform
as $fn$
begin
  perform 1 from platform.signups s where s.id = p_id for update;
  if not found then
    raise exception 'SIGNUP_NOT_FOUND';
  end if;
  update platform.signups s set status = 'paid' where s.id = p_id and s.status = 'started';
  return query select * from platform.signups s where s.id = p_id;
end
$fn$;

create function platform_api.provision_tenant(
  p_signup_id uuid, p_tenant_id uuid, p_owner_user_id uuid, p_hostname text
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog, platform
as $fn$
declare
  v_signup platform.signups;
  v_region text;
  v_constraint text;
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
  if v_signup.subdomain in ('admin', 'app', 'api', 'www', 'staging') then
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
$fn$;

create function platform_api.billing_set_past_due(p_tenant_id uuid, p_since timestamptz)
returns void
language plpgsql
security definer
set search_path = pg_catalog, platform
as $fn$
begin
  perform 1 from platform.tenants t where t.id = p_tenant_id;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
  -- A clock that runs keeps its earlier value; null stops it.
  insert into platform.tenant_billing as b (tenant_id, billing_user_id, past_due_since, updated_at)
  values (p_tenant_id, null, p_since, now())
  on conflict (tenant_id) do update
    set past_due_since = case when p_since is null then null
                              else coalesce(b.past_due_since, p_since) end,
        updated_at = now();
end
$fn$;

create function platform_api.handoff_create(p_user_id uuid, p_tenant_id uuid)
returns table (id uuid, token text, expires_at timestamptz)
language plpgsql
security definer
set search_path = pg_catalog, platform
as $fn$
#variable_conflict use_variable
declare
  v_id uuid := gen_random_uuid();
  -- 64 random hex characters; only their SHA-256 is stored.
  v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_expires timestamptz := now() + interval '60 seconds';
begin
  perform 1 from platform.tenants t where t.id = p_tenant_id and t.status = 'active';
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
  insert into platform.handoffs
    (id, token_hash, kind, user_id, tenant_id, staff_id, expires_at, used_at)
  values
    (v_id, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), 'self', p_user_id, p_tenant_id,
     null, v_expires, null);
  return query select v_id, v_token, v_expires;
end
$fn$;

create function platform_api.handoff_redeem(p_token_hash text)
returns table (id uuid, kind text, user_id uuid, tenant_id uuid, staff_id uuid)
language sql
security definer
set search_path = pg_catalog, platform
as $fn$
  update platform.handoffs h set used_at = now()
   where h.token_hash = p_token_hash and h.used_at is null and h.expires_at > now()
  returning h.id, h.kind, h.user_id, h.tenant_id, h.staff_id
$fn$;

create function platform_api.branding_set(p_tenant_id uuid, p_branding jsonb)
returns void
language plpgsql
security definer
set search_path = pg_catalog, platform
as $fn$
begin
  if p_branding is null or jsonb_typeof(p_branding) <> 'object'
     or exists (select 1 from jsonb_object_keys(p_branding) k
                 where k not in ('logoFileId', 'colors')) then
    raise exception 'INVALID_BRANDING';
  end if;
  update platform.tenants t set branding = p_branding where t.id = p_tenant_id;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
end
$fn$;

create function platform_api.usage_add(p_batch jsonb)
returns void
language plpgsql
security definer
set search_path = pg_catalog, platform
as $fn$
declare
  v_item jsonb;
  v_tenant uuid;
  v_day date;
  v_value numeric;
  v_set boolean;
begin
  if p_batch is null or jsonb_typeof(p_batch) <> 'array' then
    raise exception 'INVALID_BATCH';
  end if;
  for v_item in select e.value from jsonb_array_elements(p_batch) e loop
    if jsonb_typeof(v_item) <> 'object'
       or jsonb_typeof(v_item -> 'tenantId') is distinct from 'string'
       or jsonb_typeof(v_item -> 'day') is distinct from 'string'
       or jsonb_typeof(v_item -> 'metric') is distinct from 'string'
       or jsonb_typeof(v_item -> 'value') is distinct from 'number'
       or (v_item ? 'set' and jsonb_typeof(v_item -> 'set') <> 'boolean') then
      raise exception 'INVALID_BATCH';
    end if;
    begin
      v_tenant := (v_item ->> 'tenantId')::uuid;
      if (v_item ->> 'day') !~ '^\d{4}-\d{2}-\d{2}$' then
        raise exception 'INVALID_BATCH';
      end if;
      v_day := (v_item ->> 'day')::date;
      v_value := (v_item ->> 'value')::numeric;
      if v_value <> trunc(v_value) or abs(v_value) > 9007199254740991 then
        raise exception 'INVALID_BATCH';
      end if;
    exception when invalid_text_representation or datetime_field_overflow
                   or invalid_datetime_format or numeric_value_out_of_range then
      raise exception 'INVALID_BATCH';
    end;
    if (v_item ->> 'metric') = '' then
      raise exception 'INVALID_BATCH';
    end if;
    v_set := coalesce((v_item ->> 'set')::boolean, false);
    if not exists (select 1 from platform.tenants t where t.id = v_tenant) then
      continue;
    end if;
    insert into platform.usage_daily as u (tenant_id, day, metric, value)
    values (v_tenant, v_day, v_item ->> 'metric', v_value::bigint)
    on conflict (tenant_id, day, metric) do update
      set value = case when v_set then excluded.value else u.value + excluded.value end;
  end loop;
end
$fn$;

create function platform_api.funnel_track(p_signup_id uuid, p_tenant_id uuid, p_event text)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, platform
as $fn$
declare
  v_signup uuid := p_signup_id;
  v_rows bigint;
begin
  if p_event is null
     or p_event not in ('signup_started', 'payment_completed', 'workspace_first_opened') then
    raise exception 'UNKNOWN_EVENT';
  end if;
  if v_signup is null then
    select s.id into v_signup from platform.signups s where s.tenant_id = p_tenant_id limit 1;
    if v_signup is null then
      return false;
    end if;
  elsif not exists (select 1 from platform.signups s where s.id = v_signup) then
    return false;
  end if;
  insert into platform.funnel_events (id, signup_id, tenant_id, event, at)
  values (gen_random_uuid(), v_signup, p_tenant_id, p_event, now())
  on conflict (signup_id, event) do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 1 then
    return true;
  end if;
  if p_tenant_id is not null then
    update platform.funnel_events f set tenant_id = p_tenant_id
     where f.signup_id = v_signup and f.event = p_event and f.tenant_id is null;
  end if;
  return false;
end
$fn$;

create function platform_api.sweep_tenants(p_after uuid, p_lim int)
returns setof uuid
language plpgsql
security definer
set search_path = pg_catalog, platform
as $fn$
begin
  if p_lim is null or p_lim < 1 or p_lim > 1000 then
    raise exception 'INVALID_LIMIT';
  end if;
  return query
    select t.id from platform.tenants t
     where t.status = 'active' and (p_after is null or t.id > p_after)
     order by t.id
     limit p_lim;
end
$fn$;

create function platform_api.job_cursor_get(p_name text)
returns text
language sql
security definer
set search_path = pg_catalog, platform
as $fn$
  select j.cursor from platform.job_cursors j where j.name = p_name
$fn$;

create function platform_api.job_cursor_set(p_name text, p_cursor text)
returns void
language sql
security definer
set search_path = pg_catalog, platform
as $fn$
  insert into platform.job_cursors as j (name, cursor, updated_at)
  values (p_name, p_cursor, now())
  on conflict (name) do update set cursor = excluded.cursor, updated_at = now()
$fn$;

-- erp_admin already holds EXECUTE on every function of this schema (default privileges of
-- 0001); erp_client is granted by name, and not on signup_create_staff.
grant execute on function
  platform_api.resolve_host(text),
  platform_api.tenant_runtime(uuid),
  platform_api.template_version(uuid, int),
  platform_api.latest_template(text),
  platform_api.signup_create(uuid, text, uuid, text, text, text, int),
  platform_api.signup_get(uuid),
  platform_api.signup_mark_paid(uuid),
  platform_api.provision_tenant(uuid, uuid, uuid, text),
  platform_api.billing_set_past_due(uuid, timestamptz),
  platform_api.handoff_create(uuid, uuid),
  platform_api.handoff_redeem(text),
  platform_api.branding_set(uuid, jsonb),
  platform_api.usage_add(jsonb),
  platform_api.funnel_track(uuid, uuid, text),
  platform_api.sweep_tenants(uuid, int),
  platform_api.job_cursor_get(text),
  platform_api.job_cursor_set(text, text)
to erp_client, erp_admin;
