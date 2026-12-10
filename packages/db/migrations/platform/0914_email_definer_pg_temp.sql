-- Repair of 0910, 0912 and 0913 (step T09CS17, the security rule of the chain session until track
-- TSEC1 is merged): without `pg_temp` in its search path, PostgreSQL looks up type names in the
-- caller's temporary schema first, so erp_client could create a temporary type named like a
-- built-in one (`jsonb`, `timestamptz`, ...) whose check or cast then ran its code inside
-- `platform_api.email_domain_set` as the owner, erp_migrator. Every definer function of track
-- T09C is re-created here with `pg_temp` last in its search path and every type name in its
-- arguments, results, declarations and casts qualified with its schema. Signatures, bodies,
-- rules and owner are as in 0910 (`email_domain_add` as in 0912, `email_tenant_info` as in 0913);
-- the grants are repeated by name. `create or replace` keeps each function's identity.

create or replace function platform_api.email_domain_add(
  p_tenant_id pg_catalog.uuid, p_domain pg_catalog.text, p_provider pg_catalog.text
)
returns setof platform.email_domains
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  perform 1 from platform.tenants t
    where t.id = p_tenant_id and t.status = 'active'
      for no key update;
  if not found then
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

create or replace function platform_api.email_domain_set(
  p_tenant_id pg_catalog.uuid, p_domain pg_catalog.text, p_patch pg_catalog.jsonb
)
returns setof platform.email_domains
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v pg_catalog.jsonb := case when jsonb_typeof(p_patch) = 'object'
                             then p_patch else '{}'::pg_catalog.jsonb end;
begin
  return query
    update platform.email_domains d
       set status = case when v ? 'status' then v ->> 'status' else d.status end,
           provider_id = case when v ? 'provider_id' then v ->> 'provider_id' else d.provider_id end,
           records = case when v ? 'records'
                          then coalesce(nullif(v -> 'records', 'null'::pg_catalog.jsonb),
                                        '[]'::pg_catalog.jsonb)
                          else d.records end,
           dmarc = case when v ? 'dmarc' then v ->> 'dmarc' else d.dmarc end,
           verified_at = case when v ? 'verified_at'
                              then (v ->> 'verified_at')::pg_catalog.timestamptz
                              else d.verified_at end,
           checked_at = case when v ? 'checked_at'
                             then (v ->> 'checked_at')::pg_catalog.timestamptz
                             else d.checked_at end,
           next_check_at = case when v ? 'next_check_at'
                                then (v ->> 'next_check_at')::pg_catalog.timestamptz
                                else d.next_check_at end,
           failed_since = case when v ? 'failed_since'
                               then (v ->> 'failed_since')::pg_catalog.timestamptz
                               else d.failed_since end
     where d.domain = p_domain and d.tenant_id = p_tenant_id
    returning d.*;
end
$fn$;

create or replace function platform_api.email_domain_remove(
  p_tenant_id pg_catalog.uuid, p_domain pg_catalog.text
)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  delete from platform.email_domains d where d.domain = p_domain and d.tenant_id = p_tenant_id;
  return found;
end
$fn$;

create or replace function platform_api.email_domains_of(p_tenant_id pg_catalog.uuid)
returns setof platform.email_domains
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select d.* from platform.email_domains d where d.tenant_id = p_tenant_id order by d.domain
$fn$;

create or replace function platform_api.email_domains_due(p_tenant_id pg_catalog.uuid)
returns setof platform.email_domains
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select d.* from platform.email_domains d
   where d.tenant_id = p_tenant_id and d.next_check_at <= now()
   order by d.next_check_at, d.domain
$fn$;

create or replace function platform_api.email_send_note(
  p_tenant_id pg_catalog.uuid, p_message_id pg_catalog.uuid, p_provider_id pg_catalog.text
)
returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  insert into platform.email_sends (provider_id, tenant_id, message_id)
  values (p_provider_id, p_tenant_id, p_message_id)
  on conflict (provider_id) do nothing;
  delete from platform.email_sends s
   where s.provider_id in (
     select o.provider_id from platform.email_sends o
      where o.sent_at < now() - '30 days'::pg_catalog.interval
      order by o.sent_at
      limit 100
   );
end
$fn$;

create or replace function platform_api.email_send_find(p_provider_id pg_catalog.text)
returns table (tenant_id pg_catalog.uuid, message_id pg_catalog.uuid)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select s.tenant_id, s.message_id from platform.email_sends s where s.provider_id = p_provider_id
$fn$;

create or replace function platform_api.email_tenant_info(p_tenant_id pg_catalog.uuid)
returns table (
  name pg_catalog.text, subdomain pg_catalog.text, paused_at pg_catalog.timestamptz,
  paused_reason pg_catalog.text, resumed_at pg_catalog.timestamptz
)
language plpgsql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  return query
    select t.name, t.subdomain, s.paused_at, s.paused_reason, s.resumed_at
      from platform.tenants t
      left join platform.email_tenant_state s on s.tenant_id = t.id
     where t.id = p_tenant_id;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
end
$fn$;

create or replace function platform_api.email_tenant_pause(
  p_tenant_id pg_catalog.uuid, p_reason pg_catalog.text
)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_paused pg_catalog.bool;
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

grant execute on function platform_api.email_domain_add(pg_catalog.uuid, pg_catalog.text, pg_catalog.text)
  to erp_client, erp_admin;
grant execute on function platform_api.email_domain_set(pg_catalog.uuid, pg_catalog.text, pg_catalog.jsonb)
  to erp_client, erp_admin;
grant execute on function platform_api.email_domain_remove(pg_catalog.uuid, pg_catalog.text)
  to erp_client, erp_admin;
grant execute on function platform_api.email_domains_of(pg_catalog.uuid) to erp_client, erp_admin;
grant execute on function platform_api.email_domains_due(pg_catalog.uuid) to erp_client, erp_admin;
grant execute on function platform_api.email_send_note(pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text)
  to erp_client, erp_admin;
grant execute on function platform_api.email_send_find(pg_catalog.text) to erp_client, erp_admin;
grant execute on function platform_api.email_tenant_info(pg_catalog.uuid) to erp_client, erp_admin;
grant execute on function platform_api.email_tenant_pause(pg_catalog.uuid, pg_catalog.text)
  to erp_client, erp_admin;
