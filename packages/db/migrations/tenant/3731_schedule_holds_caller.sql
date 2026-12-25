-- Meeting scheduling (track TSCH2, design part 37 M3, Q37.51 and Q37.58): for whom the system
-- booked. `caller_kind` and `caller_key` are both null (a member's own, a user's or a Calendly
-- booking; `created_by` names the user) or both set: `inbox_lead` with the lead's record id, or
-- `website_visitor` with the lower-case hex SHA-256 of the visitor's token. The checks allow only
-- these two forms, so no name, address or raw token fits.
-- `calendar_error_code` is the code of a write to the outside calendar that failed for good: the
-- hold then leaves the job's selection. The event's id is the existing `calendar_event_id`.
-- Additive: the columns are new and nullable, so every existing row keeps its meaning. The index
-- on the caller is 3733.
alter table tenant.schedule_holds
  add column caller_kind text,
  add column caller_key text,
  add column calendar_error_code text,
  add constraint schedule_holds_caller_pair_check
    check ((caller_kind is null) = (caller_key is null)),
  add constraint schedule_holds_caller_kind_check
    check (caller_kind in ('inbox_lead', 'website_visitor')),
  add constraint schedule_holds_caller_key_check check (case caller_kind
    when 'inbox_lead'
      then caller_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    when 'website_visitor' then caller_key ~ '^[0-9a-f]{64}$'
  end),
  add constraint schedule_holds_calendar_error_code_check
    check (calendar_error_code ~ '^[a-z0-9_]{1,64}$');
