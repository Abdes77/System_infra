// Frozen contract test: docs/contracts/tenancy.md §1 (R29, R30, R33, R34). Lists the real
// privileges of `erp_client` from the catalog of every database and compares them with
// client-role.allow.json plus ../client-role.extras.json (an entry is "VERB, VERB on object").
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { DbTarget } from '../../src/contract.ts';
import { tenantDatabases, withConn } from '../../src/testing.ts';
import { DENIED } from './support.ts';

const load = (file: string): string[] =>
  (JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8')) as string[]).flatMap((e) => {
    const [verbs = '', object = ''] = e.split(' on ');
    return verbs.split(',').map((v) => `${v.trim()} on ${object.trim()}`);
  });
const listed = load('./client-role.allow.json');
const extras = load('../client-role.extras.json');
const verbsOn = (privileges: string[], object: string): string =>
  [...new Set(privileges.filter((p) => p.endsWith(` on ${object}`)).map((p) => p.split(' ')[0]))]
    .sort()
    .join();

// Everything granted to erp_client or to PUBLIC outside the system schemas, defaults included:
// on schemas, on tables, views and sequences, on single columns, on functions (by name).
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
   where c.relkind in ('r', 'p', 'v', 'm', 'f', 'S') and a.grantee = any(me.ids)
  union select a.privilege_type || ' on ' || ns.name || '.' || c.relname || '.' || t.attname
    from me, pg_attribute t join pg_class c on c.oid = t.attrelid
         join ns on ns.oid = c.relnamespace, aclexplode(t.attacl) a
   where a.grantee = any(me.ids)
  union select a.privilege_type || ' on ' || ns.name || '.' || p.proname
    from me, pg_proc p join ns on ns.oid = p.pronamespace,
         aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
   where a.grantee = any(me.ids)`;
const ROLE = `
  select r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication
           or has_database_privilege(r.oid, current_database(), 'CREATE') as powerful,
         (select count(*)::int from pg_auth_members m where m.member = r.oid) as member_of,
         (select count(*)::int from pg_class c where c.relowner = r.oid)
           + (select count(*)::int from pg_proc p where p.proowner = r.oid)
           + (select count(*)::int from pg_namespace n where n.nspowner = r.oid) as owned
    from pg_roles r where r.rolname = current_user`;

const NEVER: [string, RegExp][] = [
  ['TRUNCATE, REFERENCES, TRIGGER or CREATE', /^(TRUNCATE|REFERENCES|TRIGGER|CREATE) on /],
  [
    'anything in platform, staff, tenant_fn or meta (R30)',
    / (platform|staff|tenant_fn|meta)(\.|$)/,
  ],
  ['DELETE on user, organization or subscription (R34)', /^DELETE on auth\.(user|org.*|subs.*)$/],
  ['UPDATE or DELETE on config_versions', /^(UPDATE|DELETE) on tenant\.config_versions$/],
  ['more than SELECT and INSERT on audit_log', /^(?!(INSERT|SELECT) ).* on tenant\.audit_log$/],
  ['EXECUTE on signup_create_staff', / on platform_api\.signup_create_staff$/],
  ['a privilege on a single column', / on \w+\.\w+\.\w+$/],
  [
    'any privilege on a table of schema auth, or on the schema (§1.3, F-01)',
    / on (auth\.|schema auth$)/,
  ],
];
// Each list runs in one transaction as erp_client; its last statement must be refused.
const REFUSED: string[][] = [
  ['create table tenant.contract_probe (id int)'],
  ['create table public.contract_probe (id int)'],
  ['create schema contract_probe'],
  [`create function public.contract_probe() returns int language sql as 'select 1'`],
  ['alter table tenant.audit_log disable row level security'],
  ['alter table tenant.audit_log no force row level security'],
  ['drop policy tenant_isolation on tenant.audit_log'],
  ['create policy contract_probe on tenant.files using (true)'],
  ['set local row_security = off', 'select count(*) from tenant.files'],
  ['truncate tenant.files'],
  ['set role erp_migrator'],
  [`select tenant_fn.purge_tenant('00000000-0000-7000-8000-000000000000')`],
];
// The same, in the platform database: the sign-in tables are reached only through the keyed
// platform_api.auth_* functions (§1.3, F-01).
const REFUSED_ON_PLATFORM: string[][] = [
  ['select 1 from auth."user"'],
  ['select 1 from auth.session'],
  ['select 1 from auth.member'],
];

describe('the database role erp_client', () => {
  const targets: DbTarget[] = ['platform'];
  const actual: string[] = [];
  beforeAll(async () => {
    targets.push(...tenantDatabases().map((d) => d.target));
    for (const target of targets) {
      const rows = await withConn('migrator', target, (c) => c.query(PRIVILEGES));
      actual.push(...rows.map((r) => String(r.privilege)));
    }
  });

  it('holds nothing beyond client-role.allow.json plus client-role.extras.json (§1.2, R30)', () => {
    const allowed = new Set([...listed, ...extras]);
    expect([...new Set(actual)].filter((p) => !allowed.has(p)).sort()).toEqual([]);
  });

  it('holds exactly the listed verbs on each auth table and on audit_log (§1.3, §1.4, R33, R34)', () => {
    const tables = new Set(
      actual.map((p) => p.split(' on ')[1] ?? '').filter((o) => /^auth\./.test(o)),
    );
    const differing = [...tables, 'tenant.audit_log']
      .map((t) => `${t}: has ${verbsOn(actual, t)}, the contract says ${verbsOn(listed, t)}`)
      .filter((line) => !/: has (.*), the contract says \1$/.test(line));
    expect(differing).toEqual([]);
    expect(verbsOn(actual, 'tenant.audit_log')).toBe('INSERT,SELECT');
  });

  it.each(NEVER)('never holds %s, whatever the extras say (§1.5)', (_what, pattern) => {
    expect([...actual, ...listed, ...extras].filter((p) => pattern.test(p))).toEqual([]);
  });

  it('has no special attribute, is a member of no role and owns nothing (§1.1)', async () => {
    for (const target of targets) {
      const rows = await withConn('client', target, (c) => c.query(ROLE));
      expect(rows, target).toEqual([{ powerful: false, member_of: 0, owned: 0 }]);
    }
  });

  it.each(REFUSED)('is refused: %s (§1.6, R29)', async (...statements) => {
    for (const db of tenantDatabases()) {
      const code = await withConn('client', db.target, async (c) => {
        await c.query('begin');
        for (const s of statements.slice(0, -1)) await c.query(s);
        const last = c.query(statements.at(-1) ?? '');
        return last.then(
          () => 'accepted',
          (e: { code?: string }) => e.code,
        );
      });
      expect(code, db.id).toBe(DENIED);
    }
  });

  it.each(REFUSED_ON_PLATFORM)(
    'is refused in the platform database: %s (§1.3, F-01)',
    async (...statements) => {
      const code = await withConn('client', 'platform', async (c) => {
        await c.query('begin');
        for (const s of statements.slice(0, -1)) await c.query(s);
        const last = c.query(statements.at(-1) ?? '');
        return last.then(
          () => 'accepted',
          (e: { code?: string }) => e.code,
        );
      });
      expect(code).toBe(DENIED);
    },
  );
});
