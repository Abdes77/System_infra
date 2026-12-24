-- An alert a person closed is not opened again by the same condition (track TUI08, step TUI08S12d;
-- `resolveAlertByHand` in packages/server-admin/src/fleet/alerts.ts). Additive; it replaces no
-- function of 5980 or 5981.
--
-- The payment events open `billing_unattached` (5980) and `billing_unprovisioned` (5981) each time
-- they meet the condition. Staff close such an alert once they refunded in Stripe, and the alert is
-- then marked with the param `resolvedBy` = `staff`; one that ended by itself has no mark and opens
-- again as before. The trigger drops the insert while the last alert of the same key and subject was
-- closed by a person and says the same `reason`; another reason opens a new one. An open alert is
-- brought up to date as before. `billing_duplicate_open` (5980) needs nothing: it opens none after a
-- trace that says `cancelled`, the only state of it that is closed by hand.
--
-- The last alert is read under its row lock: an insert at the moment a person closes it waits for
-- that, and then sees it closed.

create function platform.billing_alert_settled() returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_settled pg_catalog.bool;
begin
  select a.resolved_at is not null
         and (a.params ->> 'resolvedBy') is not distinct from 'staff'
         and (a.params ->> 'reason') is not distinct from (new.params ->> 'reason')
         and a.subject_id is not distinct from new.subject_id
    into v_settled
    from platform.alerts a
   where a.key = new.key and a.rule = new.rule
   order by a.first_seen_at desc
   limit 1
     for update;
  if v_settled then
    return null;
  end if;
  return new;
end;
$fn$;

create trigger alerts_billing_settled
  before insert on platform.alerts
  for each row when (new.rule in ('billing_unattached', 'billing_unprovisioned'))
  execute function platform.billing_alert_settled();

revoke all on function platform.billing_alert_settled() from public;
