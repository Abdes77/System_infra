-- What each version of an automation did (track TSI1, docs/design/part-44.md section 6,
-- autobuild/archive/TSI1/steps/TSI1-contract.md C): one row per case unit, version and trial. `unit` is the id
-- the automation gives its case (a page, a conversation); the row holds ids, codes, counts and
-- figures, never a text or personal data. `number` is a version of `platform.automation_versions`
-- (another database, so no foreign key); what the base of a process does (number 0) is never
-- recorded.
-- Outside a trial `trial_id` is the zero id and `arm` is null. In a trial `arm` says on which side
-- the unit was drawn: one row per side, so a tenant that moves from old to new has two rows, with
-- different numbers. `stage` and `share` are those the unit was drawn with.
-- `quiet`: the reasons of quiet endings, each once. `figures`: per figure key `{ "value": number or
-- null, "at": time, "raw"?: number }`; a figure that is there is finished, null means finished
-- without a value. Its size check is a backstop. `last_run` is the run that wrote last. Every write
-- sets `updated_at`: the daily job finds by it the days whose totals it computes again.
create table tenant.automation_units (
  tenant_id uuid not null,
  key text not null,
  unit text not null,
  number int not null,
  trial_id uuid not null default '00000000-0000-0000-0000-000000000000',
  arm text,
  stage smallint not null default 0,
  share smallint,
  began_at timestamptz not null default now(),
  runs int not null default 0,
  failures int not null default 0,
  touches int not null default 0,
  mosts int not null default 0,
  quiet text[] not null default '{}',
  tokens bigint not null default 0,
  figures jsonb not null default '{}',
  last_run uuid,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, key, unit, number, trial_id),
  constraint automation_units_key_check check (char_length(key) between 1 and 60),
  constraint automation_units_unit_check check (char_length(unit) between 1 and 120),
  constraint automation_units_number_check check (number >= 1),
  constraint automation_units_arm_check check (arm in ('new', 'old')),
  constraint automation_units_arm_trial_check check (
    arm is null or trial_id <> '00000000-0000-0000-0000-000000000000'
  ),
  constraint automation_units_stage_check check (stage between 0 and 4),
  constraint automation_units_share_check check (share between 0 and 100),
  constraint automation_units_counts_check check (
    runs >= 0 and failures >= 0 and touches >= 0 and mosts >= 0 and tokens >= 0
  ),
  constraint automation_units_quiet_check check (cardinality(quiet) <= 2),
  constraint automation_units_figures_check check (jsonb_typeof(figures) = 'object'),
  constraint automation_units_figures_size check (octet_length(figures::text) <= 4096)
);
create unique index automation_units_arm_key on tenant.automation_units
  (tenant_id, key, trial_id, unit, arm) where arm is not null;
-- The rows of one UTC day of one key; the rows written lately.
create index automation_units_began_idx on tenant.automation_units (tenant_id, key, began_at);
create index automation_units_updated_idx on tenant.automation_units (tenant_id, key, updated_at);
-- Retention: the old rows of every key, also of an automation that no longer exists.
create index automation_units_old_idx on tenant.automation_units (tenant_id, began_at);
select tenant_fn.protect('tenant.automation_units');
