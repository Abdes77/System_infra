-- erp:no-transaction
-- The undos that were refused and not made since: staff are warned about each (track TAB3).
create index concurrently if not exists experiment_applies_refused_idx
  on platform.experiment_applies (undo_refused_at)
  where undone_at is null and undo_refused_at is not null;
