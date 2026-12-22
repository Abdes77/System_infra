-- `provision_tenant` with both of its newer rules, whatever order the migrator applied the files
-- in (merge of main into track T20E; docs/DECISIONS.md, "T20E merge of main").
--
-- Before. Two migrations replace `provision_tenant` from different bodies: 0643 (track T06B, the
-- trial without card: a `paid` or `trial` signup, the trial offer, `trial_uses`) and 2003 (track
-- T20E: the transaction lock on the hostname that `domain_request` and `portal_domain_request`
-- take, then `SUBDOMAIN_TAKEN` for a hostname that `platform.portal_domains` holds). The migrator
-- applies every file not yet applied, in file order: on a new database 2003 ran last and dropped
-- the trial rules; on a database that had 2003 already, 0643 ran later and dropped the lock.
--
-- Now. The body of 0643 unchanged, plus the lines of 2003 at the same place (after the hostname
-- checks, before the card offer is locked and before any domain table is read). Lock order as in
-- 2003: the signup row, then the hostname, then the card offer row. Being the newest file, it is
-- the body on every database. Definer rules as 0643 and 2003: `pg_temp` last, the grants repeated
-- by name; `create or replace` keeps the owner.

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
  if p_hostname is null or p_hostname <> lower(p_hostname)
     or left(p_hostname, length(v_signup.subdomain) + 1) <> v_signup.subdomain || '.' then
    raise exception 'INVALID_HOSTNAME';
  end if;
  -- The lock of `domain_request` and `portal_domain_request` (2002) on the hostname, then the
  -- portal names: a hostname is a workspace or a portal, never both (2003).
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('platform.hostname:' || p_hostname, 0)
  );
  if exists (select 1 from platform.portal_domains d where d.hostname = p_hostname) then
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
