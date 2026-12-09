-- Takes the right to create temporary objects (TEMP) on this database away from PUBLIC (track
-- TSEC1, QSEC1.5; docs/contracts/tenancy.md §1.1). No app role creates a temporary table, type
-- or function (the search of TSEC1S05, docs/DECISIONS.md); the attack of this track starts with
-- a temporary type, which 0090 made harmless: this is the second lock.
--
-- The same is revoked from every existing role named erp_... other than the one running this
-- file, read from pg_roles: no role is named that may not exist yet. Nothing is granted.
-- Where the role running this file does not own the database (a hosted database whose owner is
-- the host's own role), PostgreSQL only warns that no privilege could be revoked and the file
-- still succeeds; the owner then runs the statement once (docs/HUMAN_TODO.md, item 3.1).
-- The file can run twice: a revoke of a privilege not held changes nothing.
do $$
declare
  r record;
begin
  execute pg_catalog.format('revoke temporary on database %I from public',
    pg_catalog.current_database());
  for r in
    select rolname from pg_catalog.pg_roles
    where rolname like 'erp\_%' and rolname <> current_user
    order by rolname
  loop
    execute pg_catalog.format('revoke temporary on database %I from %I',
      pg_catalog.current_database(), r.rolname);
  end loop;
end
$$;
