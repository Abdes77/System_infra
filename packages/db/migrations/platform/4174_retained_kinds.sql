-- The chart of accounts of a deleted tenant stands in the ops store beside its posted journal entries
-- (docs/REQUIREMENTS.md section 9; track T18L, step T18LS08c): `ledgeraccounts` are the accounts as JSON
-- lines. This is the full list of kinds: files are applied by number, and 4172 of track TADY replaces the
-- list with its own, so this one stands after it, not in the block of part 18 (docs/DECISIONS.md, "T18L
-- merge of main 4"). Every row there is stays valid and the release before goes on working.
alter table platform.retained_archives drop constraint retained_archives_kind_check;
alter table platform.retained_archives add constraint retained_archives_kind_check
  check (kind in ('audit', 'documents', 'documentfiles', 'adsfunds', 'adscharges', 'adsrefunds',
                  'ledgeraccounts'))
  not valid;
alter table platform.retained_archives validate constraint retained_archives_kind_check;
