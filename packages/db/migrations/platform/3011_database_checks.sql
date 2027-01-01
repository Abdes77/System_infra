-- Which tenant databases passed the gate of the registry (security review of track TS6B, findings
-- F2, F3, F17; step TS6BS14). The gate (`setDatabase`, packages/db/src/registry-write.ts) logs in to
-- the database and opens sealed credentials, which only the owner's commands can. A row here is what
-- a passed gate leaves behind, so that staff can close such a database and open it again, and no
-- other: `databases.update` asks for it, and so does `platform.databases_service_guard` (3012).
--
-- Written in the update that opens the database. It ends when another `client`, `admin` or `migrator`
-- credential is stored (`setCredential`) and when the database is set to `preparing` or `retired`
-- (`platform.databases_state_guard`, 3012). erp_admin keeps `select` from the default privileges of
-- 0001 and loses the rest, as on `platform.database_versions`: what it could write proves nothing.
create table platform.database_checks (
  database_id text primary key references platform.databases (id) on delete cascade,
  checked_at timestamptz not null default now()
);
revoke insert, update, delete, truncate on platform.database_checks from erp_admin;

-- The databases in use today, `main` among them, are taken as checked, or staff could not close one
-- and open it again. Of a `disabled` one nobody knows: `pnpm db:databases set --state active` looks
-- at it. The times are copied to a standby as they are: this is an insert, not a default made there.
insert into platform.database_checks (database_id)
select id from platform.databases where state in ('active', 'draining');
