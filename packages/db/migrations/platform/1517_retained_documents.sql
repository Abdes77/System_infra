-- The posted financial documents of a deleted tenant stand in the ops store (docs/REQUIREMENTS.md
-- section 9; track T15D, step S5a): `documents` are the documents as JSON lines, `documentfiles`
-- their stored files in tar bundles. Every row there is stays valid.
alter table platform.retained_archives drop constraint retained_archives_kind_check;
alter table platform.retained_archives add constraint retained_archives_kind_check
  check (kind in ('audit', 'documents', 'documentfiles')) not valid;
alter table platform.retained_archives validate constraint retained_archives_kind_check;

-- From when the years of a file count, where that is not the end of its period: the law counts them
-- from the end of the financial year. Null means `period_to`.
alter table platform.retained_archives add column counted_from timestamptz;
