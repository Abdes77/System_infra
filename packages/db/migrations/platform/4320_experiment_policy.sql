-- The brake of the test engine (track TAB3, design part 43), on the platform: the mode and the
-- hard limits of each kind of thing that can be tested, the history of the limits, what a test
-- (or staff without one) put into use, and how often a limit refused an act. Tests are named by
-- id only: no foreign key. erp_client holds no privilege on the four tables and reads two of them
-- through the functions of 4321; erp_admin gets the table verbs through the default privileges of
-- 0001, less those taken away at the end of this file.

-- One row per kind, or per family (`family:<family>`, a mode only). `mode` null: none stored, the
-- family or the default decides. `limits`: code of a limit -> its value. `rev` 0: nobody saved
-- anything yet, a row that only a lock made; it reads like no row.
create table platform.experiment_kinds (
  kind text not null,
  mode text,
  limits jsonb not null default '{}',
  limits_rev int not null default 0,
  confirmed_at timestamptz,
  confirmed_by uuid,
  rev int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (kind),
  constraint experiment_kinds_kind_check check (
    char_length(kind) <= 80 and kind ~ '^[a-z][a-z0-9_.:]*$'
  ),
  constraint experiment_kinds_family_check check (
    kind not like 'family:%'
    or kind in (
      'family:plan', 'family:price', 'family:offer', 'family:text', 'family:site',
      'family:automation'
    )
  ),
  constraint experiment_kinds_mode_check check (mode in ('staff_first', 'ai_applies')),
  constraint experiment_kinds_limits_check check (jsonb_typeof(limits) = 'object'),
  constraint experiment_kinds_limits_size check (octet_length(limits::text) <= 16384),
  constraint experiment_kinds_confirmed_check check (
    (confirmed_at is null) = (confirmed_by is null)
  ),
  constraint experiment_kinds_family_limits_check check (
    kind not like 'family:%'
    or (limits = '{}'::jsonb and limits_rev = 0 and confirmed_at is null and confirmed_by is null)
  )
);

-- Every saved list of limits of a kind, with who saved it and why. Insert only.
create table platform.experiment_limit_history (
  kind text not null,
  limits_rev int not null,
  limits jsonb not null,
  by uuid not null,
  reason text not null,
  at timestamptz not null default now(),
  primary key (kind, limits_rev),
  constraint experiment_limit_history_kind_check check (
    char_length(kind) <= 80 and kind ~ '^[a-z][a-z0-9_.:]*$'
  ),
  constraint experiment_limit_history_limits_check check (jsonb_typeof(limits) = 'object'),
  constraint experiment_limit_history_limits_size check (octet_length(limits::text) <= 16384),
  constraint experiment_limit_history_reason_len check (char_length(reason) between 3 and 500)
);

-- What was put into use, by a test or by staff without one, and its undo. `version`: the key `a`
-- to `d` of a version of a test, else the ref of the thing. `undo_refused_at` without
-- `undone_at`: the last undo was refused at that time, because something else was in use; it
-- stays when a later undo works. A test applies once.
create table platform.experiment_applies (
  id uuid not null,
  test_id uuid,
  kind text not null,
  subject text not null,
  version text not null,
  before jsonb not null,
  after jsonb not null,
  by text not null,
  staff_id uuid,
  reason text not null,
  at timestamptz not null default now(),
  undone_at timestamptz,
  undone_by text,
  undone_staff_id uuid,
  undo_refused_at timestamptz,
  undo_code text,
  undo_reason text,
  primary key (id),
  constraint experiment_applies_kind_check check (
    char_length(kind) <= 80 and kind ~ '^[a-z][a-z0-9_.:]*$'
  ),
  constraint experiment_applies_subject_len check (char_length(subject) between 1 and 200),
  constraint experiment_applies_version_len check (char_length(version) between 1 and 200),
  constraint experiment_applies_before_size check (octet_length(before::text) <= 65536),
  constraint experiment_applies_after_size check (octet_length(after::text) <= 65536),
  constraint experiment_applies_by_check check (by in ('ai', 'kind', 'staff', 'watch')),
  constraint experiment_applies_staff_check check ((by = 'staff') = (staff_id is not null)),
  constraint experiment_applies_reason_len check (char_length(reason) between 1 and 500),
  constraint experiment_applies_undone_check check ((undone_at is null) = (undone_by is null)),
  constraint experiment_applies_undone_by_check check (
    undone_by in ('ai', 'kind', 'staff', 'watch')
  ),
  constraint experiment_applies_undone_staff_check check (
    (undone_by is not distinct from 'staff') = (undone_staff_id is not null)
  ),
  constraint experiment_applies_undo_code_check check (
    (undo_code is not null) = (undone_at is not null or undo_refused_at is not null)
  ),
  constraint experiment_applies_undo_code_len check (char_length(undo_code) between 1 and 80),
  constraint experiment_applies_undo_reason_check check (
    undo_reason is null or undo_code is not null
  ),
  constraint experiment_applies_undo_reason_len check (char_length(undo_reason) between 1 and 500)
);
create unique index experiment_applies_test_idx on platform.experiment_applies (test_id)
  where test_id is not null;
create index experiment_applies_subject_idx
  on platform.experiment_applies (kind, subject, at desc);

-- How often a limit refused an act of a version, per day (UTC). `test_id`: the test; without an
-- open one the tenant's id, and for a thing of the platform the nil uuid. `tenant_id`: the tenant
-- whose act it was, null for a thing of the platform. The platform learns of a tenant's refusals
-- the count and nothing else (Q43.306).
create table platform.experiment_touches (
  kind text not null,
  test_id uuid not null,
  version text not null,
  code text not null,
  day date not null,
  tenant_id uuid,
  count int8 not null,
  last_at timestamptz not null,
  primary key (kind, test_id, version, code, day),
  constraint experiment_touches_kind_check check (
    char_length(kind) <= 80 and kind ~ '^[a-z][a-z0-9_.:]*$'
  ),
  constraint experiment_touches_version_check check (version in ('a', 'b', 'c', 'd')),
  constraint experiment_touches_code_len check (char_length(code) between 1 and 80),
  constraint experiment_touches_count_check check (count >= 1)
);
create index experiment_touches_tenant_idx on platform.experiment_touches (tenant_id)
  where tenant_id is not null;
create index experiment_touches_last_idx on platform.experiment_touches (last_at);

-- The history is insert only; a kind's row and an apply's row are never deleted (whether
-- something was applied, and every undo, hangs on the latter). `experiment_touches` keeps DELETE:
-- the deletion of a tenant removes its rows.
revoke update, delete on platform.experiment_limit_history from erp_admin;
revoke delete on platform.experiment_kinds from erp_admin;
revoke delete on platform.experiment_applies from erp_admin;
