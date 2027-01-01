-- What 4322 took from the staff role by its name is taken from whichever role holds the rights of the
-- staff side in this database (track T12H, as 4535, 4580, 4582 and 4585 do it for other files). The row of an
-- apply is never deleted by an app role: whether something was applied, and every undo, hangs on it. Where
-- that role is the one 4322 names, it lacks the right already and nothing changes. Where it is the
-- other, it got it from the default privileges of schema `tenant` when the table was made, so this file
-- takes it. Its number stands behind that file.
do $$
begin
  execute format('revoke delete on tenant.experiment_applies from %I', staff_reach.staff_role());
end
$$;
