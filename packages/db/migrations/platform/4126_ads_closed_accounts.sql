-- Accounts that no tenant's job looks after any more (track TADM, autobuild/SPEC.md Q41.1202,
-- Q41.1253; autobuild/steps/TADM-contract.md section 6, points 23 to 25, 28): which they are, the
-- platform's own look at them, one at a time, and what it saw, for the alerts of staff. A file of its
-- own (docs/DECISIONS.md). erp_client reaches slots and tasks only through functions
-- (docs/HOWTO.md, "How to add a definer function").
--
-- `ads_watch_next` answers an account id that the caller did not give, against the sentence of
-- Q41.1202: the job has nobody else to ask. It never answers a tenant, and never an account that is
-- open. `ads_slot_closed` trusts the caller with the tenant id (docs/contracts/tenancy.md §3).
--
-- Clocks: every instant is given by the code from its decision clock (`p_now`), never by the
-- database.
--
-- Locks: the tenant's row, then the slot, then its tasks, in the order of `ads_slot_take` and
-- `deleteTenant`. No function here locks more than one slot. Only `ads_watch_note` writes a task, whose
-- foreign key locks the tenant's row (key share), so it takes that lock before the slot's.
-- `ads_watch_next` waits for no lock at all; `ads_slot_closed` takes the slot's alone.

-- The one place that says which slot is watched. It asks for the account, not for the tenant: the
-- account of an open tenant that is closed is watched, its open ones are not. `held` never had an
-- account; a slot in doubt has no id to ask for.
-- A tenant is closed by its status, or by the billing state while that is still so: the stored state
-- of a tenant that staff just brought back says `closed` until `billing_advance` runs, so the state is
-- computed there. Only a closed tenant has an instant of closing: `closed_at` may be left from before.
-- `since`: the days after it are read. Its last member stands only until the first look, for a tenant
-- whose closing left no instant anywhere; no code closes a tenant so.
create view platform.ads_slots_watched as
  select s.id as slot_id,
         t.closed_at as tenant_closed_at,
         coalesce(s.closed_at, t.closed_at, b.state_since, s.watch_since, s.taken_at) as since
    from platform.ads_slots s
    left join (
      select x.id, x.status, case when x.status = 'closed' then x.closed_at end as closed_at
        from platform.tenants x
    ) t on t.id = s.tenant_id
    left join platform.tenant_billing b on b.tenant_id = s.tenant_id
   where s.state in ('used', 'freed') and s.external_id is not null and s.ended_at is null
     and case
       when s.closed_at is not null or t.status = 'closed' then true
       when b.state = 'closed'
       then (select x.state = 'closed' from platform_api.billing_state(b.tenant_id) x)
       else false end;
-- Staff read it through ads_closed_accounts().
revoke all on platform.ads_slots_watched from erp_admin;

-- The watched account of this platform that is due longest, or no row. It is leased for an hour: of
-- two callers each gets another one, and one whose look died is handed out again. A due instant that
-- lies further ahead than any look sets it (20 hours) comes from a wrong clock and counts as due, or
-- the account would not be looked at until then.
--
-- The time of grace: a tenant that only billing closed could still be brought back by hand, so its
-- slot has no `closed_at` at first (`closed` is false: the job pauses and does not remove). 30 days
-- after the tenant's closing the slot is closed from that same instant.
create function platform_api.ads_watch_next(
  p_platform pg_catalog.text,
  p_now pg_catalog.timestamptz
)
returns table (
  slot_id pg_catalog.uuid,
  external_id pg_catalog.text,
  parent_external_id pg_catalog.text,
  currency pg_catalog.text,
  time_zone pg_catalog.text,
  watch_from pg_catalog.date,
  closed pg_catalog.bool,
  closed_at pg_catalog.timestamptz,
  close_ok_at pg_catalog.timestamptz,
  missing_since pg_catalog.timestamptz,
  cap_minor pg_catalog.int8
)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_id pg_catalog.uuid;
begin
  if p_platform is null or p_now is null then
    raise exception using errcode = 'null_value_not_allowed',
      message = 'ads_watch_next: platform and now are required';
  end if;
  if p_platform not in ('google', 'meta', 'microsoft', 'tiktok', 'linkedin') then
    raise exception using errcode = 'check_violation',
      message = 'ads_watch_next: unknown platform';
  end if;
  select s.id into v_id
    from platform.ads_slots s
    join platform.ads_slots_watched w on w.slot_id = s.id
   where s.platform = p_platform
     and (s.watch_due_at is null or s.watch_due_at <= p_now
       or s.watch_due_at > p_now + '21 hours'::pg_catalog.interval)
   order by s.watch_due_at nulls first, w.since, s.id
   limit 1
     for update of s skip locked;
  if not found then
    return;
  end if;
  update platform.ads_slots s
     set read_at = p_now,
         watch_since = coalesce(s.watch_since, p_now),
         watch_due_at = p_now + '1 hour'::pg_catalog.interval,
         closed_at = coalesce(s.closed_at, case
           when w.tenant_closed_at <= p_now - '30 days'::pg_catalog.interval
           then w.tenant_closed_at end)
    from platform.ads_slots_watched w
   where s.id = v_id and w.slot_id = s.id;
  return query
    select s.id, s.external_id, s.parent_external_id, s.currency, s.time_zone,
           (w.since at time zone coalesce(
             (select z.name from pg_timezone_names z where z.name = s.time_zone), 'UTC'
           ))::pg_catalog.date + 1,
           s.closed_at is not null, s.closed_at, s.close_ok_at, s.missing_since, s.cap_minor
      from platform.ads_slots s
      join platform.ads_slots_watched w on w.slot_id = s.id
     where s.id = v_id;
end
$fn$;

-- What the look at one account saw. A slot that is not watched is not changed, and nothing is
-- answered.
--
-- `p_ok`: figures, list and account came whole; then the days and the number still running are
-- required. Any other reading is a failed one, whatever it did see. `p_new_days`: `{ day: minor
-- units }` spent on days after closing; of each day the greater number stands, so a later reading
-- that says less lowers nothing. A day of 0 is not kept: the object would grow for ever. Of the
-- others the newest 400 are kept, far more than a look reads back; an older day stays in the sum and
-- is not counted again.
-- `p_running` and `p_cap_minor` null: not known this time, what stands is kept. `p_close_ok`: the
-- platform accepted our closing now. The first time counts, unless spending was seen after it: that
-- closing did not hold, so the next one counts. `p_gone`: the platform says there is no such account.
-- The last three fill what is null in the slot, never what stands there.
--
-- The staff task `close_by_hand` of the account: `spending` each time the sum grows; `unread` when
-- readings have failed for more than 48 hours, at most once a day, and not when it was just asked for
-- (an instant far ahead comes from a wrong clock and silences nothing). When the look ends, the open
-- ones about this account end, whichever tenant they name: the slot may have lost its tenant since they
-- were asked for.
create function platform_api.ads_watch_note(
  p_slot_id pg_catalog.uuid,
  p_now pg_catalog.timestamptz,
  p_ok pg_catalog.bool,
  p_new_days pg_catalog.jsonb,
  p_running pg_catalog.int4,
  p_usable pg_catalog.bool,
  p_cap_minor pg_catalog.int8,
  p_close_ok pg_catalog.bool,
  p_gone pg_catalog.bool,
  p_parent_external_id pg_catalog.text,
  p_currency pg_catalog.text,
  p_time_zone pg_catalog.text
)
returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_slot platform.ads_slots;
  v_oldest pg_catalog.text;
  v_days pg_catalog.jsonb;
  v_minor pg_catalog.int8;
  v_new_at pg_catalog.timestamptz;
  v_failed_since pg_catalog.timestamptz;
  v_close_ok_at pg_catalog.timestamptz;
  v_ended pg_catalog.bool;
begin
  if p_slot_id is null or p_now is null or p_ok is null
    or (p_ok and (p_new_days is null or p_running is null))
  then
    raise exception using errcode = 'null_value_not_allowed',
      message = 'ads_watch_note: slot, now and ok are required, of a whole reading days and running';
  end if;
  if jsonb_typeof(p_new_days) <> 'object' then
    raise exception using errcode = 'check_violation',
      message = 'ads_watch_note: the days are no object';
  end if;
  if exists (
    select 1 from jsonb_each(p_new_days) as d(day, minor)
     where d.day !~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'
        or jsonb_typeof(d.minor) <> 'number'
        or d.minor #>> '{}' !~ '^[0-9]{1,15}$'
  ) then
    raise exception using errcode = 'check_violation',
      message = 'ads_watch_note: an entry is no day with whole minor units';
  end if;

  -- Said here and not by the table's checks, whose message holds the whole row, its tenant too.
  if p_running < 0 or p_cap_minor < 0 or p_parent_external_id !~ '^[!-~]{1,100}$'
    or p_currency !~ '^[A-Z]{3}$' or char_length(p_time_zone) not between 1 and 64
  then
    raise exception using errcode = 'check_violation',
      message = 'ads_watch_note: running, cap, parent, currency or zone is none';
  end if;

  -- A slot with an account id never gets another tenant, it can only lose its own: whatever tenant
  -- stands in the row read below is locked here, or there is none.
  perform 1 from platform.tenants t
    where t.id = (select s.tenant_id from platform.ads_slots s where s.id = p_slot_id)
      for key share;
  select s.* into v_slot from platform.ads_slots s where s.id = p_slot_id for update;
  if not exists (select 1 from platform.ads_slots_watched w where w.slot_id = p_slot_id) then
    return;
  end if;

  select min(k.day) into v_oldest
    from jsonb_object_keys(v_slot.new_days) as k(day) having count(*) >= 400;
  select coalesce(jsonb_object_agg(m.day, m.minor) filter (where m.nth <= 400),
                  '{}'::pg_catalog.jsonb),
         v_slot.new_minor + coalesce(sum(m.minor - m.was), 0)::pg_catalog.int8
    into v_days, v_minor
    from (
      select d.day, max(d.minor) as minor, max(d.was) as was,
             row_number() over (order by d.day desc) as nth
        from (
          select o.day, o.minor::pg_catalog.int8 as minor, o.minor::pg_catalog.int8 as was
            from jsonb_each_text(v_slot.new_days) as o(day, minor)
          union all
          select n.day, n.minor::pg_catalog.int8, 0
            from jsonb_each_text(coalesce(p_new_days, '{}'::pg_catalog.jsonb)) as n(day, minor)
           where v_oldest is null or n.day >= v_oldest
        ) as d
       group by d.day
      having max(d.minor) > 0
    ) as m;
  v_new_at := case when v_minor > v_slot.new_minor then p_now else v_slot.new_at end;
  v_failed_since := case when not p_ok then least(v_slot.failed_since, p_now) end;
  v_close_ok_at := case
    when p_close_ok and (v_slot.close_ok_at is null or v_new_at > v_slot.close_ok_at) then p_now
    else v_slot.close_ok_at end;
  v_ended := coalesce(p_gone and v_slot.missing_since <= p_now - '2 days'::pg_catalog.interval, false)
    or coalesce(p_ok and not p_usable and p_running = 0
      and v_close_ok_at <= p_now - '3 days'::pg_catalog.interval
      and (v_new_at is null or v_new_at <= v_close_ok_at), false);

  update platform.ads_slots s
     set read_ok_at = case when p_ok then p_now else s.read_ok_at end,
         failed_since = v_failed_since,
         watch_due_at = p_now + case when p_ok and p_running = 0
           then '20 hours'::pg_catalog.interval else '1 hour'::pg_catalog.interval end,
         new_days = v_days,
         new_minor = v_minor,
         new_at = v_new_at,
         running = coalesce(p_running, s.running),
         cap_minor = coalesce(p_cap_minor, s.cap_minor),
         close_ok_at = v_close_ok_at,
         ended_at = case when v_ended then p_now end,
         parent_external_id = coalesce(s.parent_external_id, p_parent_external_id),
         currency = coalesce(s.currency, p_currency),
         time_zone = coalesce(s.time_zone, p_time_zone)
   where s.id = p_slot_id;

  if v_minor > v_slot.new_minor then
    perform platform_api.ads_task_put(v_slot.platform, v_slot.tenant_id, 'staff', 'close_by_hand',
      jsonb_build_object('why', 'spending'), v_slot.external_id, p_now);
  elsif not v_ended and v_failed_since < p_now - '48 hours'::pg_catalog.interval
    and not exists (
      select 1 from platform.ads_tasks t
       where t.platform = v_slot.platform and t.code = 'close_by_hand'
         and t.subject = v_slot.external_id
         and t.last_at > p_now - '24 hours'::pg_catalog.interval
         and t.last_at < p_now + '24 hours'::pg_catalog.interval
    )
  then
    perform platform_api.ads_task_put(v_slot.platform, v_slot.tenant_id, 'staff', 'close_by_hand',
      jsonb_build_object('why', 'unread'), v_slot.external_id, p_now);
  end if;
  if v_ended then
    update platform.ads_tasks t
       set state = 'done', done_at = p_now
     where t.state = 'open' and t.platform = v_slot.platform and t.code = 'close_by_hand'
       and t.subject = v_slot.external_id;
  end if;
end
$fn$;

-- The tenant's account with this id is closed, for a closing that wrote the tenant's row and stopped
-- before the slot. As after a forced closing the place stays used, for no tenant, so that the tenant
-- can come back. Where the tenant itself was closed before, the account is closed since then: the
-- days in between are read. False, and nothing is written: no such account of this tenant, or it is
-- closed already.
create function platform_api.ads_slot_closed(
  p_platform pg_catalog.text,
  p_tenant_id pg_catalog.uuid,
  p_external_id pg_catalog.text,
  p_now pg_catalog.timestamptz
)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if p_now is null then
    raise exception using errcode = 'null_value_not_allowed',
      message = 'ads_slot_closed: now is required';
  end if;
  update platform.ads_slots s
     set tenant_id = null,
         closed_at = least(p_now, (
           select w.tenant_closed_at from platform.ads_slots_watched w where w.slot_id = s.id))
   where s.platform = p_platform and s.tenant_id = p_tenant_id
     and s.external_id = p_external_id and s.state = 'used' and s.closed_at is null;
  return found;
end
$fn$;

-- What staff's alerts read, for erp_admin only: one row for each watched account. `read_at` is the
-- last try, `read_ok_at` the last whole reading, so `new_minor` 0 means "none seen" and says nothing
-- without a fresh `read_ok_at`. `capped` only where a platform took a cap.
create function platform_api.ads_closed_accounts()
returns table (
  slot_id pg_catalog.uuid,
  platform pg_catalog.text,
  external_id pg_catalog.text,
  tenant_id pg_catalog.uuid,
  currency pg_catalog.text,
  since pg_catalog.timestamptz,
  read_at pg_catalog.timestamptz,
  read_ok_at pg_catalog.timestamptz,
  failed_since pg_catalog.timestamptz,
  new_minor pg_catalog.int8,
  new_at pg_catalog.timestamptz,
  running pg_catalog.int4,
  capped pg_catalog.bool
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select s.id, s.platform, s.external_id, s.tenant_id, s.currency, w.since, s.read_at, s.read_ok_at,
         s.failed_since, s.new_minor, s.new_at, s.running, s.cap_minor is not null
    from platform.ads_slots_watched w
    join platform.ads_slots s on s.id = w.slot_id
   order by w.since, s.id
$fn$;

revoke all on function platform_api.ads_watch_next(pg_catalog.text, pg_catalog.timestamptz)
  from public;
revoke all on function platform_api.ads_watch_note(
  pg_catalog.uuid, pg_catalog.timestamptz, pg_catalog.bool, pg_catalog.jsonb, pg_catalog.int4,
  pg_catalog.bool, pg_catalog.int8, pg_catalog.bool, pg_catalog.bool, pg_catalog.text,
  pg_catalog.text, pg_catalog.text
) from public;
revoke all on function platform_api.ads_slot_closed(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.text, pg_catalog.timestamptz
) from public;
revoke all on function platform_api.ads_closed_accounts() from public;
grant execute on function platform_api.ads_watch_next(pg_catalog.text, pg_catalog.timestamptz)
  to erp_client, erp_admin;
grant execute on function platform_api.ads_watch_note(
  pg_catalog.uuid, pg_catalog.timestamptz, pg_catalog.bool, pg_catalog.jsonb, pg_catalog.int4,
  pg_catalog.bool, pg_catalog.int8, pg_catalog.bool, pg_catalog.bool, pg_catalog.text,
  pg_catalog.text, pg_catalog.text
) to erp_client, erp_admin;
grant execute on function platform_api.ads_slot_closed(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.text, pg_catalog.timestamptz
) to erp_client, erp_admin;
grant execute on function platform_api.ads_closed_accounts() to erp_admin;
