// pnpm db:setup: creates the local roles and databases; safe to run again.
import { databases, literal, psql, roles } from './lib.mjs';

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

const existing = psql('select datname from pg_database').split('\n');
for (const db of databases) {
  if (existing.includes(db)) psql(`alter database ${db} owner to erp_migrator`);
  else psql(`create database ${db} owner erp_migrator`);
}

console.log(`db:setup ok: ${Object.keys(roles).length} roles, ${databases.length} databases`);
