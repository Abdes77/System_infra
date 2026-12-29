-- A fixed date staff gave belongs to one debt (track TUI08, step TUI08S07b, server repair). Additive;
-- no function of an earlier migration changes.
--
-- `grace_until` and `shut_until` of `tenant_overrides` win over the day counts (`billing_state`, 0641).
-- Nothing ever cleared them, so the next failed payment, months later, met a date in the past: read-only
-- or shut at once, without the grace period every debt has (docs/REQUIREMENTS.md, section 9).
--
-- 1. The clock of the overdue payment (`past_due_since`) stops: both dates of that customer are cleared,
--    also those to come. It starts: the dates that lie before the start of this debt are cleared (not
--    those before now: the event of a failed payment can come late). A date after the start was given in
--    advance and counts. A clock that keeps running, and a payment when nothing was owed, change nothing.
--    `grace_days`, `shut_days`, the policy and the reason always stay.
--    Triggers, as `tenant_billing_clock_written` (5981), in the statement that writes the clock, so that
--    every writer passes them: `billing_set_past_due` (an old server), `billing_clock_save` (the events;
--    it calls the former, once it was decided that the event counts) and a statement by hand.
-- 2. The same is done once for the dates that are stored: those before the start of the debt that runs,
--    or, when none runs, those that have passed.
-- 3. One date stays, at a start of the clock and in the clean-up, when it has passed: the shut date of a
--    trial that ended without a payment (a clock that stops was paid: it clears that one too). It
--    says until when that customer reads (rule 3 of `billing_state`); without it a closed trial would open
--    again. A trial that still runs loses such a date: it would close at its end, without the policy's
--    read-only days.
-- 4. The clean-up undoes no decision staff made about the debt that runs; `staff_audit` tells them.
--    A date from before the start of the debt was still given while it ran when `overrides.setGrace` wrote
--    it: that takes dates in the past, and the billing tab of the releases before sent it ("shut since
--    last week", "20 days less"; `overrides.setStage` refuses them). It stays until the debt is settled.
--    So does an older lock date when staff gave a shut date during this debt, by either: `billing_state`
--    shuts nobody before the lock date, so without it a customer they shut would be open again. And so
--    does a shut date that had passed when it was given to a trial that still runs (no read-only days).
--
-- Locks: the row of `tenant_billing`, then that of `tenant_overrides`, the order of `trials.extend` and of
-- the deletion of a customer. The write of the clock may take the lock of the AI meter before this trigger
-- runs (0670), so `billing_clock_save` (5981) takes both rows before it writes; `overrides.setStage` takes the second alone. The updates of the trigger name
-- no date in their condition: so they wait for a change of staff that is not committed yet, and see the
-- date it brings. They add no row for a customer without one: the lock on `tenants` that needs would come
-- after `tenant_billing`, against `trials.extend`.
-- The function is no definer, by the rule for schema `platform` (CF-1): the functions above run as
-- `erp_migrator`, and the staff role may read and write these tables itself.
--
-- The file may run again; it then finds only dates that have passed since.

create or replace function platform.billing_clock_turned() returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_trial_unpaid pg_catalog.bool;
begin
  if new.past_due_since is null then
    update platform.tenant_overrides o
       set grace_until = null, shut_until = null
     where o.tenant_id = new.tenant_id;
    return null;
  end if;
  v_trial_unpaid := coalesce(new.trial_ends_at <= now(), false) and not exists (
    select 1 from auth.subscription s
     where s.reference_id = new.tenant_id
       and s.status not in ('incomplete', 'incomplete_expired', 'paused'));
  update platform.tenant_overrides o
     set grace_until = case when o.grace_until < new.past_due_since then null
                            else o.grace_until end,
         shut_until = case when o.shut_until < new.past_due_since and not v_trial_unpaid then null
                           else o.shut_until end
   where o.tenant_id = new.tenant_id;
  return null;
end;
$fn$;

revoke all on function platform.billing_clock_turned() from public;

create or replace trigger tenant_billing_clock_turned
  after update of past_due_since on platform.tenant_billing
  for each row when ((old.past_due_since is null) <> (new.past_due_since is null))
  execute function platform.billing_clock_turned();

create or replace trigger tenant_billing_clock_begun
  after insert on platform.tenant_billing
  for each row when (new.past_due_since is not null)
  execute function platform.billing_clock_turned();

update platform.tenant_overrides o
   set grace_until = null
 where o.grace_until < coalesce(
         (select b.past_due_since from platform.tenant_billing b where b.tenant_id = o.tenant_id),
         now())
   and not exists (select 1 from platform.staff_audit a, platform.tenant_billing b
                    where b.tenant_id = o.tenant_id
                      and a.action in ('overrides.setGrace', 'overrides.setStage')
                      and lower(a.target) = 'tenant:' || b.tenant_id
                      and (a.detail -> 'input' ->> 'graceUntil' is not null
                           or (a.detail -> 'input' ->> 'shutUntil' is not null
                               and o.shut_until is not null))
                      and a.at >= b.past_due_since);

update platform.tenant_overrides o
   set shut_until = null
 where o.shut_until < coalesce(
         (select b.past_due_since from platform.tenant_billing b where b.tenant_id = o.tenant_id),
         now())
   and not exists (select 1 from platform.tenant_billing b
                    where b.tenant_id = o.tenant_id
                      and b.trial_ends_at <= now()
                      and not exists (
                        select 1 from auth.subscription s
                         where s.reference_id = b.tenant_id
                           and s.status not in ('incomplete', 'incomplete_expired', 'paused')))
   and not exists (select 1 from platform.staff_audit a, platform.tenant_billing b
                    where b.tenant_id = o.tenant_id
                      and a.action = 'overrides.setGrace'
                      and lower(a.target) = 'tenant:' || b.tenant_id
                      and a.detail -> 'input' ->> 'shutUntil' is not null
                      and a.at >= coalesce(b.past_due_since,
                                           case when b.trial_ends_at > now() then o.shut_until end));
