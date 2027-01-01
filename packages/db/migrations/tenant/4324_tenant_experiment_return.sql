-- The same mark as in schema `platform` (4323), for a tenant's own tests: the code of the limit for
-- which the winner that is watched has to go back. Null: nothing asks for it.
alter table tenant.experiments
  add column return_wanted text,
  add constraint experiments_return_wanted_len check (char_length(return_wanted) between 1 and 80);
