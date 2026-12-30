-- The stock ledger of a deleted tenant stands in the ops store (`RETAINED_ON_DELETION` of
-- `packages/server-admin/src/lifecycle/retained.ts`; track T16C): `stockledger` are the rows of
-- `tenant.rt_stock_entry` as JSON lines. The other kinds are those of `4172`; every row there is stays
-- valid. The number is outside the track's block on purpose: each of these migrations writes the whole
-- list, so this one has to come after `4172` in a new database too.
alter table platform.retained_archives drop constraint retained_archives_kind_check;
alter table platform.retained_archives add constraint retained_archives_kind_check
  check (kind in ('audit', 'documents', 'documentfiles', 'adsfunds', 'adscharges', 'adsrefunds',
                  'stockledger'))
  not valid;
alter table platform.retained_archives validate constraint retained_archives_kind_check;
