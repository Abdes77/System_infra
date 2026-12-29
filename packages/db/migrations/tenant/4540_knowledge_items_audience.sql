-- Who may know a fact, and when it was read (track TWS5, docs/design/part-45.md, Q45.501).
-- `audience`: `public` facts may be told to anyone (every fact that exists is used in replies to
-- leads today), `internal` facts only to members. `taken_at` is when the source of a fact was
-- read; null for a fact a person wrote. App code that does not know the columns goes on writing:
-- its rows get `public` and null. A constant default rewrites nothing.
-- The origins gain `file`, `public` (a public page) and `answer` (answered by the business).
-- Both checks are `not valid`: every new row is checked, no old row is read, so the lock of this
-- file is held for a moment only. 4543 validates them in a transaction of its own.
alter table tenant.knowledge_items
  add column audience text not null default 'public',
  add column taken_at timestamptz;
alter table tenant.knowledge_items add constraint knowledge_items_audience_check
  check (audience in ('public', 'internal')) not valid;
alter table tenant.knowledge_items drop constraint knowledge_items_origin_check;
alter table tenant.knowledge_items add constraint knowledge_items_origin_check
  check (origin in ('manual', 'website', 'import', 'file', 'public', 'answer')) not valid;
