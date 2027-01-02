-- What 4610 took from the staff role by its name is taken from whichever role holds the rights of the
-- staff side in this database (track T12H, as 4535, 4580, 4582, 4585 and 4587 do it for other files). Staff
-- get nothing of a turn of the assistant, not even to read it: it holds what a user typed, before it is
-- part of a conversation. Where that role is the one 4610 names, it holds nothing already and nothing
-- changes. Where it is the other, it got all four verbs from the default privileges of schema `tenant` when
-- the table was made, so this file takes them.
--
-- The numbers of this track (4580 to 4599) all run before 4610, where the table does not exist yet. So
-- this is the last number of that file's block, which runs behind it.
do $$
begin
  execute format('revoke all on tenant.assistant_turns from %I', staff_reach.staff_role());
end
$$;
