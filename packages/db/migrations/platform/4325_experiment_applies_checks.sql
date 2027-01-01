-- Two sorts of wrong rows that 4320 let into `platform.experiment_applies` (track TAB3, design part
-- 43). Without a test only staff put something into use; what a test put into use is one of its
-- challengers, never `a`, which was in use before.
alter table platform.experiment_applies
  add constraint experiment_applies_test_by_check check (test_id is not null or by = 'staff'),
  add constraint experiment_applies_test_version_check check (
    test_id is null or version in ('b', 'c', 'd')
  );
