-- What 4105 took from the staff role by its name is taken from whichever role holds the rights of the
-- staff side in this database (track T12H, as 4535 does it for the files before). The ledger of the
-- advertising money is insert only. Where that role is the one 4105 names, it lacks these rights already
-- and nothing changes. Where it is the other, it got them from the default privileges of schema `tenant`
-- when the table was made, so this file takes them. Its number stands behind that file.
do $$
begin
  execute format(
    'revoke update, delete on tenant.ads_funds from %I',
    staff_reach.staff_role());
end
$$;
