// Frozen contract test: docs/contracts/tenancy.md §2.1 to §2.3 (R28, R30). Reads the catalog of
// every tenant database and fails on any relation of schema `tenant` that differs from the rule.
import { describe, expect, it } from 'vitest';
import { tenantDatabases, withConn } from '../../src/testing.ts';

const REQUIRED = ['audit_log', 'files', 'outbox', 'user_roles'];
const POLICY = `tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid`;
// PostgreSQL prints the expression with extra brackets and `::text`; compare without them.
const plain = (sql: unknown): string =>
  String(sql)
    .toLowerCase()
    .replace(/::text|[\s()]/g, '');

const CATALOG = `
  select c.relname::text as name, c.relkind::text as kind,
         c.relrowsecurity and c.relforcerowsecurity as secured,
         (select a.attname::text || ' ' || format_type(a.atttypid, a.atttypmod)
            from pg_index i
            join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
           where i.indrelid = c.oid and i.indisprimary) as first_key,
         coalesce((select json_agg(json_build_object(
                     'name', p.polname, 'cmd', p.polcmd, 'permissive', p.polpermissive,
                     'roles', p.polroles::oid[]::text,
                     'using', pg_get_expr(p.polqual, p.polrelid),
                     'check', pg_get_expr(p.polwithcheck, p.polrelid)))
                     from pg_policy p where p.polrelid = c.oid), '[]'::json)::text as policies
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'tenant' and c.relkind in ('r', 'p', 'v', 'm', 'f')
   order by c.relname`;
type Relation = {
  name: string;
  kind: string;
  secured: boolean;
  first_key: string;
  policies: string;
};

// What is wrong with one relation of schema `tenant`: nothing when it follows the rule.
function defects(r: Relation): string[] {
  const [p, ...more] = JSON.parse(r.policies) as Record<string, unknown>[];
  const forAllToPublic = p?.cmd === '*' && p?.permissive === true && p?.roles === '{0}';
  const rules: [boolean, string][] = [
    ['rp'.includes(r.kind), 'is a view, materialized view or foreign table (§2.1)'],
    [r.first_key === 'tenant_id uuid', 'has no primary key starting with tenant_id uuid (§2.1)'],
    [r.secured, 'has row-level security not enabled or not forced (§2.1)'],
    [p !== undefined && more.length === 0, 'has not exactly one policy (§2.2)'],
    [
      p?.name === 'tenant_isolation' && forAllToPublic,
      'has another policy than protect makes (§2.2)',
    ],
    [plain(p?.using) === plain(POLICY), 'has another USING expression than the contract (§2.2)'],
    [plain(p?.check) === plain(POLICY), 'has another WITH CHECK expression (§2.2)'],
  ];
  return rules.filter(([holds]) => !holds).map(([, defect]) => `tenant.${r.name} ${defect}`);
}

describe('schema tenant, in every tenant database (R30)', () => {
  it('holds the base tables, and each relation in it is protected by the one rule (R28)', async () => {
    const databases = tenantDatabases();
    expect(databases.map((d) => d.id)).toContain('main');
    for (const db of databases) {
      const relations = await withConn('migrator', db.target, (c) => c.query<Relation>(CATALOG));
      const names = relations.map((r) => r.name);
      expect(names, `${db.id} (§2.3)`).toEqual(expect.arrayContaining(REQUIRED));
      expect(relations.flatMap(defects), db.id).toEqual([]);
    }
  });
});
