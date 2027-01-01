-- erp:no-transaction
-- The list of all that was put into use, newest first, page by page (track TAB3).
create index concurrently if not exists experiment_applies_list_idx
  on platform.experiment_applies (at desc, id desc);
