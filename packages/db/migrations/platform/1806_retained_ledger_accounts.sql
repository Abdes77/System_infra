-- The chart of accounts of a deleted tenant stands in the ops store beside its posted journal entries
-- (docs/REQUIREMENTS.md section 9; track T18L, step T18LS08c): `ledgeraccounts` are the accounts as JSON
-- lines. The kinds of 1517 stay, so every row there is stays valid and the release before goes on working.
alter table platform.retained_archives drop constraint retained_archives_kind_check;
alter table platform.retained_archives add constraint retained_archives_kind_check
  check (kind in ('audit', 'documents', 'documentfiles', 'ledgeraccounts')) not valid;
alter table platform.retained_archives validate constraint retained_archives_kind_check;
