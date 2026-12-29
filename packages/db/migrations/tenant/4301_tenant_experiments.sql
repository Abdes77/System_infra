-- Tests with real visitors, companies or cases (track TAB1, docs/design/part-43.md): the tests about
-- a tenant's own things. The same three tables as in schema `platform` (4300), with `tenant_id`
-- first in every key and index; a unit has no `user_id`. Both app roles hold the four verbs of the
-- default privileges of 0001, except UPDATE and DELETE on the events. No foreign key: a unit and
-- an event name their test by id only.

-- `versions`, `stages` and `goals` are lists of the shapes in packages/experiments/src/types.ts.
-- A draft's shares are stage 1 of `stages`; the start sets its `from`.
create table tenant.experiments (
  tenant_id uuid not null,
  id uuid not null,
  key text,
  kind text not null,
  subject text not null,
  name text not null,
  delivery text not null,
  watched_by text not null,
  state text not null,
  versions jsonb not null,
  stages jsonb not null,
  goals jsonb not null,
  forecast jsonb,
  min_days int not null,
  max_days int not null,
  limits_rev int,
  waived text[] not null default '{}',
  waived_by uuid,
  waived_rev int,
  winner text,
  outcome text,
  outcome_code text,
  origin text not null,
  staff_id uuid,
  started_at timestamptz,
  intake_until timestamptz,
  watch_from timestamptz,
  watched_until timestamptz,
  ended_at timestamptz,
  rev int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint experiments_key_key unique (tenant_id, key),
  constraint experiments_key_len check (char_length(key) <= 120),
  constraint experiments_kind_check check (kind ~ '^[a-z][a-z0-9_.:]*$'),
  constraint experiments_kind_len check (char_length(kind) <= 80),
  constraint experiments_subject_len check (char_length(subject) between 1 and 200),
  constraint experiments_name_len check (char_length(name) between 1 and 200),
  constraint experiments_delivery_check check (delivery in ('drawn', 'outside')),
  constraint experiments_watched_by_check check (watched_by in ('engine', 'kind')),
  constraint experiments_state_check check (
    state in ('draft', 'running', 'waits', 'watching', 'ended')
  ),
  constraint experiments_versions_check check (
    case jsonb_typeof(versions)
      when 'array' then jsonb_array_length(versions) between 2 and 4
        and not jsonb_path_exists(versions, 'strict $[*] ? (@.type() != "object")')
      else false
    end
  ),
  constraint experiments_stages_check check (
    case jsonb_typeof(stages)
      when 'array' then jsonb_array_length(stages) >= 1
        and not jsonb_path_exists(stages, 'strict $[*] ? (@.type() != "object")')
      else false
    end
  ),
  constraint experiments_goals_check check (
    case jsonb_typeof(goals)
      when 'array' then jsonb_array_length(goals) between 1 and 4
        and not jsonb_path_exists(goals, 'strict $[*] ? (@.type() != "object")')
      else false
    end
  ),
  constraint experiments_days_check check (min_days >= 1 and max_days >= min_days),
  constraint experiments_waived_len check (octet_length(waived::text) <= 4096),
  constraint experiments_winner_check check (winner in ('a', 'b', 'c', 'd')),
  constraint experiments_outcome_check check (
    outcome in (
      'applied', 'returned', 'no_better', 'no_difference', 'undecided', 'broken', 'declined',
      'stopped'
    )
  ),
  constraint experiments_outcome_code_len check (char_length(outcome_code) <= 80),
  constraint experiments_origin_check check (origin in ('ai', 'staff', 'kind')),
  constraint experiments_draft_check check ((state = 'draft') = (started_at is null)),
  constraint experiments_intake_check check ((intake_until is null) = (started_at is null)),
  constraint experiments_ended_at_check check ((state = 'ended') = (ended_at is not null)),
  constraint experiments_ended_outcome_check check ((state = 'ended') = (outcome is not null))
);
-- One open test per subject.
create unique index experiments_open_idx on tenant.experiments (tenant_id, kind, subject)
  where state in ('running', 'waits', 'watching');
create index experiments_list_idx on tenant.experiments (tenant_id, created_at desc, id desc);
create index experiments_ended_idx on tenant.experiments (tenant_id, ended_at) where ended_at is not null;
select tenant_fn.protect('tenant.experiments');

-- Who keeps which version. `goals_done`: how many goals, in the order of their `afterHours`, are
-- read; `due_at`: when the next one is.
create table tenant.experiment_units (
  tenant_id uuid not null,
  test_id uuid not null,
  unit text not null,
  version text not null,
  stage int not null,
  share int not null,
  counted boolean not null default true,
  seen_at timestamptz not null,
  goals_done int not null default 0,
  due_at timestamptz,
  primary key (tenant_id, test_id, unit),
  constraint experiment_units_unit_len check (char_length(unit) between 1 and 120),
  constraint experiment_units_version_check check (version in ('a', 'b', 'c', 'd')),
  constraint experiment_units_stage_check check (stage >= 1),
  constraint experiment_units_share_check check (share between 0 and 10000),
  constraint experiment_units_goals_done_check check (goals_done >= 0)
);
create index experiment_units_due_idx on tenant.experiment_units (tenant_id, test_id, due_at)
  where due_at is not null;
select tenant_fn.protect('tenant.experiment_units');

-- What happened to a test, in codes and numbers. Rows are only added.
create table tenant.experiment_events (
  tenant_id uuid not null,
  id uuid not null,
  test_id uuid not null,
  event text not null,
  detail jsonb not null default '{}'::jsonb,
  origin text not null,
  staff_id uuid,
  at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint experiment_events_event_check check (event ~ '^[a-z_]+$'),
  constraint experiment_events_event_len check (char_length(event) <= 40),
  constraint experiment_events_detail_check check (jsonb_typeof(detail) = 'object'),
  constraint experiment_events_detail_len check (octet_length(detail::text) <= 4096),
  constraint experiment_events_origin_check check (origin in ('ai', 'staff', 'kind', 'watch'))
);
create index experiment_events_test_idx on tenant.experiment_events (tenant_id, test_id, at, id);
select tenant_fn.protect('tenant.experiment_events');
revoke update, delete on tenant.experiment_events from erp_client, erp_admin;

-- After the start nobody changes what is being tested, the owner of the table included. Of a
-- version only `droppedAt` and `dropCode` may change; versions are compared by their place, so
-- none is added, taken away or moved.
create function tenant_fn.experiments_guard() returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, pg_temp
as $fn$
begin
  if old.started_at is null then
    return new;
  end if;
  if new.kind is distinct from old.kind
    or new.subject is distinct from old.subject
    or new.goals is distinct from old.goals
    or new.key is distinct from old.key
    or new.started_at is distinct from old.started_at
    or (
      select jsonb_agg(
               case jsonb_typeof(v.item)
                 when 'object' then v.item - 'droppedAt' - 'dropCode'
                 else v.item
               end
               order by v.place)
        from jsonb_array_elements(
               case jsonb_typeof(new.versions) when 'array' then new.versions end
             ) with ordinality v(item, place)
    ) is distinct from (
      select jsonb_agg(
               case jsonb_typeof(v.item)
                 when 'object' then v.item - 'droppedAt' - 'dropCode'
                 else v.item
               end
               order by v.place)
        from jsonb_array_elements(
               case jsonb_typeof(old.versions) when 'array' then old.versions end
             ) with ordinality v(item, place)
    )
  then
    raise exception 'test % has started: what it tests cannot be changed', old.id
      using errcode = 'restrict_violation';
  end if;
  return new;
end
$fn$;
create trigger experiments_guard before update on tenant.experiments
  for each row execute function tenant_fn.experiments_guard();

-- An event is never changed. Only the owner of the table deletes one: `tenant_fn.purge_tenant`
-- runs as the owner and removes a deleted tenant's rows. Moving an event to another tenant is
-- refused with the code that row-level security gives for it (docs/contracts/tenancy.md 2.4): this
-- trigger runs before that check.
create function tenant_fn.experiment_events_guard() returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, pg_temp
as $fn$
begin
  if tg_op = 'UPDATE' then
    if new.tenant_id is distinct from old.tenant_id then
      raise exception 'event % of a test cannot be moved to another tenant', old.id
        using errcode = 'insufficient_privilege';
    end if;
  end if;
  if tg_op = 'DELETE' and exists (
    select 1 from pg_catalog.pg_class c
     where c.oid = tg_relid and pg_get_userbyid(c.relowner) = current_user
  ) then
    return old;
  end if;
  raise exception 'event % of a test is a record: events are only added', old.id
    using errcode = 'restrict_violation';
end
$fn$;
create trigger experiment_events_guard before update or delete on tenant.experiment_events
  for each row execute function tenant_fn.experiment_events_guard();
