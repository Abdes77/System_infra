-- The platform notes what a regional deployment must be told (docs/design/part-31.md 2.23 and 3.4,
-- track TS7E, step TS7ES01, requirement Q31.60; the corrections C1, C3, C4, C20 of the plan).
-- Every change a region has a copy of leaves a mark in `platform.region_marks`, in the transaction
-- of the change, whoever made it: the triggers below are the only writers. A tenant the control
-- plane (`eu`) serves leaves none and pays one read by its key. Nothing reads the marks yet.
--   * A mark is a plain insert, never an upsert, and no table here has a foreign key: a mark takes
--     no lock another transaction could wait for, so it can neither hold up nor fail a sign-in.
--   * An update marks only when a column a region gets has changed: the `when` of its trigger names
--     each one. `update of` would not do, the sign-in functions write every column, changed or not.
--     packages/db/test/regions/triggers.test.ts compares these triggers with the functions a
--     region's copy is made from: a function that reads a new table or column needs its trigger.
--   * A transaction with `erp.region_quiet` = '1' marks nothing: it applies what a region itself
--     reported.
--   * `truncate` fires no row trigger: nothing may truncate these tables while a region is served.
--     On the standby the triggers do not fire either; the marks arrive there by the copy.
-- The kinds: `tenant`, `members`, `sessions`, `revocations`, `removed`, and `databases`, which is
-- about a region and has the nil uuid as its tenant.

create table platform.region_marks (
  id bigint generated always as identity primary key,
  tenant_id uuid not null,
  region text not null,
  kind text not null,
  marked_at timestamptz not null default clock_timestamp(),
  constraint region_marks_kind_check
    check (kind in ('tenant', 'members', 'sessions', 'revocations', 'removed', 'databases'))
);

-- What waits for its delivery, one row per tenant, kind and region: the marks folded together by
-- the functions of the sender. `round`: a row of the hourly round, not of a change.
create table platform.region_pending (
  tenant_id uuid not null,
  kind text not null,
  region text not null,
  marked_at timestamptz not null default clock_timestamp(),
  first_marked_at timestamptz not null,
  round boolean not null default false,
  attempts int not null default 0,
  next_at timestamptz not null default now(),
  last_error text,
  primary key (tenant_id, kind, region),
  constraint region_pending_kind_check
    check (kind in ('tenant', 'members', 'sessions', 'revocations', 'removed', 'databases'))
);
create index region_pending_next_idx on platform.region_pending (next_at);

-- The sessions that ended and whose region has not confirmed it yet.
create table platform.region_revocations (
  tenant_id uuid not null,
  session_id uuid not null,
  region text not null,
  revoked_at timestamptz not null default clock_timestamp(),
  primary key (tenant_id, session_id)
);
create index region_revocations_region_idx on platform.region_revocations (region, revoked_at);

-- The time of the last report accepted from each region.
create table platform.region_inbound (
  region text primary key,
  last_issued_at timestamptz not null,
  updated_at timestamptz not null default now()
);

-- A workspace whose tenant part its region still has to make.
create table platform.region_setups (
  tenant_id uuid primary key,
  region text not null,
  setup jsonb not null,
  requested_at timestamptz not null default now(),
  done_at timestamptz
);

-- The last total a region reported of a metric that adds up.
create table platform.region_usage_seen (
  tenant_id uuid not null,
  day date not null,
  metric text not null,
  value bigint not null,
  primary key (tenant_id, day, metric)
);

-- The default rights of schema `platform` (0001) give erp_admin every new table.
revoke all on platform.region_marks, platform.region_pending, platform.region_revocations,
  platform.region_inbound, platform.region_setups, platform.region_usage_seen
  from public, erp_client, erp_admin;

-- The functions ---------------------------------------------------------------------------------
-- No application role may execute any of them: a trigger needs no such right when it fires. The
-- trigger functions run with their owner's rights, because staff code writes some of these tables
-- itself and holds nothing on the tables above. So they lie in `platform_api`, as every function
-- with its owner's rights does (`platform` holds none), and lose the right the default privileges
-- of 0001 give erp_admin there.

-- The region a mark of the tenant goes to: the one that serves it. Null when there is nobody to
-- tell: no tenant, an unknown one, one the control plane serves, or a quiet transaction. A tenant
-- of `eu` ends here after the one read by its key.
create function platform.region_of_tenant(p_tenant_id pg_catalog.uuid)
returns pg_catalog.text
language plpgsql
stable
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_region pg_catalog.text;
begin
  if p_tenant_id is null or coalesce(current_setting('erp.region_quiet', true), '') = '1' then
    return null;
  end if;
  select t.region into v_region from platform.tenants t where t.id = p_tenant_id;
  if v_region is null or v_region = 'eu' then
    return null;
  end if;
  return nullif(platform.serving_region(v_region), 'eu');
end
$fn$;

revoke all on function platform.region_of_tenant(pg_catalog.uuid) from public;

-- One mark. `p_region` is taken as given (after a delete or a move the tenant no longer names it);
-- without it the tenant's serving region is found by its key.
create function platform.region_mark(
  p_tenant_id pg_catalog.uuid,
  p_kind pg_catalog.text,
  p_region pg_catalog.text default null
) returns pg_catalog.void
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_region pg_catalog.text := p_region;
begin
  if v_region is null then
    v_region := platform.region_of_tenant(p_tenant_id);
  end if;
  if p_tenant_id is null or v_region is null or v_region = 'eu'
     or coalesce(current_setting('erp.region_quiet', true), '') = '1' then
    return;
  end if;
  insert into platform.region_marks (tenant_id, region, kind)
  values (p_tenant_id, v_region, p_kind);
end
$fn$;

revoke all on function platform.region_mark(pg_catalog.uuid, pg_catalog.text, pg_catalog.text)
  from public;

-- `platform.tenants`. A region that changes only its name for the same serving region (`na` to
-- `ca`) is a change of the tenant, not a move.
create function platform_api.region_mark_tenants() returns pg_catalog.trigger
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_old pg_catalog.text;
  v_new pg_catalog.text;
begin
  if tg_op = 'DELETE' then
    delete from platform.region_setups s where s.tenant_id = old.id;
    delete from platform.region_usage_seen u where u.tenant_id = old.id;
    delete from platform.region_revocations r where r.tenant_id = old.id;
    perform platform.region_mark(old.id, 'removed', platform.serving_region(old.region));
    return null;
  end if;
  v_new := platform.serving_region(new.region);
  if tg_op = 'UPDATE' then
    v_old := platform.serving_region(old.region);
    if v_old <> v_new then
      perform platform.region_mark(new.id, 'removed', v_old);
      perform platform.region_mark(new.id, 'members', v_new);
      perform platform.region_mark(new.id, 'sessions', v_new);
    end if;
  end if;
  perform platform.region_mark(new.id, 'tenant', v_new);
  return null;
end
$fn$;

revoke all on function platform_api.region_mark_tenants() from public, erp_admin;

create trigger region_mark_tenants
  after insert or delete on platform.tenants
  for each row execute function platform_api.region_mark_tenants();
create trigger region_mark_tenants_update
  after update on platform.tenants
  for each row when (
    old.name is distinct from new.name
    or old.status is distinct from new.status
    or old.region is distinct from new.region
    or old.database_id is distinct from new.database_id
    or old.plan_key is distinct from new.plan_key
    or old.branding is distinct from new.branding)
  execute function platform_api.region_mark_tenants();

-- A table whose rows belong to one tenant. The trigger's arguments: the kind, and the column that
-- names the tenant. A row that goes from one tenant to another marks both.
create function platform_api.region_mark_row() returns pg_catalog.trigger
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_old pg_catalog.uuid;
  v_new pg_catalog.uuid;
begin
  if tg_op <> 'INSERT' then
    v_old := (to_jsonb(old) ->> tg_argv[1])::pg_catalog.uuid;
  end if;
  if tg_op <> 'DELETE' then
    v_new := (to_jsonb(new) ->> tg_argv[1])::pg_catalog.uuid;
  end if;
  perform platform.region_mark(v_new, tg_argv[0]);
  if v_old is distinct from v_new then
    perform platform.region_mark(v_old, tg_argv[0]);
  end if;
  return null;
end
$fn$;

revoke all on function platform_api.region_mark_row() from public, erp_admin;

create trigger region_mark_tenant_domains
  after insert or delete on platform.tenant_domains
  for each row execute function platform_api.region_mark_row('tenant', 'tenant_id');
create trigger region_mark_tenant_domains_update
  after update on platform.tenant_domains
  for each row when (
    old.hostname is distinct from new.hostname
    or old.tenant_id is distinct from new.tenant_id
    or old.status is distinct from new.status)
  execute function platform_api.region_mark_row('tenant', 'tenant_id');

create trigger region_mark_tenant_overrides
  after insert or delete on platform.tenant_overrides
  for each row execute function platform_api.region_mark_row('tenant', 'tenant_id');
-- Every column but the note on who overrode and why, named the other way round: `setting_preset`
-- comes with 3791, which a new database runs after this file.
create trigger region_mark_tenant_overrides_update
  after update on platform.tenant_overrides
  for each row when (
    to_jsonb(old) - '{override_reason,override_by,override_at}'::text[]
      is distinct from to_jsonb(new) - '{override_reason,override_by,override_at}'::text[])
  execute function platform_api.region_mark_row('tenant', 'tenant_id');

-- `state` and `state_since` are the stored copy of what `billing_state` works out: not sent.
create trigger region_mark_tenant_billing
  after insert or delete on platform.tenant_billing
  for each row execute function platform_api.region_mark_row('tenant', 'tenant_id');
create trigger region_mark_tenant_billing_update
  after update on platform.tenant_billing
  for each row when (
    old.tenant_id is distinct from new.tenant_id
    or old.billing_user_id is distinct from new.billing_user_id
    or old.past_due_since is distinct from new.past_due_since
    or old.trial_ends_at is distinct from new.trial_ends_at
    or old.trial_offer_id is distinct from new.trial_offer_id)
  execute function platform_api.region_mark_row('tenant', 'tenant_id');

create trigger region_mark_region_setups
  after insert on platform.region_setups
  for each row execute function platform_api.region_mark_row('tenant', 'tenant_id');

create trigger region_mark_subscription
  after insert or delete on auth.subscription
  for each row execute function platform_api.region_mark_row('tenant', 'reference_id');
create trigger region_mark_subscription_update
  after update on auth.subscription
  for each row when (
    old.id is distinct from new.id
    or old.reference_id is distinct from new.reference_id
    or old.status is distinct from new.status
    or old.period_start is distinct from new.period_start
    or old.trial_start is distinct from new.trial_start
    or old.trial_end is distinct from new.trial_end
    or old.seats is distinct from new.seats)
  execute function platform_api.region_mark_row('tenant', 'reference_id');

create trigger region_mark_member
  after insert or delete on auth.member
  for each row execute function platform_api.region_mark_row('members', 'organization_id');
create trigger region_mark_member_update
  after update on auth.member
  for each row when (
    old.organization_id is distinct from new.organization_id
    or old.user_id is distinct from new.user_id)
  execute function platform_api.region_mark_row('members', 'organization_id');

-- The tables whose rows concern many tenants: one insert for all of them. The two ranges around
-- `eu` say `region <> 'eu'` in a form the index on the region can answer, so a change of a plan
-- costs two empty index reads while every tenant is in the EU.

-- `platform.plans` and `platform.plan_features`: the tenants on the plan.
create function platform_api.region_mark_plans() returns pg_catalog.trigger
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_keys pg_catalog.text[];
begin
  if tg_table_name = 'plans' then
    if tg_op <> 'INSERT' then v_keys := array_append(v_keys, old.key); end if;
    if tg_op <> 'DELETE' then v_keys := array_append(v_keys, new.key); end if;
  else
    if tg_op <> 'INSERT' then v_keys := array_append(v_keys, old.plan_key); end if;
    if tg_op <> 'DELETE' then v_keys := array_append(v_keys, new.plan_key); end if;
  end if;
  insert into platform.region_marks (tenant_id, region, kind)
  select t.id, platform.serving_region(t.region), 'tenant'
    from platform.tenants t
   where (t.region < 'eu' or t.region > 'eu')
     and t.plan_key = any (v_keys)
     and platform.serving_region(t.region) <> 'eu'
     and coalesce(current_setting('erp.region_quiet', true), '') <> '1';
  return null;
end
$fn$;

revoke all on function platform_api.region_mark_plans() from public, erp_admin;

create trigger region_mark_plans
  after insert or delete on platform.plans
  for each row execute function platform_api.region_mark_plans();
create trigger region_mark_plans_update
  after update on platform.plans
  for each row when (
    old.limits is distinct from new.limits
    or old.billing_policy is distinct from new.billing_policy)
  execute function platform_api.region_mark_plans();

create trigger region_mark_plan_features
  after insert or delete on platform.plan_features
  for each row execute function platform_api.region_mark_plans();
create trigger region_mark_plan_features_update
  after update on platform.plan_features
  for each row when (
    old.plan_key is distinct from new.plan_key
    or old.feature_key is distinct from new.feature_key)
  execute function platform_api.region_mark_plans();

-- `platform.billing_policy`: the tenants that follow the policy, by the rule of
-- `platform_api.billing_state` (the overrides' name, else the plan's, else `default`, which also
-- stands in for a name without a row).
create function platform_api.region_mark_billing_policy() returns pg_catalog.trigger
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_keys pg_catalog.text[];
begin
  if tg_op <> 'INSERT' then v_keys := array_append(v_keys, old.key); end if;
  if tg_op <> 'DELETE' then v_keys := array_append(v_keys, new.key); end if;
  insert into platform.region_marks (tenant_id, region, kind)
  select t.id, platform.serving_region(t.region), 'tenant'
    from platform.tenants t
    left join platform.plans p on p.key = t.plan_key
    left join platform.tenant_overrides o on o.tenant_id = t.id
   cross join lateral (
     select coalesce(o.billing_policy, p.billing_policy, 'default') as key) w
   where (t.region < 'eu' or t.region > 'eu')
     and (w.key = any (v_keys)
          or ('default' = any (v_keys)
              and not exists (select 1 from platform.billing_policy b where b.key = w.key)))
     and platform.serving_region(t.region) <> 'eu'
     and coalesce(current_setting('erp.region_quiet', true), '') <> '1';
  return null;
end
$fn$;

revoke all on function platform_api.region_mark_billing_policy() from public, erp_admin;

create trigger region_mark_billing_policy
  after insert or delete on platform.billing_policy
  for each row execute function platform_api.region_mark_billing_policy();
create trigger region_mark_billing_policy_update
  after update on platform.billing_policy
  for each row when (
    old.key is distinct from new.key
    or old.grace_days is distinct from new.grace_days
    or old.shut_days is distinct from new.shut_days
    or old.trial_readonly_days is distinct from new.trial_readonly_days
    or old.reminder_days is distinct from new.reminder_days
    or old.readonly_features is distinct from new.readonly_features)
  execute function platform_api.region_mark_billing_policy();

-- `platform.trial_offers`: the tenants that came with the offer. Every signup with an offer, in the
-- EU too, counts up `uses`: not a change a region gets.
create function platform_api.region_mark_trial_offers() returns pg_catalog.trigger
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_ids pg_catalog.uuid[];
begin
  if tg_op <> 'INSERT' then v_ids := array_append(v_ids, old.id); end if;
  if tg_op <> 'DELETE' then v_ids := array_append(v_ids, new.id); end if;
  insert into platform.region_marks (tenant_id, region, kind)
  select t.id, platform.serving_region(t.region), 'tenant'
    from platform.tenants t
    join platform.tenant_billing b on b.tenant_id = t.id
   where (t.region < 'eu' or t.region > 'eu')
     and b.trial_offer_id = any (v_ids)
     and platform.serving_region(t.region) <> 'eu'
     and coalesce(current_setting('erp.region_quiet', true), '') <> '1';
  return null;
end
$fn$;

revoke all on function platform_api.region_mark_trial_offers() from public, erp_admin;

create trigger region_mark_trial_offers
  after insert or delete on platform.trial_offers
  for each row execute function platform_api.region_mark_trial_offers();
create trigger region_mark_trial_offers_update
  after update on platform.trial_offers
  for each row when (
    old.features_off is distinct from new.features_off
    or old.limits is distinct from new.limits)
  execute function platform_api.region_mark_trial_offers();

-- `auth."user"`: every regional tenant the person is a member of or has a session in.
create function platform_api.region_mark_user() returns pg_catalog.trigger
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  insert into platform.region_marks (tenant_id, region, kind)
  select t.id, platform.serving_region(t.region), k.kind
    from (select m.organization_id as id from auth.member m where m.user_id = new.id
          union
          select s.tenant_id from auth.session s where s.user_id = new.id) x
    join platform.tenants t on t.id = x.id
   cross join (values ('members'), ('sessions')) k (kind)
   where t.region <> 'eu'
     and platform.serving_region(t.region) <> 'eu'
     and coalesce(current_setting('erp.region_quiet', true), '') <> '1';
  return null;
end
$fn$;

revoke all on function platform_api.region_mark_user() from public, erp_admin;

create trigger region_mark_user
  after update on auth."user"
  for each row when (
    old.name is distinct from new.name
    or old.email is distinct from new.email
    or old.two_factor_enabled is distinct from new.two_factor_enabled)
  execute function platform_api.region_mark_user();

-- `auth.session`. A session without a tenant (the platform's address) marks nothing. A session
-- that ends is noted by its id, because nothing else names it afterwards; one that would go to
-- another tenant has ended for the first.
create function platform_api.region_mark_session() returns pg_catalog.trigger
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_region pg_catalog.text;
begin
  if tg_op = 'DELETE' or (tg_op = 'UPDATE' and old.tenant_id is distinct from new.tenant_id) then
    v_region := platform.region_of_tenant(old.tenant_id);
    if v_region is not null then
      insert into platform.region_revocations (tenant_id, session_id, region)
      values (old.tenant_id, old.id, v_region)
      on conflict do nothing;
      perform platform.region_mark(old.tenant_id, 'revocations', v_region);
    end if;
  end if;
  if tg_op <> 'DELETE' then
    perform platform.region_mark(new.tenant_id, 'sessions');
  end if;
  return null;
end
$fn$;

revoke all on function platform_api.region_mark_session() from public, erp_admin;

create trigger region_mark_session
  after insert or delete on auth.session
  for each row execute function platform_api.region_mark_session();
create trigger region_mark_session_update
  after update on auth.session
  for each row when (
    old.expires_at is distinct from new.expires_at
    or old.methods is distinct from new.methods
    or old.pending is distinct from new.pending
    or old.idle_seconds is distinct from new.idle_seconds
    or old.absolute_expires_at is distinct from new.absolute_expires_at
    or old.authenticated_at is distinct from new.authenticated_at
    or old.remember is distinct from new.remember
    or old.host is distinct from new.host
    or old.token is distinct from new.token
    or old.user_id is distinct from new.user_id
    or old.support_staff_id is distinct from new.support_staff_id
    or old.tenant_id is distinct from new.tenant_id)
  execute function platform_api.region_mark_session();

-- `platform.databases` and the client's row of `platform.database_credentials`: the region the
-- database serves is told. The id and the region of a database never change (3111, 3114).
create function platform_api.region_mark_databases() returns pg_catalog.trigger
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_nobody pg_catalog.uuid := '00000000-0000-0000-0000-000000000000';
  v_region pg_catalog.text;
begin
  if tg_table_name = 'databases' then
    v_region := case when tg_op = 'DELETE' then old.region else new.region end;
    perform platform.region_mark(v_nobody, 'databases', platform.serving_region(v_region));
    return null;
  end if;
  for v_region in
    select distinct platform.serving_region(d.region)
      from platform.databases d
     where (tg_op <> 'INSERT' and old.role = 'client' and d.id = old.database_id)
        or (tg_op <> 'DELETE' and new.role = 'client' and d.id = new.database_id)
  loop
    perform platform.region_mark(v_nobody, 'databases', v_region);
  end loop;
  return null;
end
$fn$;

revoke all on function platform_api.region_mark_databases() from public, erp_admin;

create trigger region_mark_databases
  after insert or delete on platform.databases
  for each row execute function platform_api.region_mark_databases();
create trigger region_mark_databases_update
  after update on platform.databases
  for each row when (
    old.kind is distinct from new.kind
    or old.host is distinct from new.host
    or old.state is distinct from new.state)
  execute function platform_api.region_mark_databases();

create trigger region_mark_database_credentials
  after insert or delete on platform.database_credentials
  for each row execute function platform_api.region_mark_databases();
create trigger region_mark_database_credentials_update
  after update on platform.database_credentials
  for each row when (
    old.database_id is distinct from new.database_id
    or old.role is distinct from new.role
    or old.sealed is distinct from new.sealed)
  execute function platform_api.region_mark_databases();
