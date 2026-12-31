-- Why a complete checklist was opened again (autobuild/SPEC.md Q50.109, track TPREP1): one row per
-- reopening, with the reason the person typed, so that nothing anybody typed is lost. The audit log
-- holds the fact without the reason.
-- Rows are only added and go with their checklist, so neither app role may update one; the guard of
-- 5004 takes no row for a locked checklist and lets one go only with the mark of a removal.
-- The number the checklist had after it is `checklist_version`, never `version`: a restore raises every
-- whole-number column `version` outside a primary key (see 5006).
create table tenant.checklist_reopenings (
  tenant_id uuid not null,
  id uuid not null,
  checklist_id uuid not null,
  checklist_version int not null,
  reason text not null,
  reopened_by uuid not null,
  reopened_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint checklist_reopenings_checklist_fkey
    foreign key (tenant_id, checklist_id) references tenant.checklists (tenant_id, id),
  constraint checklist_reopenings_checklist_version_min check (checklist_version >= 1),
  constraint checklist_reopenings_reason_len check (char_length(reason) between 1 and 500)
);
create index checklist_reopenings_checklist_idx
  on tenant.checklist_reopenings (tenant_id, checklist_id, checklist_version);
select tenant_fn.protect('tenant.checklist_reopenings');
revoke update on tenant.checklist_reopenings from erp_client, erp_admin;
create trigger checklist_reopenings_guard
  before insert or update or delete on tenant.checklist_reopenings
  for each row execute function tenant_fn.checklist_part_guard();
