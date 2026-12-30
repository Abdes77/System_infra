// pnpm db:setup: creates the local roles and databases and sets the server up as a throw-away one
// (throwaway.mjs); safe to run again.
import { databases, literal, psql, roles, superuser } from './lib.mjs';
import { applySettings } from './throwaway.mjs';

// First: what follows then no longer waits for the disk either.
const said = applySettings();
if (said !== null) console.log(`db:setup: ${said}`);

for (const [name, password] of Object.entries(roles)) {
  psql(`
    do $$ begin
      if not exists (select from pg_roles where rolname = ${literal(name)}) then
        create role ${name} login;
      end if;
    end $$;
    alter role ${name} with login nosuperuser nobypassrls nocreaterole nocreatedb noreplication
      password ${literal(password)};
  `);
}

psql(`
  do $$ begin
    if not exists (select from pg_roles where rolname = ${literal(superuser.name)}) then
      create role ${superuser.name} login superuser;
    end if;
  end $$;
  alter role ${superuser.name} with login superuser password ${literal(superuser.password)};
`);

// A tenant move writes on its target in replica mode and slows down when the source is busy, which
// only a member of pg_read_all_stats sees of other roles (docs/design/part-30.md 2.19).
// `tools/db/ensure.mjs` checks both.
psql('grant set on parameter session_replication_role to erp_migrator');
psql('grant pg_read_all_stats to erp_migrator');

const existing = psql('select datname from pg_database').split('\n');
for (const db of databases) {
  if (existing.includes(db)) psql(`alter database ${db} owner to erp_migrator`);
  else psql(`create database ${db} owner erp_migrator`);
}

console.log(`db:setup ok: ${Object.keys(roles).length + 1} roles, ${databases.length} databases`);
