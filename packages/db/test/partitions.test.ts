// T02BS02: the parts of the split tables (docs/design/part-02.md 2.13, 2.14, section 5; tenancy.md
// §2.2). Every relation of schema `tenant_part` is one of 32 hash parts of `tenant.records_v2` or
// `tenant.record_index_v2`, protected like a tenant table, and no app role holds anything there.
// Runs in every tenant database of the run (`pnpm test:split` has two).
import { describe, expect, it } from 'vitest';
import { newId } from '../src/id.ts';
import { purgeTenant, tenantDatabases, withConn } from '../src/testing.ts';
import { countOrCode, DENIED, inTenant } from './contract/support.ts';

const DBS = tenantDatabases();
const PARENTS = ['records_v2', 'record_index_v2'];
const POLICY = `tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid`;
const plain = (sql: unknown): string =>
  String(sql)
    .toLowerCase()
    .replace(/::text|[\s()]/g, '');
const pad = (n: number): string => String(n).padStart(2, '0');
const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);

type Part = {
  name: string;
  kind: string;
  parent: string | null;
  bound: string | null;
  secured: boolean;
  policies: string;
};
const PARTS = `
  select c.relname::text as name, c.relkind::text as kind, pc.relname::text as parent,
         pg_get_expr(c.relpartbound, c.oid) as bound,
         c.relrowsecurity and c.relforcerowsecurity as secured,
         coalesce((select json_agg(json_build_object(
                     'name', p.polname, 'cmd', p.polcmd, 'permissive', p.polpermissive,
                     'roles', p.polroles::oid[]::text,
                     'using', pg_get_expr(p.polqual, p.polrelid),
                     'check', pg_get_expr(p.polwithcheck, p.polrelid)))
                     from pg_policy p where p.polrelid = c.oid), '[]'::json)::text as policies
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    left join pg_inherits i on i.inhrelid = c.oid
    left join pg_class pc on pc.oid = i.inhparent
    left join pg_namespace pn on pn.oid = pc.relnamespace
   where n.nspname = 'tenant_part' and c.relkind <> 'i'
   order by c.relname`;

describe.each(DBS)('schema tenant_part in tenant database $id', ({ target }) => {
  const catalog = <T>(text: string, params: unknown[] = []) =>
    withConn('migrator', target, (c) => c.query(text, params) as Promise<T[]>);

  it('holds only parts of tenant.records_v2 and tenant.record_index_v2, 32 of each, remainders 0 to 31 of modulus 32', async () => {
    const rels = await catalog<Part>(PARTS);
    // Indexes of the parts are relations too: all of them are indexes (relkind i, left out above);
    // every other relation is a table that is a partition of one of the two parents.
    expect(rels.every((r) => r.kind === 'r' && PARENTS.includes(String(r.parent)))).toBe(true);
    const parentSchema = await catalog<{ child: string; schema: string }>(
      `select c.relname::text as child, pn.nspname::text as schema
         from pg_inherits i join pg_class c on c.oid = i.inhrelid
         join pg_namespace n on n.oid = c.relnamespace
         join pg_class pc on pc.oid = i.inhparent join pg_namespace pn on pn.oid = pc.relnamespace
        where n.nspname = 'tenant_part' and c.relkind = 'r'`,
    );
    expect(parentSchema).toHaveLength(64);
    expect(new Set(parentSchema.map((r) => r.schema))).toEqual(new Set(['tenant']));
    for (const parent of PARENTS) {
      const mine = rels.filter((r) => r.parent === parent);
      expect(
        mine.map((r) => [r.name, r.bound]),
        parent,
      ).toEqual(
        range(32).map((n) => [
          `${parent}_p${pad(n)}`,
          `FOR VALUES WITH (modulus 32, remainder ${n})`,
        ]),
      );
    }
    const strategy = await catalog<{
      name: string;
      strategy: string;
      keys: string;
    }>(
      `select c.relname::text as name, t.partstrat::text as strategy,
              (select string_agg(a.attname::text, ',') from pg_attribute a
                where a.attrelid = c.oid and a.attnum = any (t.partattrs::int2[])) as keys
         from pg_partitioned_table t join pg_class c on c.oid = t.partrelid
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'tenant' and c.relname = any ($1) order by c.relname`,
      [PARENTS],
    );
    expect(strategy).toEqual([
      { name: 'record_index_v2', strategy: 'h', keys: 'tenant_id' },
      { name: 'records_v2', strategy: 'h', keys: 'tenant_id' },
    ]);
  });

  it('has row-level security enabled and forced on every part, and exactly the policy tenant_isolation of tenancy.md §2.2', async () => {
    const rels = await catalog<Part>(PARTS);
    expect(rels).toHaveLength(64);
    for (const r of rels) {
      const policies = JSON.parse(r.policies) as Record<string, unknown>[];
      expect(r.secured, `${r.name} is secured`).toBe(true);
      expect(policies, `${r.name} has one policy`).toHaveLength(1);
      const [p] = policies;
      expect([p?.name, p?.cmd, p?.permissive, p?.roles], r.name).toEqual([
        'tenant_isolation',
        '*',
        true,
        '{0}',
      ]);
      expect(plain(p?.using), `${r.name} USING`).toBe(plain(POLICY));
      expect(plain(p?.check), `${r.name} WITH CHECK`).toBe(plain(POLICY));
    }
  });

  it('has the same policy on both parents', async () => {
    const parents = await catalog<Part>(
      `select c.relname::text as name, c.relkind::text as kind, null as parent, null as bound,
              c.relrowsecurity and c.relforcerowsecurity as secured,
              coalesce((select json_agg(json_build_object(
                     'name', p.polname, 'cmd', p.polcmd, 'permissive', p.polpermissive,
                     'roles', p.polroles::oid[]::text,
                     'using', pg_get_expr(p.polqual, p.polrelid),
                     'check', pg_get_expr(p.polwithcheck, p.polrelid)))
                     from pg_policy p where p.polrelid = c.oid), '[]'::json)::text as policies
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'tenant' and c.relname = any ($1) order by c.relname`,
      [PARENTS],
    );
    expect(parents.map((p) => [p.name, p.kind, p.secured])).toEqual([
      ['record_index_v2', 'p', true],
      ['records_v2', 'p', true],
    ]);
    for (const p of parents) {
      const policies = JSON.parse(p.policies) as Record<string, unknown>[];
      expect(policies, p.name).toHaveLength(1);
      expect(policies[0]?.name).toBe('tenant_isolation');
      expect(plain(policies[0]?.using)).toBe(plain(POLICY));
      expect(plain(policies[0]?.check)).toBe(plain(POLICY));
    }
  });

  it('gives the roles erp_client, erp_admin and erp_dispatch no privilege on the schema or any relation in it, nor PUBLIC, nor a default privilege', async () => {
    const held = await catalog<{ role: string; what: string }>(
      `select r.rolname::text as role, 'schema ' || p as what
         from pg_roles r, unnest(array['USAGE', 'CREATE']) p
        where r.rolname in ('erp_client', 'erp_admin', 'erp_dispatch')
          and has_schema_privilege(r.oid, 'tenant_part', p)
       union all
       select r.rolname::text, p || ' on ' || c.relname::text
         from pg_roles r, pg_class c join pg_namespace n on n.oid = c.relnamespace,
              unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES',
                           'TRIGGER']) p
        where n.nspname = 'tenant_part' and c.relkind in ('r', 'p')
          and r.rolname in ('erp_client', 'erp_admin', 'erp_dispatch')
          and has_table_privilege(r.oid, c.oid, p)
       union all
       select r.rolname::text, 'a column of ' || c.relname::text
         from pg_roles r, pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'tenant_part' and c.relkind in ('r', 'p')
          and r.rolname in ('erp_client', 'erp_admin', 'erp_dispatch')
          and has_any_column_privilege(r.oid, c.oid, 'SELECT, INSERT, UPDATE, REFERENCES')`,
    );
    expect(held).toEqual([]);
    // Through the ACLs themselves, those of single columns too: only the owner appears (PUBLIC is
    // grantee 0).
    const acls = await catalog<{ grantee: string; what: string }>(
      `select coalesce(nullif(a.grantee, 0)::regrole::text, 'PUBLIC') as grantee,
              'schema ' || a.privilege_type as what
         from pg_namespace n, aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) a
        where n.nspname = 'tenant_part'
       union all
       select coalesce(nullif(a.grantee, 0)::regrole::text, 'PUBLIC'), c.relname::text
         from pg_class c join pg_namespace n on n.oid = c.relnamespace,
              aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
        where n.nspname = 'tenant_part'
       union all
       select coalesce(nullif(a.grantee, 0)::regrole::text, 'PUBLIC'),
              c.relname::text || '.' || t.attname::text
         from pg_attribute t join pg_class c on c.oid = t.attrelid
         join pg_namespace n on n.oid = c.relnamespace, aclexplode(t.attacl) a
        where n.nspname = 'tenant_part'
       union all
       select coalesce(nullif(a.grantee, 0)::regrole::text, 'PUBLIC'), 'default ' || d.defaclobjtype::text
         from pg_default_acl d join pg_namespace n on n.oid = d.defaclnamespace,
              aclexplode(d.defaclacl) a
        where n.nspname = 'tenant_part'`,
    );
    expect(new Set(acls.map((a) => a.grantee))).toEqual(new Set(['erp_migrator']));
    const defaults = await catalog<{ n: number }>(
      `select count(*)::int as n from pg_default_acl d join pg_namespace n on n.oid = d.defaclnamespace
        where n.nspname = 'tenant_part'`,
    );
    expect(defaults[0]?.n).toBe(0);
  });

  it.each(['client', 'admin', 'dispatch'] as const)(
    'refuses %s with 42501 when it reads a part directly, every part of both tables',
    async (role) => {
      const tenantId = newId();
      for (const parent of PARENTS) {
        for (const n of range(32)) {
          const text = `select count(*)::int as n from tenant_part.${parent}_p${pad(n)}`;
          const code = await inTenant(role, target, tenantId, (c) => countOrCode(c, text));
          expect(code, `${role} ${parent}_p${pad(n)}`).toBe(DENIED);
        }
      }
    },
  );

  it.each(PARENTS)(
    'shows the migrator no row of a part of %s with no tenant set, though one exists',
    async (parent) => {
      const tenantId = newId();
      const row =
        parent === 'records_v2'
          ? `insert into tenant.records_v2 (tenant_id, id, type_id) values ($1, $2, $2)`
          : `insert into tenant.record_index_v2 (tenant_id, type_id, record_id, field_id, v_num)
             values ($1, $2, $2, $2, 1)`;
      // Write as the owner with the tenant set (the policy binds it too), then read the part the
      // row went to: with the tenant set it is there, with none set no part shows it.
      try {
        const part = await withConn('migrator', target, async (c) => {
          await c.query('begin');
          await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
          await c.query(row, [tenantId, newId()]);
          const found = await c.query<{ part: string }>(
            `select tableoid::regclass::text as part from tenant.${parent}`,
          );
          expect(found).toHaveLength(1);
          const name = String(found[0]?.part);
          expect(name).toMatch(new RegExp(`^tenant_part\\.${parent}_p\\d\\d$`));
          const set = await c.query<{ n: number }>(`select count(*)::int as n from ${name}`);
          expect(set[0]?.n, 'the tenant sees its row in the part').toBe(1);
          await c.query(`select set_config('app.tenant_id', '', true)`);
          const unset = await c.query<{ n: number }>(`select count(*)::int as n from ${name}`);
          expect(unset[0]?.n, 'no tenant set').toBe(0);
          await c.query(`select set_config('app.tenant_id', $1, true)`, [newId()]);
          const other = await c.query<{ n: number }>(`select count(*)::int as n from ${name}`);
          expect(other[0]?.n, 'another tenant set').toBe(0);
          await c.query('commit');
          return name;
        });
        // Committed: a fresh connection with no tenant reads every part and gets no row of it.
        await withConn('migrator', target, async (c) => {
          const all = await c.query<{ n: number }>(
            `select count(*)::int as n from ${part} where tenant_id = $1`,
            [tenantId],
          );
          expect(all[0]?.n).toBe(0);
          for (const n of range(32)) {
            const rows = await c.query<{ n: number }>(
              `select count(*)::int as n from tenant_part.${parent}_p${pad(n)}`,
            );
            expect(rows[0]?.n, `${parent}_p${pad(n)} with no tenant set`).toBe(0);
          }
        });
      } finally {
        await purgeTenant(tenantId);
      }
    },
  );
});
