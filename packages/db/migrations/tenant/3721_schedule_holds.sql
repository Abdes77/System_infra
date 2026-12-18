-- Meeting scheduling (track TSCH, design part 37 M3 and 3, Q37.32 as changed by the plan review):
-- the hold of each booking record (`booking_id`, of type `type_id`) on its span of time. Overlaps
-- are refused in code under a row lock on `tenant.schedule_settings` (TSCHS05), not by an
-- exclusion constraint: no extension is created (docs/DECISIONS.md, "TSCH (plan, review round 1;
-- changes Q37.35)"). `external_id` is the Calendly invitee's URI; `command_id` makes a repeated
-- booking call find its first hold, also for a system write without `created_by`.
create table tenant.schedule_holds (
  tenant_id uuid not null,
  booking_id uuid not null,
  type_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  state text not null,
  source text not null,
  external_id text,
  calendar_event_id text,
  command_id uuid,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, booking_id),
  constraint schedule_holds_span_check check (ends_at > starts_at),
  constraint schedule_holds_state_check check (state in ('held', 'confirmed', 'cancelled')),
  constraint schedule_holds_source_check check (source in ('manual', 'ai', 'calendly')),
  constraint schedule_holds_external_id_len check (char_length(external_id) <= 500),
  constraint schedule_holds_calendar_event_id_len check (char_length(calendar_event_id) <= 500)
);
create unique index schedule_holds_external_idx on tenant.schedule_holds (tenant_id, external_id)
  where external_id is not null;
create unique index schedule_holds_command_idx
  on tenant.schedule_holds (tenant_id, created_by, command_id) nulls not distinct
  where command_id is not null;
create index schedule_holds_span_idx on tenant.schedule_holds (tenant_id, starts_at, ends_at)
  where state <> 'cancelled';
create index schedule_holds_state_idx on tenant.schedule_holds (tenant_id, state, created_at);
select tenant_fn.protect('tenant.schedule_holds');
