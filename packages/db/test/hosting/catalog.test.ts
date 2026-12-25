// Schema `hosting` as migration 3001 leaves it (docs/design/part-30.md 2.4 and 3.2; TS6AS05), read
// from the catalog of every tenant database of the run: the two tables and the two functions and
// nothing else, the forced row-level security of hosting.tenants, no table privilege for an app
// role or PUBLIC, `EXECUTE` on `enter` for exactly erp_client and erp_admin and on `set_state` for
// nobody, each function owned by erp_migrator, security definer, with `pg_temp` last on its path
// and no overload. Nothing is written.
import { describe, expect, it } from 'vitest';
import type { DbTarget } from '../../src/contract.ts';
import { tenantDatabases, withConn } from '../../src/testing.ts';

const PATH = ['pg_catalog', 'hosting', 'pg_temp'];
const TABLE_VERBS = ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'];

const targets: { label: string; target: DbTarget }[] = tenantDatabases().map((d) => ({
  label: `${d.id} (${d.name})`,
  target: d.target,
}));

describe.each(targets)('schema hosting in the tenant database $label', ({ target }) => {
  const read = <T>(text: string, params: unknown[] = []): Promise<T[]> =>
    withConn('migrator', target, (c) => c.query(text, params) as Promise<T[]>);

  it('is owned by erp_migrator and holds exactly the tables settings and tenants', async () => {
    const [schema] = await read<{ owner: string }>(
      `select pg_catalog.pg_get_userbyid(n.nspowner)::text as owner
         from pg_catalog.pg_namespace n where n.nspname = 'hosting'`,
    );
    expect(schema).toEqual({ owner: 'erp_migrator' });
    const relations = await read<{ name: string; kind: string; owner: string }>(
      `select c.relname::text as name, c.relkind::text as kind,
              pg_catalog.pg_get_userbyid(c.relowner)::text as owner
         from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'hosting' and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')
        order by 1`,
    );
    expect(relations).toEqual([
      { name: 'settings', kind: 'r', owner: 'erp_migrator' },
      { name: 'tenants', kind: 'r', owner: 'erp_migrator' },
    ]);
  });

  it('hosting.tenants: key tenant_id, forced row-level security and the one policy tenant_isolation', async () => {
    const [table] = await read<{ rls: boolean; forced: boolean; key: string[] }>(
      `select c.relrowsecurity as rls, c.relforcerowsecurity as forced,
              array(select a.attname::text from pg_catalog.pg_index i
                      join pg_catalog.pg_attribute a
                        on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
                     where i.indrelid = c.oid and i.indisprimary order by a.attnum) as key
         from pg_catalog.pg_class c where c.oid = 'hosting.tenants'::regclass`,
    );
    expect(table).toEqual({ rls: true, forced: true, key: ['tenant_id'] });
    const policies = await read<{ name: string; cmd: string; roles: string[]; using: string }>(
      `select p.polname::text as name, p.polcmd::text as cmd,
              array(select case when r = 0 then 'public' else pg_catalog.pg_get_userbyid(r)::text end
                      from pg_catalog.unnest(p.polroles) r) as roles,
              pg_catalog.pg_get_expr(p.polqual, p.polrelid) as using
         from pg_catalog.pg_policy p where p.polrelid = 'hosting.tenants'::regclass`,
    );
    expect(policies.map(({ name, cmd, roles }) => ({ name, cmd, roles }))).toEqual([
      { name: 'tenant_isolation', cmd: '*', roles: ['public'] },
    ]);
    expect(policies[0]?.using).toContain("current_setting('app.tenant_id'::text, true)");
  });

  it('no table or column privilege on either table for erp_client, erp_admin or PUBLIC', async () => {
    const held = await read<{ who: string; tbl: string; verb: string }>(
      `select w.who, t.tbl, v.verb
         from pg_catalog.unnest(array['erp_client', 'erp_admin', 'public']) w(who),
              pg_catalog.unnest(array['hosting.settings', 'hosting.tenants']) t(tbl),
              pg_catalog.unnest($1::text[]) v(verb)
        where pg_catalog.has_table_privilege(w.who, t.tbl, v.verb)
           or pg_catalog.has_any_column_privilege(w.who, t.tbl,
                case when v.verb in ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES')
                     then v.verb else 'SELECT' end)
        order by 1, 2, 3`,
      [TABLE_VERBS],
    );
    expect(held).toEqual([]);
    const acl = await read<{ grantee: string }>(
      `select distinct case when a.grantee = 0 then 'public'
                            else pg_catalog.pg_get_userbyid(a.grantee)::text end as grantee
         from pg_catalog.pg_class c
         join pg_catalog.pg_namespace n on n.oid = c.relnamespace,
              pg_catalog.aclexplode(coalesce(c.relacl, pg_catalog.acldefault('r', c.relowner))) a
        where n.nspname = 'hosting'
        order by 1`,
    );
    expect(acl).toEqual([{ grantee: 'erp_migrator' }]);
  });

  it('USAGE on the schema for erp_client and erp_admin, CREATE for neither, nothing for PUBLIC', async () => {
    const [row] = await read<Record<string, boolean>>(
      `select pg_catalog.has_schema_privilege('erp_client', 'hosting', 'USAGE') as client_usage,
              pg_catalog.has_schema_privilege('erp_admin', 'hosting', 'USAGE') as admin_usage,
              pg_catalog.has_schema_privilege('erp_client', 'hosting', 'CREATE') as client_create,
              pg_catalog.has_schema_privilege('erp_admin', 'hosting', 'CREATE') as admin_create,
              pg_catalog.has_schema_privilege('public', 'hosting', 'USAGE') as public_usage`,
    );
    expect(row).toEqual({
      client_usage: true,
      admin_usage: true,
      client_create: false,
      admin_create: false,
      public_usage: false,
    });
  });

  it('exactly the functions enter and set_state: no overload, owner erp_migrator, definer, pg_temp last', async () => {
    const functions = await read<{
      name: string;
      args: string;
      result: string;
      owner: string;
      definer: boolean;
      config: string[] | null;
    }>(
      `select p.proname::text as name,
              pg_catalog.pg_get_function_identity_arguments(p.oid) as args,
              pg_catalog.format_type(p.prorettype, null) as result,
              pg_catalog.pg_get_userbyid(p.proowner)::text as owner,
              p.prosecdef as definer, p.proconfig::text[] as config
         from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'hosting'
        order by 1, 2`,
    );
    const path = (config: string[] | null): string[] =>
      (config ?? [])
        .filter((c) => c.startsWith('search_path='))
        .flatMap((c) => c.slice('search_path='.length).split(','))
        .map((s) => s.trim());
    expect(functions.map((f) => ({ ...f, config: path(f.config) }))).toEqual([
      {
        name: 'enter',
        args: 'p_tenant_id uuid, p_database_id text, p_write boolean',
        result: 'void',
        owner: 'erp_migrator',
        definer: true,
        config: PATH,
      },
      {
        name: 'set_state',
        args: 'p_tenant_id uuid, p_state text, p_moved_to text',
        result: 'void',
        owner: 'erp_migrator',
        definer: true,
        config: PATH,
      },
    ]);
  });

  it('EXECUTE on enter for exactly erp_client, erp_admin and erp_ops, on set_state for no app role nor PUBLIC', async () => {
    const rows = await read<{ name: string; executors: string[]; public: boolean }>(
      `select p.proname::text as name,
              array(select r.rolname::text from pg_catalog.pg_roles r
                     where r.rolname like 'erp\\_%' and r.oid <> p.proowner
                       and pg_catalog.has_function_privilege(r.oid, p.oid, 'EXECUTE')
                     order by 1) as executors,
              pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE') as public
         from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'hosting'
        order by 1`,
    );
    expect(rows).toEqual([
      { name: 'enter', executors: ['erp_admin', 'erp_client', 'erp_ops'], public: false },
      { name: 'set_state', executors: [], public: false },
    ]);
  });
});
