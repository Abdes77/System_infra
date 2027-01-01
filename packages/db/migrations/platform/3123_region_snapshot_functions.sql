-- What a region must hold of one tenant, as it is now (docs/design/part-31.md 2.24 and 3.4, track
-- TS7E, step TS7ES02b, requirement Q31.61; the corrections C1 to C6, C10, C22 and C23 of the plan),
-- and the setup of a new workspace, which its region finishes.
--   * `region_snapshot` answers the body of one kind for one region. Nothing of a tenant the region
--     does not serve is ever in it: it answers that the tenant is gone from there.
--   * The version of a body is the clock before its rows are read, so a body holds every change that
--     was committed before its version. For that the function is volatile, where its neighbours are
--     stable: a stable one reads with the snapshot of its caller, which is older than the version,
--     and of two readers the one with the older rows could have the higher version. Call it as a
--     statement of its own, never inside a `repeatable read` transaction.
--   * What it reads leaves a mark when it changes (3120), or has its reason in
--     packages/db/test/regions/triggers.test.ts. Read every table under an alias of its own there.
--   * No token, password or key is in a body: a session has the SHA-256 of its token. The one sealed
--     value, the client's address of a database, goes to a login that may read it anyway (3000).

-- The bodies, all with camelCase names and times as text, to the microsecond:
--   removed      {removed: true, version}; null when the region serves the tenant (again)
--   tenant       the workspace, what it may do, its addresses, its use of the last 35 days and,
--                until its region made it, its setup
--   members, sessions   1,000 rows after `p_after` by id; `last`, and `next` for the next call, which
--                gives the version of the first one back. With `p_only` that one row, or its id
--                as gone
--   revocations  the 2,000 that ended first
--   databases    those of the region itself; no tenant
-- INVALID_KIND; NOT_ALLOWED for `databases` of any login but erp_client.
create function platform_api.region_snapshot(
  p_region pg_catalog.text,
  p_tenant_id pg_catalog.uuid,
  p_kind pg_catalog.text,
  p_after pg_catalog.uuid,
  p_version pg_catalog.int8,
  p_only pg_catalog.uuid
) returns pg_catalog.jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_version pg_catalog.int8;
  v_serving pg_catalog.text;
  v_today pg_catalog.date := (now() at time zone 'utc')::pg_catalog.date;
  v_body pg_catalog.jsonb;
  v_rows pg_catalog.jsonb;
  v_more pg_catalog.bool;
begin
  if p_kind is null or p_kind <> all (
    '{removed,revocations,databases,tenant,members,sessions}'::pg_catalog.text[]) then
    raise exception 'INVALID_KIND';
  end if;
  -- The login, not `current_user`, which is the owner in here.
  if p_kind = 'databases' and session_user <> 'erp_client' then
    raise exception 'NOT_ALLOWED';
  end if;
  v_version := (extract(epoch from clock_timestamp()) * 1000000)::pg_catalog.int8;

  if p_kind = 'databases' then
    if p_region is null or p_region = 'eu' then
      return null;
    end if;
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', d.id, 'kind', d.kind, 'host', d.host, 'region', d.region, 'state', d.state,
             'sealed', c.sealed) order by d.id), '[]'::pg_catalog.jsonb)
      into v_rows
      from platform.databases d
      left join platform.database_credentials c on c.database_id = d.id and c.role = 'client'
     where platform.serving_region(d.region) = p_region;
    return jsonb_build_object('version', v_version, 'rows', v_rows);
  end if;

  select platform.serving_region(t.region) into v_serving
    from platform.tenants t
   where t.id = p_tenant_id;
  if p_region is null or p_region = 'eu' or v_serving is distinct from p_region then
    return jsonb_build_object('removed', true, 'version', v_version);
  end if;
  if p_kind = 'removed' then
    return null;
  end if;

  if p_kind = 'revocations' then
    select coalesce(jsonb_agg(x.id order by x.ended, x.id), '[]'::pg_catalog.jsonb)
      into v_rows
      from (select v.session_id as id, v.revoked_at as ended
              from platform.region_revocations v
             where v.tenant_id = p_tenant_id and v.region = p_region
             order by v.revoked_at, v.session_id
             limit 2000) x;
    return jsonb_build_object('version', v_version, 'ids', v_rows);
  end if;

  if p_kind = 'tenant' then
    -- `runtime` names its columns one by one: one added to `tenant_runtime` later travels when
    -- somebody adds it here. `lockedAt` is when its `locked` turns true, by the same rule.
    select jsonb_build_object(
             'version', v_version,
             'databaseId', t.database_id,
             'region', t.region,
             'status', t.status,
             'name', t.name,
             'branding', t.branding,
             'hosts', (select coalesce(jsonb_agg(h.hostname order by h.hostname),
                                       '[]'::pg_catalog.jsonb)
                         from platform.tenant_domains h
                        where h.tenant_id = t.id and h.status = 'active'),
             'runtime', jsonb_build_object(
               'status', r.status, 'databaseId', r.database_id, 'planKey', r.plan_key,
               'features', r.features, 'limits', r.limits, 'pastDueSince', r.past_due_since,
               'graceUntil', r.grace_until, 'billingUserId', r.billing_user_id,
               'locked', r.locked),
             'lockedAt', case when b.past_due_since is not null then
                           coalesce(o.grace_until,
                                    b.past_due_since + coalesce(o.grace_days, 14)
                                                       * '1 day'::pg_catalog.interval) end,
             'billing', jsonb_build_object(
               'state', g.state, 'stage', g.stage, 'trialEndsAt', g.trial_ends_at,
               'restrictedAt', g.restricted_at, 'shutAt', g.shut_at, 'closeAt', g.close_at,
               'policyKey', g.policy_key, 'reminderDays', g.reminder_days,
               'readonlyFeatures', g.readonly_features,
               'trialFeaturesOff', g.trial_features_off, 'trialLimits', g.trial_limits),
             'seats', platform_api.auth_subscription_seats(t.id),
             'presetName', platform_api.module_setting_preset_name(t.id),
             -- The window of `usage_now`.
             'usage', (select coalesce(jsonb_agg(jsonb_build_object(
                                'metric', u.metric, 'day', u.day, 'value', u.value,
                                'seen', n.value) order by u.metric, u.day),
                                '[]'::pg_catalog.jsonb)
                         from platform.usage_daily u
                         left join platform.region_usage_seen n
                           on n.tenant_id = u.tenant_id and n.region = p_region
                          and n.day = u.day and n.metric = u.metric
                        where u.tenant_id = t.id and u.day >= v_today - 35))
           || coalesce((select jsonb_build_object('setup', p.setup)
                          from platform.region_setups p
                         where p.tenant_id = t.id and p.done_at is null),
                       '{}'::pg_catalog.jsonb)
      into v_body
      from platform.tenants t
      left join platform.tenant_overrides o on o.tenant_id = t.id
      left join platform.tenant_billing b on b.tenant_id = t.id
     cross join lateral platform_api.tenant_runtime(t.id) r
     cross join lateral platform_api.billing_state(t.id) g
     where t.id = p_tenant_id;
    -- No row: the tenant was deleted since the look above.
    return coalesce(v_body, jsonb_build_object('removed', true, 'version', v_version));
  end if;

  -- `members` and `sessions`. One row more than a part holds says whether another part follows.
  if p_kind = 'members' then
    select coalesce(jsonb_agg(x.body order by x.id) filter (where x.place <= 1000),
                    '[]'::pg_catalog.jsonb),
           count(*) > 1000
      into v_rows, v_more
      from (select a.id, row_number() over (order by a.id) as place,
                   jsonb_build_object('userId', a.id, 'email', a.email, 'name', a.name) as body
              from auth.member m
              join auth."user" a on a.id = m.user_id
             where m.organization_id = p_tenant_id
               and (p_only is null or m.user_id = p_only)
               and (p_only is not null or p_after is null or m.user_id > p_after)
             order by a.id
             limit 1001) x;
  else
    -- Every field the request path reads of a session (`getSession` of @erp/server). One that ended
    -- by its time stays two hours: the region may have extended it and not reported that yet.
    select coalesce(jsonb_agg(x.body order by x.id) filter (where x.place <= 1000),
                    '[]'::pg_catalog.jsonb),
           count(*) > 1000
      into v_rows, v_more
      from (select s.id, row_number() over (order by s.id) as place,
                   jsonb_build_object(
                     'id', s.id,
                     'tokenHash', encode(sha256(convert_to(s.token, 'UTF8')), 'hex'),
                     'userId', s.user_id,
                     'twoFactorEnabled', coalesce(a.two_factor_enabled, false),
                     'host', s.host,
                     'methods', s.methods,
                     'authenticatedAt', s.authenticated_at,
                     'remember', s.remember,
                     'idleSeconds', s.idle_seconds,
                     'absoluteExpiresAt', s.absolute_expires_at,
                     'pending', s.pending,
                     'supportStaffId', s.support_staff_id,
                     'createdAt', s.created_at,
                     'expiresAt', s.expires_at) as body
              from auth.session s
              join auth."user" a on a.id = s.user_id
             where s.tenant_id = p_tenant_id
               and s.expires_at > now() - '2 hours'::pg_catalog.interval
               and (p_only is null or s.id = p_only)
               and (p_only is not null or p_after is null or s.id > p_after)
             order by s.id
             limit 1001) x;
  end if;
  if p_only is not null then
    return jsonb_build_object('version', v_version, 'only', true, 'rows', v_rows)
      || case when v_rows = '[]'::pg_catalog.jsonb
              then jsonb_build_object('gone', jsonb_build_array(p_only))
              else '{}'::pg_catalog.jsonb end;
  end if;
  return jsonb_build_object(
    'version', coalesce(p_version, v_version),
    'rows', v_rows,
    'last', not v_more,
    'next', case when v_more then v_rows -> -1 -> case p_kind when 'members' then 'userId'
                                                              else 'id' end end);
end
$fn$;

-- The setup of a workspace ------------------------------------------------------------------------

-- As in 3111, letter for letter but for one statement after the insert of the tenant: a workspace a
-- region serves is announced in `platform.region_setups` in the same transaction, with the id of its
-- signup. So no body of it ever travels without a setup, and the region gives its address to nobody
-- until it made its part, also when the run ends before `region_setup_put`. The control plane's own
-- workspaces write nothing. A later migration that replaces this function starts from this body and
-- keeps `v_region := v_signup.region` (3111) and that statement.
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
  if platform.serving_region(v_region) <> 'eu' then
    insert into platform.region_setups (tenant_id, region, setup)
    values (p_tenant_id, platform.serving_region(v_region),
            jsonb_build_object('signupId', p_signup_id));
  end if;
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

-- The whole setup, once it is known: it takes the place of the announcement (or stands alone for a
-- tenant that has none) and the region is told. The first one wins: after it, or once the region has
-- answered, a call changes nothing. A setup names its owner (`ownerUserId`), else INVALID_SETUP: by
-- that the region and `waiting` tell it from an announcement. The lock on the tenant makes a move or
-- a deletion wait, so the row never names another region than the tenant.
create function platform_api.region_setup_put(
  p_tenant_id pg_catalog.uuid,
  p_setup pg_catalog.jsonb
) returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_region pg_catalog.text;
begin
  if jsonb_typeof(p_setup) is distinct from 'object'
     or jsonb_typeof(p_setup -> 'ownerUserId') is distinct from 'string' then
    raise exception 'INVALID_SETUP';
  end if;
  select platform.serving_region(t.region) into v_region
    from platform.tenants t
   where t.id = p_tenant_id
     for share;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
  if v_region = 'eu' then
    raise exception 'REGION_CLOSED';
  end if;
  update platform.region_setups s
     set setup = p_setup
   where s.tenant_id = p_tenant_id and s.done_at is null and not (s.setup ? 'ownerUserId');
  if found then
    -- The trigger of 3120 marks an insert only.
    perform platform.region_mark(p_tenant_id, 'tenant', v_region);
    return;
  end if;
  insert into platform.region_setups (tenant_id, region, setup)
  values (p_tenant_id, v_region, p_setup)
  on conflict (tenant_id) do nothing;
end
$fn$;

-- `waiting`: announced or put, and the region has not answered; `done`: it has; `none`: made before
-- this track or not by a signup, served by the control plane, or unknown.
create function platform_api.region_setup_state(p_tenant_id pg_catalog.uuid)
returns pg_catalog.text
language plpgsql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_state pg_catalog.text;
begin
  select case when s.done_at is null then 'waiting' else 'done' end into v_state
    from platform.region_setups s
   where s.tenant_id = p_tenant_id;
  return coalesce(v_state, 'none');
end
$fn$;

-- The region has made its part: its next body has no `setup`. Nothing to tell, so no mark. Again, or
-- for a tenant without a setup: nothing changes.
create function platform_api.region_setup_done(p_tenant_id pg_catalog.uuid)
returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  update platform.region_setups s
     set done_at = now()
   where s.tenant_id = p_tenant_id and s.done_at is null;
end
$fn$;

revoke all on function platform_api.region_snapshot(pg_catalog.text, pg_catalog.uuid, pg_catalog.text,
  pg_catalog.uuid, pg_catalog.int8, pg_catalog.uuid) from public;
revoke all on function platform_api.region_setup_put(pg_catalog.uuid, pg_catalog.jsonb) from public;
revoke all on function platform_api.region_setup_state(pg_catalog.uuid) from public;
revoke all on function platform_api.region_setup_done(pg_catalog.uuid) from public;

grant execute on function platform_api.region_snapshot(pg_catalog.text, pg_catalog.uuid, pg_catalog.text,
  pg_catalog.uuid, pg_catalog.int8, pg_catalog.uuid) to erp_client, erp_admin;
grant execute on function platform_api.region_setup_put(pg_catalog.uuid, pg_catalog.jsonb)
  to erp_client, erp_admin;
grant execute on function platform_api.region_setup_state(pg_catalog.uuid) to erp_client, erp_admin;
grant execute on function platform_api.region_setup_done(pg_catalog.uuid) to erp_client, erp_admin;
