-- The brake of the test engine (track TAB3, design part 43), in a tenant: what a test about one of
-- the tenant's own things (or staff without a test) put into use, and its undo. The columns and
-- checks of `platform.experiment_applies` (platform migration 4320), with the tenant first in the
-- key, the unique index and the index. `version`: the key `a` to `d` of a version of a test, else
-- the ref of the thing. `undo_refused_at` without `undone_at`: the last undo was refused at that
-- time, because something else was in use; it stays when a later undo works. A test applies once.
-- Tests are named by id only: no foreign key.
create table tenant.experiment_applies (
  tenant_id uuid not null,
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
  primary key (tenant_id, id),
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
create unique index experiment_applies_test_idx
  on tenant.experiment_applies (tenant_id, test_id)
  where test_id is not null;
create index experiment_applies_subject_idx
  on tenant.experiment_applies (tenant_id, kind, subject, at desc);
select tenant_fn.protect('tenant.experiment_applies');

-- An apply's row is never deleted by an app role: whether something was applied, and every undo,
-- hangs on it. Both roles keep the other three verbs of the default privileges of 0001 (the
-- tenancy contract has erp_admin hold on tenant tables what erp_client holds); the purge of a
-- tenant runs as the owner.
revoke delete on tenant.experiment_applies from erp_client, erp_admin;
grant select, insert, update on tenant.experiment_applies to erp_client, erp_admin;
