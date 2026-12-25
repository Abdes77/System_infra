// The role of the monthly import (`erp_finder_import`, migration 3902; docs/contracts/tenancy.md
// 1.10) for the tests: a session that really signed in as it, and everything it may do on a database.
import postgres from 'postgres';
import type { SqlRunner } from '../src/contract.ts';
import { commandEnv, loadDbEnv } from '../src/env.ts';

const ROLE = 'erp_finder_import';
/** As in `tools/db/lib.mjs`: it protects only a development machine. */
const PASSWORD = 'erp_finder_import_local';

/** `fn` on one connection of the import, by default to the platform database of the run. */
export async function asImport<T>(
  fn: (c: SqlRunner) => Promise<T>,
  database = loadDbEnv('migrator', commandEnv(undefined)).platformUrl,
): Promise<T> {
  const url = new URL(database);
  url.username = ROLE;
  url.password = PASSWORD;
  const sql = postgres(url.toString(), { max: 1, onnotice: () => {} });
  try {
    return await fn({
      query: async (text, params = []) =>
        [...(await sql.unsafe(text, params as never[]))] as never[],
    });
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/** All `IMPORT_RIGHTS` finds on a platform database: the list of the contract, 1.10. */
export const EXPECTED_RIGHTS = [
  'CONNECT on database',
  'EXECUTE on platform_api.finder_catalogue_clean',
  'EXECUTE on platform_api.finder_catalogue_put',
  'EXECUTE on platform_api.finder_database_id',
  'SELECT on platform.finder_catalogues',
  'SELECT on platform.finder_removals.place_id',
  'SELECT on platform.finder_removals.record_id',
  'SELECT on platform.finder_removals.source',
  'USAGE on schema platform',
  'USAGE on schema platform_api',
  // PostgreSQL's own, through PUBLIC, as for every role: it may not create there.
  'USAGE on schema public',
];

/**
 * Whatever a role can do outside the schemas of PostgreSQL itself, from any source (a grant, PUBLIC, a
 * membership, a default privilege), and what is granted to it by name anywhere. The parameter is the
 * role's name. The scratch queue schemas of other tests are left out.
 */
const RIGHTS = `
  with me as (select oid as id from pg_roles where rolname = $1::text),
       ns as (select oid as id, nspname::text as name from pg_namespace
               where nspname !~ '^(pg_|information_schema$)' and nspname !~ '^pgboss_t_'),
       rel as (select c.oid as id, ns.name || '.' || c.relname as name, c.relkind as kind
                 from pg_class c join ns on ns.id = c.relnamespace)
  select v || ' on database' as held
    from me, unnest(array['CONNECT', 'CREATE', 'TEMP']) v
   where has_database_privilege(me.id, current_database(), v)
  union select v || ' on schema ' || ns.name
    from me, ns, unnest(array['USAGE', 'CREATE']) v
   where has_schema_privilege(me.id, ns.id, v)
  union select v || ' on ' || rel.name
    from me, rel, unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES',
                               'TRIGGER']) v
   where rel.kind in ('r', 'p', 'v', 'm', 'f') and has_table_privilege(me.id, rel.id, v)
  union select v || ' on ' || rel.name
    from me, rel, unnest(array['USAGE', 'SELECT', 'UPDATE']) v
   where rel.kind = 'S' and has_sequence_privilege(me.id, rel.id, v)
  union select v || ' on ' || rel.name || '.' || t.attname
    from me, rel join pg_attribute t on t.attrelid = rel.id and t.attnum > 0 and not t.attisdropped,
         unnest(array['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) v
   where rel.kind in ('r', 'p', 'v', 'm', 'f')
     and has_column_privilege(me.id, rel.id, t.attnum, v)
     and not has_table_privilege(me.id, rel.id, v)
  union select 'EXECUTE on ' || ns.name || '.' || p.proname
    from me, pg_proc p join ns on ns.id = p.pronamespace
   where has_function_privilege(me.id, p.oid, 'EXECUTE')
  union select 'member of ' || m.roleid::regrole::text
    from me, pg_auth_members m where m.member = me.id
  union select 'default ' || a.privilege_type || ' on ' || d.defaclobjtype::text
    from me, pg_default_acl d, aclexplode(d.defaclacl) a where a.grantee in (me.id, 0)
  union select 'named in ' || s.classid::regclass::text || ' ' || s.objid
    from me, pg_shdepend s
   where s.refobjid = me.id and s.refclassid = 'pg_authid'::regclass
     and s.dbid in (0, (select oid from pg_database where datname = current_database()))
     -- Of these kinds everything held is listed above.
     and not (s.deptype = 'a'
              and s.classid in ('pg_class'::regclass, 'pg_proc'::regclass,
                                'pg_namespace'::regclass)
              and (s.classid, s.objid) in (
                select 'pg_class'::regclass::oid, rel.id from rel
                union all select 'pg_namespace'::regclass::oid, ns.id from ns
                union all select 'pg_proc'::regclass::oid, p.oid
                  from pg_proc p join ns on ns.id = p.pronamespace))
  order by 1`;

export const rightsOf = async (c: SqlRunner, role = ROLE): Promise<string[]> =>
  (await c.query(RIGHTS, [role])).map(({ held }) => String(held)).sort();
