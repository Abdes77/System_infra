-- Scheduled imports (docs/design/part-09.md §3.4): one row per import of a connector's answer that
-- runs on a schedule, as the person `owner_user_id`. `connection_pin` is the state of the
-- connection that person agreed to; `outbox_id` is the queued firing; `manual_from` and
-- `manual_count` are the hour of `runNow` and its count. No foreign key: a removed connection is
-- judged when the schedule fires. An import says which schedule started it and by which field it
-- matches (both null for an import of a file).
create table tenant.import_schedules (
  tenant_id uuid not null,
  id uuid not null,
  name text not null
    constraint import_schedules_name_check check (char_length(name) between 1 and 100),
  connection_id uuid not null,
  connection_pin text not null
    constraint import_schedules_connection_pin_check
      check (char_length(connection_pin) between 1 and 64),
  operation text not null,
  input jsonb not null default '{}'
    constraint import_schedules_input_check
      check (jsonb_typeof(input) = 'object' and octet_length(input::text) <= 16384),
  rows jsonb not null
    constraint import_schedules_rows_check check (jsonb_typeof(rows) = 'object'),
  mapping jsonb not null
    constraint import_schedules_mapping_check
      check (
        case
          when jsonb_typeof(mapping) = 'array' then jsonb_array_length(mapping) between 1 and 100
          else false
        end
      ),
  type_id uuid not null,
  match_field_id uuid,
  schedule jsonb not null
    constraint import_schedules_schedule_check check (jsonb_typeof(schedule) = 'object'),
  owner_user_id uuid not null,
  status text not null default 'active'
    constraint import_schedules_status_check check (status in ('active','paused')),
  next_at timestamptz,
  outbox_id uuid,
  last_fired_at timestamptz,
  last_import_id uuid,
  last_code text
    constraint import_schedules_last_code_check check (char_length(last_code) <= 64),
  manual_from timestamptz,
  manual_count int not null default 0,
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id)
);
select tenant_fn.protect('tenant.import_schedules');

-- Nullable without a default: the build that runs during the upgrade inserts without them.
alter table tenant.imports add column schedule_id uuid, add column match_field_id uuid;
