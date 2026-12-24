-- The two checks of `platform.experiment_applies` (4325), in a tenant (track TAB3, design part 43).
-- Without a test only staff put something into use; what a test put into use is one of its
-- challengers, never `a`, which was in use before. No index: who reads the table names a kind and
-- subject, or a test.
alter table tenant.experiment_applies
  add constraint experiment_applies_test_by_check check (test_id is not null or by = 'staff'),
  add constraint experiment_applies_test_version_check check (
    test_id is null or version in ('b', 'c', 'd')
  );
