-- The stored billing state and the reminder notices (docs/design/part-06.md 3.3 block `0641`,
-- "Existing tenants", track T06B, step T06BS02b, requirements Q6.31, Q6.43 and Q6.44). Numbered
-- after `0643` but built before it: it needs only `0640` and `0641`, so every order of applying
-- `0642` to `0644` works (docs/DECISIONS.md).
--   * `billing_advance` brings the stored copy (`tenant_billing.state`, `state_since`) in line
--     with the computed `billing_state`, and closes a card-less trial that ended unpaid.
--   * `billing_notices_claim` claims each due reminder exactly once (the primary key), and again
--     after an hour without `sent_at`, at most three times; `billing_notice_sent` marks one sent.
--   * The last statements insert, as sent, every notice due when the file runs: nothing is
--     mailed for the past.
-- Every function: security definer, `pg_temp` last in its search_path, every table and type
-- named with its schema, executable by `erp_client` and `erp_admin` by name only. The table has
-- no grant to `erp_client`.

create table platform.billing_notices (
  tenant_id uuid not null,
  key text not null,
  kind text not null,
  claimed_at timestamptz not null default now(),
  attempts int not null default 1,
  sent_at timestamptz,
  primary key (tenant_id, key),
  constraint billing_notices_kind_check
    check (kind in ('payment_failed', 'trial_ending', 'restricted', 'shut', 'closed')),
  constraint billing_notices_attempts_check check (attempts between 1 and 3)
);

-- The repeat of `billing_notices_claim` looks for unsent rows by the time they were claimed.
create index billing_notices_unsent_idx on platform.billing_notices (claimed_at)
  where sent_at is null;

-- The stored state follows the computed one. For at most `p_limit` tenants with a billing row
-- whose `billing_state` differs from `tenant_billing.state` (lowest tenant id first, rows another
-- transaction holds skipped): stores the state and `state_since`, when the state began where the
-- dates say it (as 0641's last statement: the overdue payment's start, `restricted_at`,
-- `shut_at`, the close), never later than now, else now. A computed `closed` that comes from a
-- card-less trial that ended unpaid (rule 3, the only rule with a `close_at`) closes a tenant
-- whose status is `active`; a failed payment never closes one. Only a tenant that is closed, is
-- overdue, has or had a trial, has a trialing subscription or is stored as anything but `active`
-- can compute another state than its stored one, so only those are computed at all.
create or replace function platform_api.billing_advance(p_limit pg_catalog.int4)
returns table (
  tenant_id pg_catalog.uuid,
  from_state pg_catalog.text,
  to_state pg_catalog.text
)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $$
begin
  if p_limit is null or p_limit < 0 then
    raise exception 'INVALID_LIMIT';
  end if;
  return query
  with due as (
    select b.tenant_id as id, b.state as was, s.state as now_state, t.status as status,
           s.close_at as close_at,
           least(now(), coalesce(
             case s.state
               when 'past_due' then b.past_due_since
               when 'restricted' then s.restricted_at
               when 'shut' then s.shut_at
               when 'closed' then coalesce(s.close_at, t.closed_at)
             end,
             now())) as since
      from platform.tenant_billing b
      join platform.tenants t on t.id = b.tenant_id
      cross join lateral platform_api.billing_state(b.tenant_id) s
     where (b.state <> 'active' or b.past_due_since is not null or b.trial_ends_at is not null
            or t.status = 'closed'
            or exists (select 1 from auth.subscription x
                        where x.reference_id = b.tenant_id and x.status = 'trialing'))
       and s.state <> b.state
     order by b.tenant_id
     limit p_limit
     for update of b, t skip locked
  ),
  stored as (
    update platform.tenant_billing b
       set state = d.now_state, state_since = d.since
      from due d
     where b.tenant_id = d.id
    returning b.tenant_id
  ),
  closed as (
    update platform.tenants t
       set status = 'closed', closed_at = now()
      from due d
     where t.id = d.id and d.now_state = 'closed' and d.close_at is not null
       and t.status = 'active'
    returning t.id
  )
  select d.id, d.was, d.now_state from due d order by d.id;
end;
$$;

revoke all on function platform_api.billing_advance(pg_catalog.int4) from public;
grant execute on function platform_api.billing_advance(pg_catalog.int4) to erp_client, erp_admin;

-- The reminder notices that are due, each claimed once: at most `p_limit` rows answered (0:
-- nothing is read or written).
--   1. Again: rows claimed more than an hour ago and not sent, with fewer than 3 attempts, get
--      `attempts + 1` and a new `claimed_at` (rows another transaction holds are skipped).
--   2. New: the due notices without a row (lowest tenant id, then key, first):
--      `payment_failed`, key `past_due:<date of past_due_since>:d<n>`, for each day `n` of the
--      policy's `reminder_days` once `past_due_since + n days` has passed, while the payment is
--      overdue (state `past_due`, `restricted` or `shut`);
--      `trial_ending`, key `trial:<date of the end>:b<n>`, for each day `n` of the policy's
--      `trial_reminder_days` once `n` days before the end of a trial have come, while it runs;
--      `restricted`, `shut`, `closed`, key `<state>:<date of state_since>`, for the stored state
--      while the computed state is the same.
--   Of the reminder days that have passed only the newest is claimed; the older ones without a
--   row are inserted as sent. Dates are UTC days (`YYYY-MM-DD`).
create or replace function platform_api.billing_notices_claim(p_limit pg_catalog.int4)
returns table (
  tenant_id pg_catalog.uuid,
  key pg_catalog.text,
  kind pg_catalog.text
)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $$
declare
  v_again pg_catalog.int4;
begin
  if p_limit is null or p_limit < 0 then
    raise exception 'INVALID_LIMIT';
  end if;
  if p_limit = 0 then
    return;
  end if;

  return query
  with again as (
    select x.tenant_id as id, x.key as k
      from platform.billing_notices x
     where x.sent_at is null and x.attempts < 3
       and x.claimed_at < now() - '1 hour'::pg_catalog.interval
     order by x.claimed_at, x.tenant_id, x.key
     limit p_limit
     for update skip locked
  ),
  bumped as (
    update platform.billing_notices n
       set attempts = n.attempts + 1, claimed_at = now()
      from again a
     where n.tenant_id = a.id and n.key = a.k
    returning n.tenant_id, n.key, n.kind
  )
  select u.tenant_id, u.key, u.kind from bumped u order by u.tenant_id, u.key;
  get diagnostics v_again = row_count;

  return query
  with cand as (
    select b.tenant_id as id, b.state as stored, b.state_since as since,
           b.past_due_since as overdue, s.state as computed, s.trial_ends_at as ends,
           s.reminder_days as reminders,
           coalesce(bp.trial_reminder_days, '{7,1}'::pg_catalog.int4[]) as before_end
      from platform.tenant_billing b
      join platform.tenants t on t.id = b.tenant_id
      cross join lateral platform_api.billing_state(b.tenant_id) s
      left join platform.billing_policy bp on bp.key = s.policy_key
     where b.state <> 'active' or b.past_due_since is not null or b.trial_ends_at is not null
        or exists (select 1 from auth.subscription x
                    where x.reference_id = b.tenant_id and x.status = 'trialing')
  ),
  due as (
    select c.id,
           'past_due:' || pg_catalog.to_char(pg_catalog.timezone('UTC', c.overdue), 'YYYY-MM-DD')
             || ':d' || r.n::pg_catalog.text as k,
           'payment_failed'::pg_catalog.text as kd,
           r.n = max(r.n) over (partition by c.id) as newest
      from cand c
      cross join lateral (select distinct u.n from unnest(c.reminders) as u(n)) r
     where c.overdue is not null and c.computed in ('past_due', 'restricted', 'shut')
       and r.n >= 0 and c.overdue + r.n * '1 day'::pg_catalog.interval <= now()
    union all
    select c.id,
           'trial:' || pg_catalog.to_char(pg_catalog.timezone('UTC', c.ends), 'YYYY-MM-DD')
             || ':b' || r.n::pg_catalog.text,
           'trial_ending'::pg_catalog.text,
           r.n = min(r.n) over (partition by c.id)
      from cand c
      cross join lateral (select distinct u.n from unnest(c.before_end) as u(n)) r
     where c.computed = 'trialing' and c.ends is not null and now() < c.ends
       and r.n >= 0 and c.ends - r.n * '1 day'::pg_catalog.interval <= now()
    union all
    select c.id,
           c.stored || ':' || pg_catalog.to_char(pg_catalog.timezone('UTC', c.since), 'YYYY-MM-DD'),
           c.stored,
           true
      from cand c
     where c.stored in ('restricted', 'shut', 'closed') and c.computed = c.stored
  ),
  sent as (
    insert into platform.billing_notices as n (tenant_id, key, kind, sent_at)
    select d.id, d.k, d.kd, now() from due d where not d.newest
    on conflict on constraint billing_notices_pkey do nothing
    returning n.tenant_id
  ),
  claimed as (
    insert into platform.billing_notices as n (tenant_id, key, kind)
    select d.id, d.k, d.kd
      from due d
     where d.newest
       and not exists (select 1 from platform.billing_notices x
                        where x.tenant_id = d.id and x.key = d.k)
     order by d.id, d.k
     limit p_limit - v_again
    on conflict on constraint billing_notices_pkey do nothing
    returning n.tenant_id, n.key, n.kind
  )
  select m.tenant_id, m.key, m.kind from claimed m order by m.tenant_id, m.key;
end;
$$;

revoke all on function platform_api.billing_notices_claim(pg_catalog.int4) from public;
grant execute on function platform_api.billing_notices_claim(pg_catalog.int4)
  to erp_client, erp_admin;

-- The mail of a claimed notice went out: sets `sent_at` once. A notice already sent, or no
-- such notice: nothing changes.
create or replace function platform_api.billing_notice_sent(
  p_tenant_id pg_catalog.uuid,
  p_key pg_catalog.text
) returns pg_catalog.void
language sql
security definer
set search_path = pg_catalog, platform, pg_temp
as $$
  update platform.billing_notices n
     set sent_at = now()
   where n.tenant_id = p_tenant_id and n.key = p_key and n.sent_at is null
$$;

revoke all on function platform_api.billing_notice_sent(pg_catalog.uuid, pg_catalog.text)
  from public;
grant execute on function platform_api.billing_notice_sent(pg_catalog.uuid, pg_catalog.text)
  to erp_client, erp_admin;

-- Notices for the past: every notice due at this moment is claimed, then marked sent, so the
-- first run of the job mails nothing that was due before this file ran.
select pg_catalog.count(*) from platform_api.billing_notices_claim(2147483647);
update platform.billing_notices n set sent_at = now()
 where n.sent_at is null and n.claimed_at = now();
