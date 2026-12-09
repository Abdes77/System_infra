-- Hardens every function of the platform database that is SECURITY DEFINER or sets a search_path
-- (0002, 0003, 0005, 0007; track TSEC1, QSEC1.1 and QSEC1.2) against the caller's temporary
-- schema. The rules, arguments, results and grants of each function are unchanged.
--
-- 1. The search path. With `search_path = pg_catalog, platform` PostgreSQL still searches the
--    caller's temporary schema (pg_temp) first for a relation or TYPE name. The client role may
--    create temporary objects: a caller who created the type `pg_temp.date` (or text, uuid,
--    jsonb, ...) and a cast to it with a function of its own had that function run inside these
--    functions as their owner, erp_migrator. The path is now `pg_catalog, platform, pg_temp`:
--    pg_temp named last is searched last (docs/contracts/tenancy.md §3).
-- 2. Type names. Every type name in the arguments, results and bodies below is written with its
--    schema (`pg_catalog.text`, `platform.signups`), in the declarations and in the casts, so no
--    name in them is looked up in the temporary schema at all; `interval '1 day'` is written
--    `'1 day'::pg_catalog.interval`. A pattern holds no backslash: `\d` is `[[:digit:]]` (what
--    PostgreSQL defines it as) and `\.` is `[.]`, so no setting (standard_conforming_strings)
--    changes what it accepts. Each accepts exactly the text it accepted before.
--
-- `create or replace` keeps the owner and the grants; the grants of the creating files are
-- restated by name all the same. As in T14R's 1401_money_fx_rates_qualified_types.sql.

-- From 0002: a published template version never changes and is never deleted.
create or replace function platform.template_versions_guard() returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if old.status = 'published' then
    raise exception 'template version % of % is published and cannot be changed',
      old.version, old.template_id using errcode = 'restrict_violation';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end
$fn$;

-- From 0003: shared by signup_create and signup_create_staff.
create or replace function platform.signup_insert(
  p_id pg_catalog.uuid, p_email pg_catalog.text, p_user_id pg_catalog.uuid,
  p_company_name pg_catalog.text, p_subdomain pg_catalog.text, p_plan_key pg_catalog.text,
  p_seats pg_catalog.int4, p_status pg_catalog.text
) returns setof platform.signups
language plpgsql
set search_path = pg_catalog, platform, pg_temp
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

create or replace function platform_api.resolve_host(p_host pg_catalog.text)
returns table (
  tenant_id pg_catalog.uuid, status pg_catalog.text, database_id pg_catalog.text,
  region pg_catalog.text, name pg_catalog.text, branding pg_catalog.jsonb
)
language sql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select t.id, t.status, t.database_id, t.region, t.name, t.branding
    from platform.tenant_domains d
    join platform.tenants t on t.id = d.tenant_id
   where d.hostname = p_host and d.status = 'active'
$fn$;

create or replace function platform_api.tenant_runtime(p_tenant_id pg_catalog.uuid)
returns table (
  status pg_catalog.text, database_id pg_catalog.text, plan_key pg_catalog.text,
  features pg_catalog.jsonb, limits pg_catalog.jsonb, past_due_since pg_catalog.timestamptz,
  grace_until pg_catalog.timestamptz, billing_user_id pg_catalog.uuid, locked pg_catalog.bool
)
language sql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select t.status, t.database_id, t.plan_key,
         (select coalesce(jsonb_agg(k.key order by k.key collate "C"), '[]'::pg_catalog.jsonb)
            from (select pf.feature_key as key
                    from platform.plan_features pf
                   where pf.plan_key = t.plan_key
                     and coalesce(o.features -> pf.feature_key, 'null'::pg_catalog.jsonb) <> 'false'::pg_catalog.jsonb
                  union
                  select e.key
                    from jsonb_each(coalesce(o.features, '{}'::pg_catalog.jsonb)) e
                   where e.value = 'true'::pg_catalog.jsonb) k),
         coalesce(p.limits, '{}'::pg_catalog.jsonb) || coalesce(o.limits, '{}'::pg_catalog.jsonb),
         b.past_due_since, o.grace_until, b.billing_user_id,
         coalesce(
           b.past_due_since is not null
           and now() > coalesce(o.grace_until,
                                b.past_due_since + coalesce(o.grace_days, 14) * '1 day'::pg_catalog.interval),
           false)
    from platform.tenants t
    left join platform.plans p on p.key = t.plan_key
    left join platform.tenant_overrides o on o.tenant_id = t.id
    left join platform.tenant_billing b on b.tenant_id = t.id
   where t.id = p_tenant_id
$fn$;

create or replace function platform_api.template_version(
  p_template_id pg_catalog.uuid, p_version pg_catalog.int4
)
returns table (
  template_id pg_catalog.uuid, key pg_catalog.text, version pg_catalog.int4,
  doc pg_catalog.jsonb, published_at pg_catalog.timestamptz
)
language sql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select v.template_id, t.key, v.version, v.doc, v.published_at
    from platform.template_versions v
    join platform.templates t on t.id = v.template_id
   where v.template_id = p_template_id and v.version = p_version and v.status = 'published'
$fn$;

create or replace function platform_api.latest_template(p_key pg_catalog.text)
returns table (
  template_id pg_catalog.uuid, key pg_catalog.text, version pg_catalog.int4,
  doc pg_catalog.jsonb, published_at pg_catalog.timestamptz
)
language sql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select v.template_id, t.key, v.version, v.doc, v.published_at
    from platform.templates t
    join platform.template_versions v on v.template_id = t.id and v.status = 'published'
   where t.key = p_key
   order by v.version desc
   limit 1
$fn$;

create or replace function platform_api.signup_create(
  p_id pg_catalog.uuid, p_email pg_catalog.text, p_user_id pg_catalog.uuid,
  p_company_name pg_catalog.text, p_subdomain pg_catalog.text, p_plan_key pg_catalog.text,
  p_seats pg_catalog.int4
) returns setof platform.signups
language sql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select * from platform.signup_insert(
    p_id, p_email, p_user_id, p_company_name, p_subdomain, p_plan_key, p_seats, 'started')
$fn$;

create or replace function platform_api.signup_create_staff(
  p_id pg_catalog.uuid, p_email pg_catalog.text, p_user_id pg_catalog.uuid,
  p_company_name pg_catalog.text, p_subdomain pg_catalog.text, p_plan_key pg_catalog.text,
  p_seats pg_catalog.int4
) returns setof platform.signups
language sql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select * from platform.signup_insert(
    p_id, p_email, p_user_id, p_company_name, p_subdomain, p_plan_key, p_seats, 'paid')
$fn$;

create or replace function platform_api.signup_get(p_id pg_catalog.uuid)
returns setof platform.signups
language sql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select * from platform.signups s where s.id = p_id
$fn$;

create or replace function platform_api.signup_mark_paid(p_id pg_catalog.uuid)
returns setof platform.signups
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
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

create or replace function platform_api.provision_tenant(
  p_signup_id pg_catalog.uuid, p_tenant_id pg_catalog.uuid, p_owner_user_id pg_catalog.uuid,
  p_hostname pg_catalog.text
) returns pg_catalog.uuid
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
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

create or replace function platform_api.billing_set_past_due(
  p_tenant_id pg_catalog.uuid, p_since pg_catalog.timestamptz
)
returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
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

create or replace function platform_api.handoff_create(
  p_user_id pg_catalog.uuid, p_tenant_id pg_catalog.uuid
)
returns table (id pg_catalog.uuid, token pg_catalog.text, expires_at pg_catalog.timestamptz)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
#variable_conflict use_variable
declare
  v_id pg_catalog.uuid := gen_random_uuid();
  -- 64 random hex characters; only their SHA-256 is stored.
  v_token pg_catalog.text := replace(gen_random_uuid()::pg_catalog.text || gen_random_uuid()::pg_catalog.text, '-', '');
  v_expires pg_catalog.timestamptz := now() + '60 seconds'::pg_catalog.interval;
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

create or replace function platform_api.handoff_redeem(p_token_hash pg_catalog.text)
returns table (
  id pg_catalog.uuid, kind pg_catalog.text, user_id pg_catalog.uuid, tenant_id pg_catalog.uuid,
  staff_id pg_catalog.uuid
)
language sql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  update platform.handoffs h set used_at = now()
   where h.token_hash = p_token_hash and h.used_at is null and h.expires_at > now()
  returning h.id, h.kind, h.user_id, h.tenant_id, h.staff_id
$fn$;

create or replace function platform_api.branding_set(
  p_tenant_id pg_catalog.uuid, p_branding pg_catalog.jsonb
)
returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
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

create or replace function platform_api.usage_add(p_batch pg_catalog.jsonb)
returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_item pg_catalog.jsonb;
  v_tenant pg_catalog.uuid;
  v_day pg_catalog.date;
  v_value pg_catalog.numeric;
  v_set pg_catalog.bool;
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
      v_tenant := (v_item ->> 'tenantId')::pg_catalog.uuid;
      if (v_item ->> 'day') !~ '^[[:digit:]]{4}-[[:digit:]]{2}-[[:digit:]]{2}$' then
        raise exception 'INVALID_BATCH';
      end if;
      v_day := (v_item ->> 'day')::pg_catalog.date;
      v_value := (v_item ->> 'value')::pg_catalog.numeric;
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
    v_set := coalesce((v_item ->> 'set')::pg_catalog.bool, false);
    if not exists (select 1 from platform.tenants t where t.id = v_tenant) then
      continue;
    end if;
    insert into platform.usage_daily as u (tenant_id, day, metric, value)
    values (v_tenant, v_day, v_item ->> 'metric', v_value::pg_catalog.int8)
    on conflict (tenant_id, day, metric) do update
      set value = case when v_set then excluded.value else u.value + excluded.value end;
  end loop;
end
$fn$;

create or replace function platform_api.funnel_track(
  p_signup_id pg_catalog.uuid, p_tenant_id pg_catalog.uuid, p_event pg_catalog.text
)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_signup pg_catalog.uuid := p_signup_id;
  v_rows pg_catalog.int8;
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

create or replace function platform_api.sweep_tenants(p_after pg_catalog.uuid, p_lim pg_catalog.int4)
returns setof pg_catalog.uuid
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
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

create or replace function platform_api.job_cursor_get(p_name pg_catalog.text)
returns pg_catalog.text
language sql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select j.cursor from platform.job_cursors j where j.name = p_name
$fn$;

create or replace function platform_api.job_cursor_set(p_name pg_catalog.text, p_cursor pg_catalog.text)
returns pg_catalog.void
language sql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  insert into platform.job_cursors as j (name, cursor, updated_at)
  values (p_name, p_cursor, now())
  on conflict (name) do update set cursor = excluded.cursor, updated_at = now()
$fn$;

-- From 0005: inserts the event id; false when it was there already.
create or replace function platform_api.billing_event_once(p_event_id pg_catalog.text)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  insert into platform.billing_events as b (event_id, received_at)
  values (p_event_id, now())
  on conflict (event_id) do nothing;
  return found;
end
$fn$;

-- From 0007: a custom domain asked for by a tenant, pending until it is verified.
create or replace function platform_api.domain_request(
  p_tenant_id pg_catalog.uuid, p_hostname pg_catalog.text
)
returns table (
  hostname pg_catalog.text, kind pg_catalog.text, status pg_catalog.text,
  verified_at pg_catalog.timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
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
$fn$;

-- From 0007: activates or removes one custom domain and lists them all.
create or replace function platform_api.domain_activate(
  p_tenant_id pg_catalog.uuid, p_hostname pg_catalog.text, p_remove pg_catalog.bool default false
)
returns table (
  hostname pg_catalog.text, kind pg_catalog.text, status pg_catalog.text,
  verified_at pg_catalog.timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if p_hostname is not null then
    if coalesce(p_remove, false) then
      delete from platform.tenant_domains d
       where d.hostname = p_hostname and d.tenant_id = p_tenant_id and d.kind = 'custom';
    else
      update platform.tenant_domains d
         set status = 'active', verified_at = now()
       where d.hostname = p_hostname and d.tenant_id = p_tenant_id
         and d.kind = 'custom' and d.status = 'pending';
    end if;
  end if;
  return query
    select d.hostname, d.kind, d.status, d.verified_at
      from platform.tenant_domains d
     where d.tenant_id = p_tenant_id and d.kind = 'custom'
     order by d.hostname;
end
$fn$;

-- The grants of the creating files, by name. erp_admin holds EXECUTE on every function of
-- platform_api through the default privileges of 0001; erp_client is granted by name, and not on
-- signup_create_staff. platform.signup_insert and platform.template_versions_guard had none.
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
grant execute on function platform_api.billing_event_once(text) to erp_client, erp_admin;
grant execute on function platform_api.domain_request(uuid, text) to erp_client, erp_admin;
grant execute on function platform_api.domain_activate(uuid, text, boolean) to erp_client, erp_admin;
