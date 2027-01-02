-- The servers' statements on this database are no longer compiled before they run (`jit`; track TOF3,
-- autobuild/archive/TOF3/reports/TOF3JIT.md). PostgreSQL compiles a statement that it expects to be expensive, and
-- where it expects wrongly (a hundred thousand rows where there is one) the compiling took one to three
-- seconds, while rows were locked. The record store has switched it off for its reads since K3.
--
-- A setting of the database, not of the roles: the migrator may not change another role, only what it
-- owns. So a login role that is added later has it too. The migrator keeps what it has now.
-- A session takes it up when it connects. A setting of a session or a transaction still wins.
--
-- Where the role that runs this file does not own the database (a hosted database whose owner is the
-- host's own role) the file only warns and succeeds; the owner then runs the statement once
-- (docs/HUMAN_TODO.md, item 3.1), and again after a restore into a new database.
-- The file can run twice.
do $$
declare
  db constant name := pg_catalog.current_database();
begin
  execute pg_catalog.format('alter role %I in database %I set jit from current', current_user, db);
  if (select pg_catalog.pg_has_role(current_user, d.datdba, 'USAGE')
        from pg_catalog.pg_database d where d.datname = db) then
    execute pg_catalog.format('alter database %I set jit = off', db);
  else
    raise warning 'jit stays as it is: % does not own the database %', current_user, db;
  end if;
end
$$;
