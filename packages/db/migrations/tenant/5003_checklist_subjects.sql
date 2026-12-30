-- The records a checklist hangs on (docs/design/part-50.md section 4, track TPREP1): at most ten,
-- which the code counts. Who may read one of them may read the checklist. The key answers "the
-- checklists of a record", the index "the records of a checklist". A record is named by type and id
-- and has no foreign key, as with comments: what hangs on it outlives its removal for 30 days.
-- The lock of a checklist does not concern this table: `lockChecklist` itself attaches a record.
create table tenant.checklist_subjects (
  tenant_id uuid not null,
  type_id uuid not null,
  record_id uuid not null,
  checklist_id uuid not null,
  attached_at timestamptz not null default now(),
  attached_by uuid,
  primary key (tenant_id, type_id, record_id, checklist_id),
  constraint checklist_subjects_checklist_fkey
    foreign key (tenant_id, checklist_id) references tenant.checklists (tenant_id, id)
);
create index checklist_subjects_checklist_idx on tenant.checklist_subjects (tenant_id, checklist_id);
select tenant_fn.protect('tenant.checklist_subjects');
