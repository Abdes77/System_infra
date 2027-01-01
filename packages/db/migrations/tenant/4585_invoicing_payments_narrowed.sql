-- What 1520 took from the staff role by its name is taken from whichever role holds the rights of the
-- staff side in this database (track T12H, as 4535, 4580 and 4582 do it for other files). A payment of an
-- invoice is voided, never deleted. Where that role is the one 1520 names, it lacks the right already
-- and nothing changes. Where it is the other, it got it from the default privileges of schema `tenant`
-- when the table was made, so this file takes it. Its number stands behind that file.
do $$
begin
  execute format('revoke delete on tenant.invoicing_payments from %I', staff_reach.staff_role());
end
$$;
