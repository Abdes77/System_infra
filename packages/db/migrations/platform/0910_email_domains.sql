-- Email from the tenant's domain (step T09CS01, design part 9, 2.26, 2.30, 2.31 and 3.3): the
-- platform rows tenant mail needs across tenants, and the nine functions the client role reaches
-- them through. Same rules as 0003 and 0007: SECURITY DEFINER, fixed search_path,
-- `raise exception '<CODE>'`, granted by name to erp_client and erp_admin. erp_client holds no
-- privilege on the tables; erp_admin gets the table verbs through the default privileges of 0001
-- (the staff procedures read the tables and resume a tenant directly). The functions trust the
-- caller with the tenant id (docs/contracts/tenancy.md §3), and each one that writes touches only
-- the rows of the tenant it is given.

-- A sending domain, held by one tenant at a time (the primary key makes it globally unique).
create table platform.email_domains (
  domain text primary key,
  tenant_id uuid not null references platform.tenants (id),
  status text not null default 'pending',
  provider text not null,
  provider_id text,
  records jsonb not null default '[]',
  dmarc text,
  created_at timestamptz not null default now(),
  verified_at timestamptz,
  checked_at timestamptz,
  next_check_at timestamptz not null default now(),
  failed_since timestamptz,
  constraint email_domains_domain_check check (
    domain ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$'
    and length(domain) <= 253
  ),
  constraint email_domains_status_check check (status in ('pending', 'verified', 'failed')),
  constraint email_domains_dmarc_check check (
    dmarc in ('missing', 'none', 'quarantine', 'reject', 'invalid')
  )
);
create index email_domains_tenant_idx on platform.email_domains (tenant_id);

-- The provider's message id of each tenant message sent, so the delivery events route finds the
-- tenant and the message. Rows older than 30 days are pruned by `email_send_note`.
create table platform.email_sends (
  provider_id text primary key,
  tenant_id uuid not null references platform.tenants (id),
  message_id uuid not null,
  sent_at timestamptz not null default now()
);
create index email_sends_age_idx on platform.email_sends (sent_at);

-- A tenant whose external mail is paused (bounce or complaint rate, or staff); staff resume it.
create table platform.email_tenant_state (
  tenant_id uuid primary key references platform.tenants (id),
  paused_at timestamptz,
  paused_reason text,
  resumed_at timestamptz,
  resumed_by uuid,
  updated_at timestamptz not null default now(),
  constraint email_tenant_state_reason_check check (
    paused_reason in ('bounce_rate', 'complaint_rate', 'staff')
  )
);

-- Adds a pending sending domain to an active tenant and returns its row. `INVALID_DOMAIN` (the
-- pattern of the table), `DOMAIN_TAKEN` (a tenant holds it already, this one included),
-- `TOO_MANY_DOMAINS` (5 per tenant), `TENANT_NOT_FOUND`. The platform's own domains are refused
-- by the app before the call.
create function platform_api.email_domain_add(p_tenant_id uuid, p_domain text, p_provider text)
returns setof platform.email_domains
language plpgsql
security definer
set search_path = pg_catalog, platform
as $fn$
begin
  if not exists (
    select 1 from platform.tenants t where t.id = p_tenant_id and t.status = 'active'
  ) then
    raise exception 'TENANT_NOT_FOUND';
  end if;
  if p_domain is null
     or length(p_domain) > 253
     or p_domain !~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$' then
    raise exception 'INVALID_DOMAIN';
  end if;
  if exists (select 1 from platform.email_domains d where d.domain = p_domain) then
    raise exception 'DOMAIN_TAKEN';
  end if;
  if (select count(*) from platform.email_domains d where d.tenant_id = p_tenant_id) >= 5 then
    raise exception 'TOO_MANY_DOMAINS';
  end if;
  return query
    insert into platform.email_domains as d (domain, tenant_id, provider)
    values (p_domain, p_tenant_id, p_provider)
    returning d.*;
end
$fn$;

-- Sets the members of `p_patch` among status, provider_id, records, dmarc, verified_at,
-- checked_at, next_check_at and failed_since on the tenant's own row and returns it; other
-- members are ignored. Another tenant's domain or an unknown one: no row, nothing changes.
create function platform_api.email_domain_set(p_tenant_id uuid, p_domain text, p_patch jsonb)
returns setof platform.email_domains
language plpgsql
security definer
set search_path = pg_catalog, platform
as $fn$
declare
  v jsonb := case when jsonb_typeof(p_patch) = 'object' then p_patch else '{}'::jsonb end;
begin
  return query
    update platform.email_domains d
       set status = case when v ? 'status' then v ->> 'status' else d.status end,
           provider_id = case when v ? 'provider_id' then v ->> 'provider_id' else d.provider_id end,
           records = case when v ? 'records'
                          then coalesce(nullif(v -> 'records', 'null'::jsonb), '[]'::jsonb)
                          else d.records end,
           dmarc = case when v ? 'dmarc' then v ->> 'dmarc' else d.dmarc end,
           verified_at = case when v ? 'verified_at'
                              then (v ->> 'verified_at')::timestamptz else d.verified_at end,
           checked_at = case when v ? 'checked_at'
                             then (v ->> 'checked_at')::timestamptz else d.checked_at end,
           next_check_at = case when v ? 'next_check_at'
                                then (v ->> 'next_check_at')::timestamptz else d.next_check_at end,
           failed_since = case when v ? 'failed_since'
                               then (v ->> 'failed_since')::timestamptz else d.failed_since end
     where d.domain = p_domain and d.tenant_id = p_tenant_id
    returning d.*;
end
$fn$;

-- Deletes the tenant's own domain: true when a row went, false otherwise.
create function platform_api.email_domain_remove(p_tenant_id uuid, p_domain text)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, platform
as $fn$
begin
  delete from platform.email_domains d where d.domain = p_domain and d.tenant_id = p_tenant_id;
  return found;
end
$fn$;

-- The tenant's domains, by name.
create function platform_api.email_domains_of(p_tenant_id uuid)
returns setof platform.email_domains
language sql
stable
security definer
set search_path = pg_catalog, platform
as $fn$
  select d.* from platform.email_domains d where d.tenant_id = p_tenant_id order by d.domain
$fn$;

-- The tenant's domains whose next check is due, the longest waiting first.
create function platform_api.email_domains_due(p_tenant_id uuid)
returns setof platform.email_domains
language sql
stable
security definer
set search_path = pg_catalog, platform
as $fn$
  select d.* from platform.email_domains d
   where d.tenant_id = p_tenant_id and d.next_check_at <= now()
   order by d.next_check_at, d.domain
$fn$;

-- Notes the provider's id of a message the tenant sent (a repeated provider id is ignored), then
-- deletes at most 100 rows of any tenant sent more than 30 days ago.
create function platform_api.email_send_note(
  p_tenant_id uuid, p_message_id uuid, p_provider_id text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, platform
as $fn$
begin
  insert into platform.email_sends (provider_id, tenant_id, message_id)
  values (p_provider_id, p_tenant_id, p_message_id)
  on conflict (provider_id) do nothing;
  delete from platform.email_sends s
   where s.provider_id in (
     select o.provider_id from platform.email_sends o
      where o.sent_at < now() - interval '30 days'
      order by o.sent_at
      limit 100
   );
end
$fn$;

-- The tenant and message of a provider's message id; no row for an unknown id.
create function platform_api.email_send_find(p_provider_id text)
returns table (tenant_id uuid, message_id uuid)
language sql
stable
security definer
set search_path = pg_catalog, platform
as $fn$
  select s.tenant_id, s.message_id from platform.email_sends s where s.provider_id = p_provider_id
$fn$;

-- What tenant mail needs of the tenant: its name and subdomain (the fallback sender) and whether
-- its external mail is paused. `TENANT_NOT_FOUND`.
create function platform_api.email_tenant_info(p_tenant_id uuid)
returns table (name text, subdomain text, paused_at timestamptz, paused_reason text)
language plpgsql
stable
security definer
set search_path = pg_catalog, platform
as $fn$
begin
  return query
    select t.name, t.subdomain, s.paused_at, s.paused_reason
      from platform.tenants t
      left join platform.email_tenant_state s on s.tenant_id = t.id
     where t.id = p_tenant_id;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
end
$fn$;

-- Pauses the tenant's external mail with a reason, unless it is paused already (the first pause
-- and its reason stay). True only when this call paused the tenant, so the caller alerts once.
-- A reason outside the table's check, or none, is refused (SQLSTATE 23514).
create function platform_api.email_tenant_pause(p_tenant_id uuid, p_reason text)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, platform
as $fn$
declare
  v_paused boolean;
begin
  if p_reason is null then
    raise exception using errcode = 'check_violation',
      message = 'email_tenant_pause: a reason is required';
  end if;
  insert into platform.email_tenant_state as s (tenant_id, paused_at, paused_reason, updated_at)
  values (p_tenant_id, now(), p_reason, now())
  on conflict (tenant_id) do update
     set paused_at = excluded.paused_at,
         paused_reason = excluded.paused_reason,
         updated_at = excluded.updated_at
   where s.paused_at is null
  returning true into v_paused;
  return coalesce(v_paused, false);
end
$fn$;

grant execute on function platform_api.email_domain_add(uuid, text, text) to erp_client, erp_admin;
grant execute on function platform_api.email_domain_set(uuid, text, jsonb) to erp_client, erp_admin;
grant execute on function platform_api.email_domain_remove(uuid, text) to erp_client, erp_admin;
grant execute on function platform_api.email_domains_of(uuid) to erp_client, erp_admin;
grant execute on function platform_api.email_domains_due(uuid) to erp_client, erp_admin;
grant execute on function platform_api.email_send_note(uuid, uuid, text) to erp_client, erp_admin;
grant execute on function platform_api.email_send_find(text) to erp_client, erp_admin;
grant execute on function platform_api.email_tenant_info(uuid) to erp_client, erp_admin;
grant execute on function platform_api.email_tenant_pause(uuid, text) to erp_client, erp_admin;
