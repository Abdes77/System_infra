-- The payments of a deleted tenant's invoices stand in the ops store (part 15, Q15.61; track T15I), under a
-- kind of their own (`RETAINED_ON_DELETION`, packages/server-admin/src/lifecycle/retained.ts). The check is
-- set anew with every kind there is; every row there is stays valid.
alter table platform.retained_archives drop constraint retained_archives_kind_check;
alter table platform.retained_archives add constraint retained_archives_kind_check
  check (kind in ('audit', 'documents', 'documentfiles', 'adsfunds', 'adscharges', 'adsrefunds',
                  'payments'))
  not valid;
alter table platform.retained_archives validate constraint retained_archives_kind_check;
