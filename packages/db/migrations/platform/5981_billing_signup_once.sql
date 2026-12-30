-- A signup is never charged twice, and a failed payment event is applied again (track TUI08, step
-- TUI08S12c; the design is the head comments of packages/server/src/billing/open-checkout.ts and
-- packages/server/src/billing/events.ts). Additive; the functions the servers of the release before
-- call stay as they are.
--
-- 1. `signup_checkouts` is to a signup what `tenant_billing.checkout_*` (5980) is to a workspace: the
--    one Checkout session whose address was handed out (its Stripe id, never its address), a hash of
--    what it was made for, and a version that every change raises.
-- 2. An event of Stripe is recorded (`billing_events`) once it was applied, no longer before:
--    `billing_event_state` says whether it was, `billing_event_done` records it with the end of the claim
--    of its run (0647) and the note of the invoice, all in one step. A row written before
--    this release, or by an old server beside a new one, counts as applied.
-- 3. An old event that comes late must not turn a newer state back. `billing_subscription_marks`
--    keeps, for a Stripe subscription, the time of the newest event applied and a hash of the row
--    this step's code left in `auth.subscription`. An event is believed only when it is newer and the
--    row is still that one; a row anybody else wrote (before the release, an old server,
--    `billing.change`) is newer than the mark can know. An event that is not believed is not dropped:
--    the server asks Stripe what is true now. `tenant_billing.clock_event_at` is the same for the
--    clock of an unpaid invoice (`past_due_since`); a trigger sets it when anybody else writes the clock.
-- 4. `billing_subscription_save` and `billing_clock_save` write only over the state the caller read
--    (its token, its time), so no lock is held while Stripe is asked. The first also keeps one current
--    subscription per tenant, for a subscription that has a row too: two unpaid ones paid at the same
--    moment do not both become current.
-- 5. `billing_unprovisioned`: a signup that was paid and whose workspace could not be made (another
--    workspace took its address, say) is an alert staff see, like `billing_unattached` (5980): rule and
--    code `billing_unprovisioned`, ids and a reason only, one open alert per signup.
--
-- Every function: `pg_temp` last in its search_path, every table, function and type named with its
-- schema; those of platform_api are security definer, executable by `erp_client` and `erp_admin`.

create table platform.signup_checkouts (
  signup_id uuid primary key references platform.signups (id) on delete cascade,
  session_id text,
  terms text,
  version int4 not null,
  constraint signup_checkouts_session_check check (
    (session_id is null) = (terms is null)
    and (session_id is null or session_id ~ '^[A-Za-z0-9_-]{1,255}$')
    and (terms is null or terms ~ '^[0-9a-f]{64}$')
  )
);

-- Ids and times of Stripe only, of no tenant by name, as `billing_events`.
create table platform.billing_subscription_marks (
  stripe_subscription_id text primary key,
  -- The newest `customer.subscription.*` event applied; null when only a Checkout wrote the row.
  newest_event_at timestamptz,
  -- `platform.billing_subscription_state` of the row as this step's code left it.
  row_state text,
  -- The last paid invoice: an event that says its payment failed is older, whenever it comes.
  paid_invoice_id text
);

-- Every clock that exists was written before this release: no event from before it is believed.
alter table platform.tenant_billing add column clock_event_at timestamptz;
update platform.tenant_billing set clock_event_at = date_trunc('milliseconds', now());

-- Whoever writes the clock without saying what event it is from (an old server, staff) knows it as of
-- now. Kept in milliseconds, which a JavaScript date can give back.
create function platform.billing_clock_written() returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  new.clock_event_at := date_trunc('milliseconds', now());
  return new;
end;
$fn$;

create trigger tenant_billing_clock_written
  before update of past_due_since on platform.tenant_billing
  for each row execute function platform.billing_clock_written();

-- 1. The signup's stored session; always one row (version 0 and no session when nothing is stored).
create function platform_api.signup_checkout_session(p_signup_id pg_catalog.uuid)
returns table (
  session_id pg_catalog.text,
  terms pg_catalog.text,
  version pg_catalog.int4
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select c.session_id, c.terms, coalesce(c.version, 0)
    from (select 1) one
    left join platform.signup_checkouts c on c.signup_id = p_signup_id
$fn$;

-- As `billing_checkout_store` (5980): stores the session, or forgets it, only while the version is
-- still `p_version`, and a session only while the signup is `started`. The lock on the signup makes
-- that and `signup_mark_paid` one after the other. An unknown signup: the foreign key refuses it.
create function platform_api.signup_checkout_store(
  p_signup_id pg_catalog.uuid,
  p_version pg_catalog.int4,
  p_session_id pg_catalog.text,
  p_terms pg_catalog.text
) returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_status pg_catalog.text;
begin
  select s.status into v_status from platform.signups s where s.id = p_signup_id for share;
  if p_session_id is not null and v_status <> 'started' then
    return false;
  end if;
  update platform.signup_checkouts c
     set session_id = p_session_id, terms = p_terms, version = c.version + 1
   where c.signup_id = p_signup_id and c.version = p_version;
  if found then
    return true;
  end if;
  if p_version <> 0 then
    return false;
  end if;
  insert into platform.signup_checkouts (signup_id, session_id, terms, version)
  values (p_signup_id, p_session_id, p_terms, 1)
  on conflict (signup_id) do nothing;
  return found;
end;
$fn$;

-- 3. What is known of a Stripe subscription; always one row. `token` changes with every write of the
-- row or its mark. `after`: only an event later than this is believed; null: any, `infinity`: none.
create function platform.billing_subscription_state(p_subscription_id pg_catalog.text)
returns table (
  token pg_catalog.text,
  after pg_catalog.timestamptz,
  row_state pg_catalog.text,
  paid_invoice_id pg_catalog.text
)
language sql
stable
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select md5(jsonb_build_array(extract(epoch from m.newest_event_at), r.state)::pg_catalog.text),
         case when r.state is null or r.state = m.row_state then m.newest_event_at
              else 'infinity'::pg_catalog.timestamptz end,
         r.state,
         m.paid_invoice_id
    from (select 1) one
    left join platform.billing_subscription_marks m
      on m.stripe_subscription_id = p_subscription_id
    left join lateral (
      select md5(jsonb_build_array(
               s.reference_id, s.status, s.seats, s.cancel_at_period_end, s.billing_interval,
               extract(epoch from s.period_start), extract(epoch from s.period_end),
               extract(epoch from s.trial_start), extract(epoch from s.trial_end),
               extract(epoch from s.canceled_at), extract(epoch from s.ended_at)
             )::pg_catalog.text) as state
        from auth.subscription s
       where s.stripe_subscription_id = p_subscription_id
    ) r on true
$fn$;

-- 2. Before an event is applied: whether it was already, and for its subscription the token, whether
-- an event of `p_event_at` is believed, and the last paid invoice.
create function platform_api.billing_event_state(
  p_event_id pg_catalog.text,
  p_subscription_id pg_catalog.text,
  p_event_at pg_catalog.timestamptz
) returns table (
  applied pg_catalog.bool,
  token pg_catalog.text,
  believed pg_catalog.bool,
  paid_invoice_id pg_catalog.text
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select exists (select 1 from platform.billing_events e where e.event_id = p_event_id),
         s.token, coalesce(p_event_at > s.after, true), s.paid_invoice_id
    from platform.billing_subscription_state(p_subscription_id) s
$fn$;

-- After an event was applied: `billing_event_finish` (0647) for one that leaves a note. The claim of the
-- run `p_token` ends, the event is recorded and the note is written, as one step: were the note a step of
-- its own, a failure between the two would lose it for ever, since the event is done and never comes again.
-- False, and nothing written, when `p_token` does not hold the claim. `p_event_at` is given for an event
-- about the subscription itself, also one of a subscription no tenant has yet: what comes later and is
-- older is then known to be. `p_paid_invoice_id` is given for a paid or voided invoice.
create function platform_api.billing_event_done(
  p_event_id pg_catalog.text,
  p_token pg_catalog.uuid,
  p_subscription_id pg_catalog.text,
  p_event_at pg_catalog.timestamptz,
  p_paid_invoice_id pg_catalog.text
) returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  delete from platform.billing_event_claims c
   where c.event_id = p_event_id and c.token = p_token;
  if not found then
    return false;
  end if;
  if p_subscription_id is not null and (p_event_at is not null or p_paid_invoice_id is not null) then
    insert into platform.billing_subscription_marks as m
      (stripe_subscription_id, newest_event_at, paid_invoice_id)
    values (p_subscription_id, p_event_at, p_paid_invoice_id)
    on conflict (stripe_subscription_id) do update
      set newest_event_at = greatest(m.newest_event_at, excluded.newest_event_at),
          paid_invoice_id = coalesce(excluded.paid_invoice_id, m.paid_invoice_id);
  end if;
  insert into platform.billing_events (event_id, received_at)
  values (p_event_id, now())
  on conflict (event_id) do nothing;
  return true;
end;
$fn$;

-- 4. Saves the row `p_row` (the jsonb of `auth_subscription_save`) for its tenant, and with a current
-- one (`active`, `trialing`, `past_due`) the plan `p_plan_key` when there is such a plan. Under the
-- lock of `billing_subscription_attach` (0645) on the tenant. `p_as_of`: when what is saved was true
-- (the event's time, or when Stripe was asked); null for a Checkout. Answers
--   saved    it was written;
--   changed  the row or its mark is no longer what `p_token` was read from: nothing written, look again;
--   second   nothing written, the tenant has another current subscription and this one has no row, or
--            one that is not current and would become so. A subscription that no signup and no workspace
--            bought (`p_beside`: staff made it at Stripe) is written beside it, as ever;
--   ended    nothing written: the row says `canceled` or `incomplete_expired`, which Stripe never undoes;
--   refused  nothing written: another tenant's row, or no tenant or Stripe id.
create function platform_api.billing_subscription_save(
  p_row pg_catalog.jsonb,
  p_plan_key pg_catalog.text,
  p_token pg_catalog.text,
  p_as_of pg_catalog.timestamptz,
  p_beside pg_catalog.bool
) returns pg_catalog.text
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_tenant pg_catalog.uuid;
  v_sub pg_catalog.text;
  v_owner pg_catalog.uuid;
  v_was pg_catalog.text;
  v_has pg_catalog.bool;
  v_current pg_catalog.bool;
begin
  v_tenant := (p_row ->> 'reference_id')::pg_catalog.uuid;
  v_sub := p_row ->> 'stripe_subscription_id';
  if v_tenant is null or v_sub is null then
    return 'refused';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('auth.subscription:attach:' || v_tenant::pg_catalog.text, 0));
  -- The rows of the tenant and of the plan before the subscription's: writing the latter takes the
  -- lock of the AI meter where use is billed, which comes last (0670), and staff code that holds
  -- one of the two rows waits for that lock.
  perform 1 from platform.tenants t where t.id = v_tenant for no key update;
  perform 1 from platform.plans p where p.key = p_plan_key for key share;
  -- The row lock: a writer that does not take the lock above (`auth_subscription_save`) waits.
  select s.reference_id, s.status into v_owner, v_was
    from auth.subscription s where s.stripe_subscription_id = v_sub for update;
  v_has := found;
  if v_has and v_owner is distinct from v_tenant then
    return 'refused';
  end if;
  if p_token is distinct from (select b.token from platform.billing_subscription_state(v_sub) b) then
    return 'changed';
  end if;
  if v_was in ('canceled', 'incomplete_expired') and p_row ->> 'status' is distinct from v_was then
    return 'ended';
  end if;
  v_current := coalesce(p_row ->> 'status' in ('active', 'trialing', 'past_due'), false);
  if not coalesce(p_beside, false)
     and (not v_has or (v_current and v_was not in ('active', 'trialing', 'past_due')))
     and exists (select 1 from auth.subscription s
                  where s.reference_id = v_tenant
                    and s.stripe_subscription_id is distinct from v_sub
                    and s.status in ('active', 'trialing', 'past_due')) then
    return 'second';
  end if;
  if not exists (select 1 from platform_api.auth_subscription_save(p_row)) then
    return 'refused';
  end if;
  if v_current then
    update platform.tenants t set plan_key = p_plan_key
     where t.id = v_tenant
       and t.plan_key is distinct from p_plan_key
       and exists (select 1 from platform.plans p where p.key = p_plan_key);
  end if;
  insert into platform.billing_subscription_marks as m
    (stripe_subscription_id, newest_event_at, row_state)
  values (v_sub, p_as_of,
          (select b.row_state from platform.billing_subscription_state(v_sub) b))
  on conflict (stripe_subscription_id) do update
    set newest_event_at = greatest(m.newest_event_at, excluded.newest_event_at),
        row_state = excluded.row_state;
  -- The workspace runs on it, whichever event made it so: a trace that calls it a second one, or an alert
  -- that it belongs to nobody, is over (5980), in the same step. Else staff would go on being told to
  -- cancel the only subscription.
  if v_current then
    perform platform_api.billing_duplicate_settle(v_sub, 'kept');
  end if;
  return 'saved';
end;
$fn$;

-- The time the tenant's clock of an unpaid invoice is known as of; null: nothing was ever written.
create function platform_api.billing_clock_at(p_tenant_id pg_catalog.uuid)
returns pg_catalog.timestamptz
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select b.clock_event_at from platform.tenant_billing b where b.tenant_id = p_tenant_id
$fn$;

-- `billing_set_past_due` (0090: a clock that runs keeps its start, null stops it), only while the clock
-- is still as of `p_seen`; it is then known as of `p_as_of`. False: another write came first.
-- The rows of the tenant, of its billing and of its overrides are taken in this order, that of the staff
-- (tenant-lock.ts), and before the clock is written: that write takes the lock of the AI meter (0670), which
-- comes last, and then the overrides row (5985), for which a change of a limit would wait the other way round.
create function platform_api.billing_clock_save(
  p_tenant_id pg_catalog.uuid,
  p_since pg_catalog.timestamptz,
  p_seen pg_catalog.timestamptz,
  p_as_of pg_catalog.timestamptz
) returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_at pg_catalog.timestamptz;
begin
  perform 1 from platform.tenants t where t.id = p_tenant_id for no key update;
  select b.clock_event_at into v_at
    from platform.tenant_billing b where b.tenant_id = p_tenant_id for update;
  perform 1 from platform.tenant_overrides o where o.tenant_id = p_tenant_id for update;
  if v_at is distinct from p_seen then
    return false;
  end if;
  perform platform_api.billing_set_past_due(p_tenant_id, p_since);
  update platform.tenant_billing b
     set clock_event_at = date_trunc('milliseconds', greatest(v_at, p_as_of))
   where b.tenant_id = p_tenant_id;
  return true;
end;
$fn$;

-- 5. The paid signup `p_signup_id` has no workspace: opens the alert, or brings an open one up to date.
-- With a null `p_reason` the workspace is there: resolves it. True when something was written; an
-- unknown signup or reason, or a signup that was not paid, writes nothing. The subject is the
-- platform's: there is no tenant yet.
create function platform_api.billing_unprovisioned(
  p_signup_id pg_catalog.uuid,
  p_subscription_id pg_catalog.text,
  p_invoice_id pg_catalog.text,
  p_reason pg_catalog.text
) returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_key pg_catalog.text;
begin
  v_key := 'billing_unprovisioned:' || p_signup_id::pg_catalog.text;
  if p_reason is null then
    update platform.alerts a
       set last_seen_at = now(), resolved_at = now()
     where a.key = v_key and a.rule = 'billing_unprovisioned' and a.resolved_at is null;
    return found;
  end if;
  if p_reason not in ('address_taken', 'failed')
     or not exists (select 1 from platform.signups s
                     where s.id = p_signup_id and s.status in ('paid', 'provisioned')) then
    return false;
  end if;
  insert into platform.alerts as a
    (id, key, rule, severity, code, subject_kind, subject_id, params)
  values
    (gen_random_uuid(), v_key, 'billing_unprovisioned', 'critical', 'billing_unprovisioned',
     'platform', p_signup_id::pg_catalog.text,
     jsonb_build_object(
       'signupId', p_signup_id,
       'subscriptionId', case when p_subscription_id ~ '^[A-Za-z0-9_-]{1,64}$'
                              then p_subscription_id else 'none' end,
       'invoiceId', case when p_invoice_id ~ '^[A-Za-z0-9_-]{1,64}$' then p_invoice_id
                         else 'none' end,
       'reason', p_reason))
  on conflict (key) where resolved_at is null do update
     set params = excluded.params, last_seen_at = now()
   where a.rule = excluded.rule;
  return found;
end;
$fn$;

revoke all on function platform.billing_clock_written() from public;
revoke all on function platform.billing_subscription_state(pg_catalog.text) from public;
revoke all on function platform_api.signup_checkout_session(pg_catalog.uuid) from public;
revoke all on function platform_api.signup_checkout_store(
  pg_catalog.uuid, pg_catalog.int4, pg_catalog.text, pg_catalog.text
) from public;
revoke all on function platform_api.billing_event_state(
  pg_catalog.text, pg_catalog.text, pg_catalog.timestamptz
) from public;
revoke all on function platform_api.billing_event_done(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.text, pg_catalog.timestamptz, pg_catalog.text
) from public;
revoke all on function platform_api.billing_subscription_save(
  pg_catalog.jsonb, pg_catalog.text, pg_catalog.text, pg_catalog.timestamptz, pg_catalog.bool
) from public;
revoke all on function platform_api.billing_clock_at(pg_catalog.uuid) from public;
revoke all on function platform_api.billing_clock_save(
  pg_catalog.uuid, pg_catalog.timestamptz, pg_catalog.timestamptz, pg_catalog.timestamptz
) from public;
revoke all on function platform_api.billing_unprovisioned(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.text
) from public;
grant execute on function platform_api.billing_unprovisioned(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.text
) to erp_client, erp_admin;
grant execute on function platform_api.signup_checkout_session(pg_catalog.uuid)
  to erp_client, erp_admin;
grant execute on function platform_api.signup_checkout_store(
  pg_catalog.uuid, pg_catalog.int4, pg_catalog.text, pg_catalog.text
) to erp_client, erp_admin;
grant execute on function platform_api.billing_event_state(
  pg_catalog.text, pg_catalog.text, pg_catalog.timestamptz
) to erp_client, erp_admin;
grant execute on function platform_api.billing_event_done(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.text, pg_catalog.timestamptz, pg_catalog.text
) to erp_client, erp_admin;
grant execute on function platform_api.billing_subscription_save(
  pg_catalog.jsonb, pg_catalog.text, pg_catalog.text, pg_catalog.timestamptz, pg_catalog.bool
) to erp_client, erp_admin;
grant execute on function platform_api.billing_clock_at(pg_catalog.uuid) to erp_client, erp_admin;
grant execute on function platform_api.billing_clock_save(
  pg_catalog.uuid, pg_catalog.timestamptz, pg_catalog.timestamptz, pg_catalog.timestamptz
) to erp_client, erp_admin;
