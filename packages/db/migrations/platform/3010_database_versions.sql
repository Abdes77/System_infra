-- What each registered tenant database has (track TS6B, docs/design/part-30.md 2.9 and 3.3): the
-- count of its applied tenant migrations, the name of the last one and a SHA-256 over the sorted
-- `<name>:<checksum>` lines (`filesDigest` of packages/db/src/migrate.ts). `pnpm db:migrate --all`
-- and `--database <id>` write a database's row after its files; nothing else writes here. The staff
-- page reads it: erp_admin keeps `select` from the default privileges of 0001 and loses the rest.
create table platform.database_versions (
  database_id text primary key references platform.databases (id),
  applied int not null,
  latest text not null,
  files_sha256 text not null,
  migrated_at timestamptz not null default now()
);
revoke insert, update, delete, truncate on platform.database_versions from erp_admin;
