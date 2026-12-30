-- The reports (PDF) of checklists that are not locked (track TPREP1, step S11): each is of the person
-- who asked for it, for some days. The one of a locked checklist is `checklists.report_file_id`.
-- Rows of their own and not tenant.print_outputs: that table asks for a page, shows its rows in the
-- list of prints and lets their file be attached to a record, where it would outlive an erasure.
-- No title and no record in the row, and no answer. `checklist_version` is the number the checklist
-- had when the report was asked for: one that has changed since is made anew. It is not called
-- `version`, which a restore raises (see 5006).
-- The app adds, changes and deletes rows; the lock of a checklist does not concern this table.
create table tenant.checklist_reports (
  tenant_id uuid not null,
  id uuid not null,
  checklist_id uuid not null,
  checklist_version int not null,
  user_id uuid not null,
  perm_version int not null,
  lang text not null,
  state text not null default 'making',
  error text,
  file_id uuid,
  size bigint,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  expires_at timestamptz not null,
  primary key (tenant_id, id),
  constraint checklist_reports_checklist_fkey
    foreign key (tenant_id, checklist_id) references tenant.checklists (tenant_id, id),
  constraint checklist_reports_checklist_version_min check (checklist_version >= 1),
  constraint checklist_reports_lang_len check (char_length(lang) between 1 and 35),
  constraint checklist_reports_state_check check (state in ('making', 'done', 'failed')),
  constraint checklist_reports_error_len check (char_length(error) <= 60),
  constraint checklist_reports_size_min check (size >= 0)
);
create index checklist_reports_checklist_idx on tenant.checklist_reports (tenant_id, checklist_id);
create index checklist_reports_expiry_idx on tenant.checklist_reports (tenant_id, expires_at);
select tenant_fn.protect('tenant.checklist_reports');
