-- The default records layout of a new database (docs/design/part-02.md section 3, track T02B,
-- step T02BS04): `split` when the old table `tenant.records` never held a row, else it stays
-- `legacy` and the online step moves each tenant (T02BS07). `0250` held this back until the record
-- store served both layouts. The migrator cannot count rows (forced row-level security hides
-- them), so the size of the table decides: a table that ever held a row has pages, even after its
-- rows were deleted, and keeps the database `legacy`.
update storage.defaults
   set value = 'split', updated_at = now()
 where key = 'records'
   and value = 'legacy'
   and pg_relation_size('tenant.records') = 0;
