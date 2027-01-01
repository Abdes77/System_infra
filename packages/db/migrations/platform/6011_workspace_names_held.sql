-- The name of a deleted workspace is given to nobody else (docs/THREAT_MODEL.md, row PD-10): links,
-- bookmarks and messages with its address go on existing. What knows the names is the certificate of
-- the deletion, written in the transaction that removes the workspace and kept: so names of workspaces
-- deleted before this migration are held too, and there is no moment in between. The note of names in
-- `platform.hostname_holds` (2090) is for names whose server has the key of its hashes; the staff
-- server, which makes workspaces too, has none.
--
-- Staff give a name free by `name_freed_at` (docs/RUNBOOK.md, "Delete a tenant (track T11F)"). A later
-- workspace of that name has its own certificate once it is deleted, and the name is held again.
--
-- Additive: a column (its index: 6011_workspace_names_held_idx.sql), a function, and two functions with their newest bodies
-- (`platform.signup_insert` of 0126, `platform_api.provision_tenant` of 4502) and one check more.
-- A later migration that replaces `provision_tenant` starts from this body and keeps what 4502 says.

alter table platform.deletion_certificates add column name_freed_at timestamptz;

-- Whether a deleted workspace had the name and staff have not given it free since. Only the two
-- functions below ask it, as their owner.
create function platform.subdomain_held(p_subdomain pg_catalog.text)
returns pg_catalog.bool
language sql
stable
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select exists (
    select 1 from platform.deletion_certificates c
     where c.subdomain = p_subdomain and c.name_freed_at is null
  )
$fn$;
revoke all on function platform.subdomain_held(pg_catalog.text) from public, erp_admin, erp_client;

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
  if platform.subdomain_held(p_subdomain) then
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

create or replace function platform_api.provision_tenant(
  p_signup_id pg_catalog.uuid,
  p_tenant_id pg_catalog.uuid,
  p_owner_user_id pg_catalog.uuid,
  p_hostname pg_catalog.text
) returns pg_catalog.uuid
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $$
declare
  v_signup platform.signups;
  v_region pg_catalog.text;
  v_constraint pg_catalog.text;
  v_card_offer pg_catalog.uuid;
  v_trial_offer pg_catalog.uuid;
  v_trial_days pg_catalog.int4;
  v_email_hash pg_catalog.text;
begin
  select * into v_signup from platform.signups s where s.id = p_signup_id for update;
  if not found then
    raise exception 'SIGNUP_NOT_FOUND';
  end if;
  if v_signup.status = 'provisioned' then
    return v_signup.tenant_id;
  end if;
  if v_signup.status not in ('paid', 'trial') then
    raise exception 'SIGNUP_NOT_PAID';
  end if;
  if v_signup.status = 'trial' then
    -- A trial without card: its offer is the card-less one `signup_mark_trial` counted.
    select o.id, o.days into v_trial_offer, v_trial_days
      from platform.trial_offers o
     where o.id = v_signup.trial_offer_id and not o.card_required;
    if v_trial_offer is null then
      raise exception 'SIGNUP_NOT_PAID';
    end if;
  end if;
  if platform.subdomain_reserved(v_signup.subdomain) then
    raise exception 'RESERVED_SUBDOMAIN';
  end if;
  if exists (select 1 from platform.tenants t where t.subdomain = v_signup.subdomain) then
    raise exception 'SUBDOMAIN_TAKEN';
  end if;
  -- After the look at `tenants`: a deletion that ends in between has its certificate by now.
  if platform.subdomain_held(v_signup.subdomain) then
    raise exception 'SUBDOMAIN_TAKEN';
  end if;
  if p_hostname is null or p_hostname <> lower(p_hostname)
     or left(p_hostname, length(v_signup.subdomain) + 1) <> v_signup.subdomain || '.' then
    raise exception 'INVALID_HOSTNAME';
  end if;
  -- The lock of `domain_request`, `portal_domain_request` and `site_domain_request` on the
  -- hostname, then the portal and the website names: a hostname is a workspace, a portal or a
  -- website, never two of them (2003, 4500).
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('platform.hostname:' || p_hostname, 0)
  );
  if exists (select 1 from platform.portal_domains d where d.hostname = p_hostname)
     or exists (select 1 from platform.site_domains d where d.hostname = p_hostname) then
    raise exception 'SUBDOMAIN_TAKEN';
  end if;

  -- Only an offer that needs a card is a trial of a paid signup (Stripe's trial period); a
  -- card-less offer on a paid signup is a refused trial that went on as a paid one.
  if v_signup.status = 'paid' then
    select o.id into v_card_offer
      from platform.trial_offers o
     where o.id = v_signup.trial_offer_id and o.card_required
       for update;
  end if;

  v_region := v_signup.region;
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
  v_email_hash := encode(sha256(convert_to(lower(v_signup.email), 'UTF8')), 'hex');
  if v_trial_offer is not null then
    insert into platform.tenant_billing
      (tenant_id, billing_user_id, trial_offer_id, trial_ends_at, updated_at)
    values (p_tenant_id, p_owner_user_id, v_trial_offer,
            now() + pg_catalog.make_interval(days => v_trial_days), now());
    -- The signup's card-less use: the newest of its offer and address without a tenant.
    update platform.trial_uses u set tenant_id = p_tenant_id
     where u.id = (select n.id from platform.trial_uses n
                    where n.offer_id = v_trial_offer
                      and n.email_hash = v_email_hash
                      and not n.card_required
                      and n.tenant_id is null
                    order by n.created_at desc, n.id desc
                    limit 1);
  else
    insert into platform.tenant_billing (tenant_id, billing_user_id, trial_offer_id, updated_at)
    values (p_tenant_id, p_owner_user_id, v_card_offer, now());
  end if;
  if v_card_offer is not null then
    insert into platform.trial_uses (id, offer_id, email_hash, ip_hash, card_required, tenant_id)
    values (gen_random_uuid(), v_card_offer, v_email_hash, null, true, p_tenant_id);
    update platform.trial_offers o set uses = o.uses + 1 where o.id = v_card_offer;
  end if;
  update platform.signups s set status = 'provisioned', tenant_id = p_tenant_id
   where s.id = p_signup_id;
  update platform.funnel_events f set tenant_id = p_tenant_id
   where f.signup_id = p_signup_id and f.tenant_id is null;
  return p_tenant_id;
end;
$$;

revoke all on function platform_api.provision_tenant(pg_catalog.uuid, pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text)
  from public;
grant execute on function platform_api.provision_tenant(pg_catalog.uuid, pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text)
  to erp_client, erp_admin;
