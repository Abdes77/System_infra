-- The rest of the second security review of track TS7B (finding TS7B-F6; step TS6BS13b). 3111, 3113
-- and 3114 fix the region of an id, but a row could still be inserted by hand under an id that
-- differs from another one only in case, in another region, and the code takes both for one
-- database (`tenantUrlOf`, `platform_api.database_region`). Every id has the form the commands ask
-- for (`DATABASE_ID`, packages/db/src/hosts/index.ts): lower-case letters, digits, underscores.
--
-- `not valid`: a row that exists is not read here, so none stops a release. Every insert and every
-- later update of any column is checked, an update of an old row that breaks the rule too.
alter table platform.databases
  add constraint databases_id_check check (id ~ '^[a-z][a-z0-9_]{0,30}$') not valid;
