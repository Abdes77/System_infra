-- What 3810, 4301 and 4305 took from the staff role by its name is taken from whichever role holds the
-- rights of the staff side in this database (track T12H, as 4535 and 4580 do it for other files). The
-- events of a test are insert only, a test is never deleted, and the stage of a restore is reached
-- through its functions alone, which run as their owner. Where that role is the one those files name, it
-- lacks these rights already and nothing changes. Where it is the other, it got them from the default
-- privileges of schema `tenant` when the tables were made, so this file takes them. With them the rule of
-- the restore functions (4581) answered `replace` for the two tables of the tests; without them it
-- answers `refuse` there as in every other database. Its number stands behind the three files.
do $$
begin
  execute format(
    'revoke update, delete on tenant.experiment_events from %I',
    staff_reach.staff_role());
  execute format('revoke delete on tenant.experiments from %I', staff_reach.staff_role());
  execute format('revoke all on tenant.restore_stage from %I', staff_reach.staff_role());
end
$$;
