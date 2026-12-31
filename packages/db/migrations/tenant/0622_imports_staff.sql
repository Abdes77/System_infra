-- Repair F4 of the chain F review (docs/DECISIONS.md, 25 December 2026): an import started in a
-- support session keeps the staff member's id, so the job `records.import` writes its rows with
-- it, as the import inside the request does. Null: no support session (every row before this
-- file, and every scheduled import). A value of the platform's staff table, read by nothing but
-- the job that builds the actor of its writes; no index, no default, nothing to fill.
alter table tenant.imports add column if not exists started_by_staff uuid;
