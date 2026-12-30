// The privileges of `erp_client` as the contract lists them (packages/db/test/contract/
// client-role.allow.json plus packages/db/test/client-role.extras.json) and as the catalog has
// them, in the format of those files: one "VERB on object" per privilege.
import { readFileSync } from 'node:fs';
import { tenantDatabases, withConn } from '@erp/db/testing';
import { OWN_TABLES, RUN_TABLE } from './own-tables.ts';

const single = (entries: string[]): string[] =>
  entries.flatMap((e) => {
    const [verbs = '', object = ''] = e.split(' on ');
    return verbs.split(',').map((v) => `${v.trim()} on ${object.trim()}`);
  });
const load = (file: string): string[] =>
  single(JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8')) as string[]);

/** Every privilege the contract grants `erp_client`, extras included. */
export const listedPrivileges = (): string[] => [
  ...load('../../../db/test/contract/client-role.allow.json'),
  ...load('../../../db/test/client-role.extras.json'),
  // The generated table of a run of `pnpm test:moved`: the rights of every record table.
  ...(RUN_TABLE === null ? [] : single([`SELECT, INSERT, UPDATE, DELETE on tenant.${RUN_TABLE}`])),
];

// Everything granted to erp_client or to PUBLIC outside the system schemas, defaults included:
// on schemas, on tables, views and sequences, on single columns, on functions (by name). The same
// reading as the frozen client-role test.
const PRIVILEGES = `
  with me as (select array[0::oid, oid] as ids from pg_roles where rolname = 'erp_client'),
       ns as (select oid, nspname::text as name from pg_namespace
               where nspname !~ '^(pg_catalog|information_schema|pg_toast|pg_temp)')
  select a.privilege_type || ' on schema ' || ns.name as privilege
    from me, ns join pg_namespace n on n.oid = ns.oid,
         aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) a
   where a.grantee = any(me.ids)
  union select a.privilege_type || ' on ' || ns.name || '.' || c.relname
    from me, pg_class c join ns on ns.oid = c.relnamespace,
         aclexplode(coalesce(c.relacl, acldefault(
           (case c.relkind when 'S' then 'S' else 'r' end)::"char", c.relowner))) a
   where c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')${OWN_TABLES} and a.grantee = any(me.ids)
  union select a.privilege_type || ' on ' || ns.name || '.' || c.relname || '.' || t.attname
    from me, pg_attribute t join pg_class c on c.oid = t.attrelid
         join ns on ns.oid = c.relnamespace, aclexplode(t.attacl) a
   where a.grantee = any(me.ids)
  union select a.privilege_type || ' on ' || ns.name || '.' || p.proname
    from me, pg_proc p join ns on ns.oid = p.pronamespace,
         aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
   where a.grantee = any(me.ids)`;

/** Every privilege `erp_client` really holds, over the platform and every tenant database. */
export async function realPrivileges(): Promise<string[]> {
  const out = new Set<string>();
  for (const target of ['platform' as const, ...tenantDatabases().map((d) => d.target)]) {
    const rows = await withConn('migrator', target, (c) => c.query(PRIVILEGES));
    for (const r of rows) out.add(String(r.privilege));
  }
  return [...out].sort();
}
