-- The books of prepaid advertising money of a deleted tenant stand in the ops store (track TADY):
-- the ledger, the charges and the refunds, each under its own kind (`RETAINED_ON_DELETION`,
-- packages/server-admin/src/lifecycle/retained.ts). Every row there is stays valid.
alter table platform.retained_archives drop constraint retained_archives_kind_check;
alter table platform.retained_archives add constraint retained_archives_kind_check
  check (kind in ('audit', 'documents', 'documentfiles', 'adsfunds', 'adscharges', 'adsrefunds'))
  not valid;
alter table platform.retained_archives validate constraint retained_archives_kind_check;
