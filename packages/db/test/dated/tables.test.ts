// T11AS01: what `1120` to `1122` made in every tenant database of the run (docs/design/part-11.md
// 2.1, 2.2, 2.7, section 3.1; tenancy.md §1.4, §1.5, §1.7, §2.3): the dated twins of the audit log
// and the outbox with the columns and key of the old tables, their default parts in
// `tenant_time`, their protection, the schema `lifecycle` with its two tables, and the grants of
// every app role, read from the catalog. Runs once per tenant database (`pnpm test:split` has two).
import { describe, expect, it } from 'vitest';
import { newId } from '../../src/id.ts';
import { purgeTenant, tenantDatabases, withConn } from '../../src/testing.ts';
import { countOrCode, DENIED, inTenant } from '../contract/support.ts';

const DBS = tenantDatabases();
const TWINS = [
  { old: 'audit_log', v2: 'audit_log_v2' },
  { old: 'outbox', v2: 'outbox_v2' },
] as const;
const ROLES = ['erp_client', 'erp_admin', 'erp_dispatch'] as const;
const POLICY = `tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid`;
const plain = (sql: unknown): string =>
  String(sql)
    .toLowerCase()
    .replace(/::text|[\s()]/g, '');

const COLUMNS = `
  select a.attname::text as name,
         row_number() over (order by a.attnum)::int as position,
         format_type(a.atttypid, a.atttypmod) as type,
         pg_get_expr(d.adbin, d.adrelid) as "default",
         a.attnotnull as not_null
    from pg_attribute a
    left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
   where a.attrelid = $1::regclass and a.attnum > 0 and not a.attisdropped
   order by a.attnum`;
const KEY = `
  select string_agg(a.attname::text, ',' order by k.pos) as key
    from pg_index i, unnest(i.indkey::int2[]) with ordinality k(attnum, pos)
    join pg_attribute a on a.attrelid = $1::regclass and a.attnum = k.attnum
   where i.indrelid = $1::regclass and i.indisprimary`;
const PROTECTION = `
  select c.oid::regclass::text as name, c.relkind::text as kind,
         c.relrowsecurity and c.relforcerowsecurity as secured,
         coalesce((select json_agg(json_build_object(
                     'name', p.polname, 'cmd', p.polcmd, 'permissive', p.polpermissive,
                     'roles', p.polroles::oid[]::text,
                     'using', pg_get_expr(p.polqual, p.polrelid),
                     'check', pg_get_expr(p.polwithcheck, p.polrelid)))
                     from pg_policy p where p.polrelid = c.oid), '[]'::json)::text as policies
    from pg_class c where c.oid = $1::regclass`;
// Every privilege an app role holds in effect (grants to PUBLIC included) on the new objects.
const HELD = `
  select r.rolname::text as role, 'schema ' || s.nspname::text || ' ' || p as what
    from pg_roles r, pg_namespace s, unnest(array['USAGE', 'CREATE']) p
   where r.rolname = any ($1) and s.nspname in ('lifecycle', 'tenant_time')
     and has_schema_privilege(r.oid, s.oid, p)
  union all
  select r.rolname::text, p || ' on ' || c.oid::regclass::text
    from pg_roles r, pg_class c join pg_namespace n on n.oid = c.relnamespace,
         unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES',
                      'TRIGGER']) p
   where r.rolname = any ($1) and c.relkind in ('r', 'p')
     and (n.nspname in ('lifecycle', 'tenant_time')
          or (n.nspname = 'tenant' and c.relname in ('audit_log_v2', 'outbox_v2')))
     and has_table_privilege(r.oid, c.oid, p)
  union all
  select r.rolname::text, 'a column of ' || c.oid::regclass::text
    from pg_roles r, pg_class c join pg_namespace n on n.oid = c.relnamespace
   where r.rolname = any ($1) and c.relkind in ('r', 'p')
     and (n.nspname in ('lifecycle', 'tenant_time')
          or (n.nspname = 'tenant' and c.relname in ('audit_log_v2', 'outbox_v2')))
     and exists (select 1 from pg_attribute t where t.attrelid = c.oid and t.attacl is not null)
     and has_any_column_privilege(r.oid, c.oid, 'SELECT, INSERT, UPDATE, REFERENCES')
  union all
  select r.rolname::text, 'EXECUTE on ' || f.oid::regprocedure::text
    from pg_roles r, pg_proc f join pg_namespace n on n.oid = f.pronamespace
   where r.rolname = any ($1) and n.nspname = 'tenant_fn'
     and f.proname in ('uuid7_floor', 'uuid7_time')
     and has_function_privilege(r.oid, f.oid, 'EXECUTE')
  order by 1, 2`;

describe.each(DBS)('the dated tables in tenant database $id', ({ target }) => {
  const catalog = <T>(text: string, params: unknown[] = []) =>
    withConn('migrator', target, (c) => c.query(text, params) as Promise<T[]>);

  it.each(TWINS)(
    'tenant.$v2 has every column of tenant.$old (name, position, type, default, not null) and its key',
    async ({ old, v2 }) => {
      const [was, now] = [
        await catalog(COLUMNS, [`tenant.${old}`]),
        await catalog(COLUMNS, [`tenant.${v2}`]),
      ];
      expect(was.length).toBeGreaterThan(0);
      expect(now).toEqual(was);
      const [keyWas, keyNow] = [
        await catalog(KEY, [`tenant.${old}`]),
        await catalog(KEY, [`tenant.${v2}`]),
      ];
      expect(keyWas).toEqual([{ key: 'tenant_id,id' }]);
      expect(keyNow).toEqual(keyWas);
      // The default part has the parent's columns too (a part always has).
      expect(await catalog(COLUMNS, [`tenant_time.${v2}_default`])).toEqual(was);
    },
  );

  it('splits both by range of id, each with only its default part in tenant_time and its index', async () => {
    const strategy = await catalog(
      `select c.relname::text as name, t.partstrat::text as strategy,
              (select string_agg(a.attname::text, ',') from pg_attribute a
                where a.attrelid = c.oid and a.attnum = any (t.partattrs::int2[])) as keys
         from pg_partitioned_table t join pg_class c on c.oid = t.partrelid
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'tenant' and c.relname in ('audit_log_v2', 'outbox_v2')
        order by c.relname`,
    );
    expect(strategy).toEqual([
      { name: 'audit_log_v2', strategy: 'r', keys: 'id' },
      { name: 'outbox_v2', strategy: 'r', keys: 'id' },
    ]);
    // Parts made later (T11AS02) are of the same parents; the default part of each is there.
    const defaults = await catalog(
      `select c.oid::regclass::text as part, i.inhparent::regclass::text as parent,
              pg_get_expr(c.relpartbound, c.oid) as bound
         from pg_inherits i join pg_class c on c.oid = i.inhrelid
        where i.inhparent in ('tenant.audit_log_v2'::regclass, 'tenant.outbox_v2'::regclass)
          and pg_get_expr(c.relpartbound, c.oid) = 'DEFAULT'
        order by 1`,
    );
    expect(defaults).toEqual([
      { part: 'tenant_time.audit_log_v2_default', parent: 'tenant.audit_log_v2', bound: 'DEFAULT' },
      { part: 'tenant_time.outbox_v2_default', parent: 'tenant.outbox_v2', bound: 'DEFAULT' },
    ]);
    const outside = await catalog(
      `select c.oid::regclass::text as part
         from pg_inherits i join pg_class c on c.oid = i.inhrelid
         join pg_namespace n on n.oid = c.relnamespace
        where i.inhparent in ('tenant.audit_log_v2'::regclass, 'tenant.outbox_v2'::regclass)
          and n.nspname <> 'tenant_time'`,
    );
    expect(outside).toEqual([]);
    const indexes = await catalog<{ name: string; def: string }>(
      `select c.relname::text as name, pg_get_indexdef(c.oid) as def
         from pg_index i join pg_class c on c.oid = i.indexrelid
        where i.indrelid in ('tenant.audit_log_v2'::regclass, 'tenant.outbox_v2'::regclass)
        order by 1`,
    );
    expect(indexes.map((i) => [i.name, plain(i.def)])).toEqual([
      [
        'audit_log_v2_at_idx',
        plain(
          'CREATE INDEX audit_log_v2_at_idx ON ONLY tenant.audit_log_v2 USING btree (tenant_id, at, id)',
        ),
      ],
      [
        'audit_log_v2_pkey',
        plain(
          'CREATE UNIQUE INDEX audit_log_v2_pkey ON ONLY tenant.audit_log_v2 USING btree (tenant_id, id)',
        ),
      ],
      [
        'outbox_v2_pending_idx',
        plain(
          'CREATE INDEX outbox_v2_pending_idx ON ONLY tenant.outbox_v2 USING btree (tenant_id, available_at) WHERE (processed_at IS NULL)',
        ),
      ],
      [
        'outbox_v2_pkey',
        plain(
          'CREATE UNIQUE INDEX outbox_v2_pkey ON ONLY tenant.outbox_v2 USING btree (tenant_id, id)',
        ),
      ],
    ]);
  });

  it.each([
    'tenant.audit_log_v2',
    'tenant_time.audit_log_v2_default',
    'tenant.outbox_v2',
    'tenant_time.outbox_v2_default',
  ])(
    'protects %s: row-level security enabled and forced, the one policy of tenancy §2.2',
    async (name) => {
      const [rel] = await catalog<{ name: string; secured: boolean; policies: string }>(
        PROTECTION,
        [name],
      );
      expect(rel?.name).toBe(name);
      expect(rel?.secured).toBe(true);
      const policies = JSON.parse(String(rel?.policies)) as Record<string, unknown>[];
      expect(policies).toHaveLength(1);
      const [p] = policies;
      expect([p?.name, p?.cmd, p?.permissive, p?.roles]).toEqual([
        'tenant_isolation',
        '*',
        true,
        '{0}',
      ]);
      expect(plain(p?.using)).toBe(plain(POLICY));
      expect(plain(p?.check)).toBe(plain(POLICY));
    },
  );

  it('gives the app roles exactly the grants of design 3.1, read from the catalog', async () => {
    const held = await catalog<{ role: string; what: string }>(HELD, [[...ROLES]]);
    const of = (role: string) =>
      held
        .filter((h) => h.role === role)
        .map((h) => h.what)
        .sort();
    expect(of('erp_client')).toEqual(
      [
        'schema lifecycle USAGE',
        'SELECT on lifecycle.settings',
        'SELECT on tenant.audit_log_v2',
        'INSERT on tenant.audit_log_v2',
        'SELECT on tenant.outbox_v2',
        'INSERT on tenant.outbox_v2',
        'UPDATE on tenant.outbox_v2',
        'DELETE on tenant.outbox_v2',
      ].sort(),
    );
    expect(of('erp_admin')).toEqual(
      [
        'schema lifecycle USAGE',
        'SELECT on lifecycle.settings',
        'SELECT on lifecycle.dated_tables',
        'SELECT on tenant.audit_log_v2',
        'INSERT on tenant.audit_log_v2',
        'SELECT on tenant.outbox_v2',
        'INSERT on tenant.outbox_v2',
        'UPDATE on tenant.outbox_v2',
        'DELETE on tenant.outbox_v2',
        'EXECUTE on tenant_fn.uuid7_floor(timestamp with time zone)',
        'EXECUTE on tenant_fn.uuid7_time(uuid)',
      ].sort(),
    );
    expect(of('erp_dispatch')).toEqual([]);
  });

  it('grants nothing to PUBLIC on lifecycle and tenant_time, and sets no default privilege there', async () => {
    const acls = await catalog<{ grantee: string; what: string }>(
      `select coalesce(nullif(a.grantee, 0)::regrole::text, 'PUBLIC') as grantee,
              n.nspname::text || ' ' || a.privilege_type as what
         from pg_namespace n, aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) a
        where n.nspname in ('lifecycle', 'tenant_time')
       union all
       select coalesce(nullif(a.grantee, 0)::regrole::text, 'PUBLIC'),
              c.oid::regclass::text || ' ' || a.privilege_type
         from pg_class c join pg_namespace n on n.oid = c.relnamespace,
              aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
        where n.nspname in ('lifecycle', 'tenant_time')
           or c.oid in ('tenant.audit_log_v2'::regclass, 'tenant.outbox_v2'::regclass)
       union all
       select coalesce(nullif(a.grantee, 0)::regrole::text, 'PUBLIC'),
              f.oid::regprocedure::text || ' ' || a.privilege_type
         from pg_proc f join pg_namespace n on n.oid = f.pronamespace,
              aclexplode(coalesce(f.proacl, acldefault('f', f.proowner))) a
        where n.nspname = 'tenant_fn' and f.proname in ('uuid7_floor', 'uuid7_time')`,
    );
    expect(acls.filter((a) => a.grantee === 'PUBLIC')).toEqual([]);
    // In tenant_time only the owner appears.
    expect(
      new Set(acls.filter((a) => a.what.startsWith('tenant_time')).map((a) => a.grantee)),
    ).toEqual(new Set(['erp_migrator']));
    const defaults = await catalog(
      `select n.nspname::text as schema from pg_default_acl d
         join pg_namespace n on n.oid = d.defaclnamespace
        where n.nspname in ('lifecycle', 'tenant_time')`,
    );
    expect(defaults).toEqual([]);
  });

  it('makes both uuid7 functions immutable, not definer, with search_path pg_catalog, pg_temp', async () => {
    const fns = await catalog(
      `select f.oid::regprocedure::text as name, f.provolatile::text as volatility,
              f.prosecdef as definer, f.proconfig::text[] as config,
              pg_get_function_result(f.oid) as returns
         from pg_proc f join pg_namespace n on n.oid = f.pronamespace
        where n.nspname = 'tenant_fn' and f.proname in ('uuid7_floor', 'uuid7_time')
        order by 1`,
    );
    expect(fns).toEqual([
      {
        name: 'tenant_fn.uuid7_floor(timestamp with time zone)',
        volatility: 'i',
        definer: false,
        config: ['search_path=pg_catalog, pg_temp'],
        returns: 'uuid',
      },
      {
        name: 'tenant_fn.uuid7_time(uuid)',
        volatility: 'i',
        definer: false,
        config: ['search_path=pg_catalog, pg_temp'],
        returns: 'timestamp with time zone',
      },
    ]);
  });

  it('holds the flag logs and the registry of the two dated tables', async () => {
    const settings = await catalog<{ key: string; value: string }>(
      `select key, value from lifecycle.settings order by key`,
    );
    expect(settings.map((s) => s.key)).toEqual(['logs']);
    expect(['legacy', 'v2']).toContain(settings[0]?.value);
    expect(await catalog(COLUMNS, ['lifecycle.settings'])).toEqual([
      { name: 'key', position: 1, type: 'text', default: null, not_null: true },
      { name: 'value', position: 2, type: 'text', default: null, not_null: true },
      {
        name: 'updated_at',
        position: 3,
        type: 'timestamp with time zone',
        default: 'now()',
        not_null: true,
      },
    ]);
    expect(
      await catalog(
        `select parent, unit, ahead, retention, keep_days from lifecycle.dated_tables order by parent`,
      ),
    ).toEqual([
      // `ahead` is 24 and 45 after `1123` (docs/DECISIONS.md, T11A rescue of T11AS02): the owner
      // run makes the parts far ahead, because app processes never hold the owner's URL.
      {
        parent: 'tenant.audit_log_v2',
        unit: 'month',
        ahead: 24,
        retention: 'archive',
        keep_days: null,
      },
      { parent: 'tenant.outbox_v2', unit: 'day', ahead: 45, retention: 'outbox', keep_days: 14 },
    ]);
    // The checks of the registry refuse what 2.7 does not allow (in a transaction rolled back).
    for (const row of [
      `('tenant.x', 'week', 1, 'drop', 1)`,
      `('tenant.x', 'day', 0, 'drop', 1)`,
      `('tenant.x', 'day', 61, 'drop', 1)`,
      `('tenant.x', 'day', 1, 'keep', 1)`,
      `('tenant.x', 'day', 1, 'drop', 0)`,
    ]) {
      const code = await inTenant('migrator', target, null, (c) =>
        countOrCode(c, `insert into lifecycle.dated_tables values ${row}`),
      );
      expect(code, row).toBe('23514');
    }
  });

  it('lets erp_client read audit_log_v2 but only the rows of the tenant set (tenancy §1.4, §5.3)', async () => {
    const [a, b] = [newId(), newId()];
    try {
      for (const db of DBS) {
        await inTenant(
          'migrator',
          db.target,
          b,
          (c) =>
            c.query(
              `insert into tenant.audit_log_v2 (tenant_id, id, action, object_kind, object_id)
               values ($1::uuid, $2::uuid, 'dated.plant', 'dated', 'b')`,
              [b, newId()],
            ),
          true,
        );
        const got = await inTenant('client', db.target, a, async (c) => [
          await countOrCode(c, 'select count(*)::int as n from tenant.audit_log_v2'),
          await countOrCode(
            c,
            `select count(*)::int as n from tenant.audit_log_v2 where tenant_id = '${b}'`,
          ),
        ]);
        expect(got, db.id).toEqual([0, 0]);
      }
    } finally {
      await purgeTenant(b);
    }
  });

  it.each(['client', 'admin'] as const)(
    'refuses %s what design 3.1 does not grant: writing the flag, the default parts, and (client) the registry and the uuid7 functions',
    async (role) => {
      const tenantId = newId();
      const tries: [string, string][] = [
        [
          `with x as (update lifecycle.settings set value = 'v2' returning 1) select count(*)::int as n from x`,
          DENIED,
        ],
        [
          `with x as (insert into lifecycle.settings (key, value) values ('x', 'y') returning 1) select count(*)::int as n from x`,
          DENIED,
        ],
        [
          `with x as (delete from lifecycle.settings returning 1) select count(*)::int as n from x`,
          DENIED,
        ],
        [`select count(*)::int as n from tenant_time.audit_log_v2_default`, DENIED],
        [`select count(*)::int as n from tenant_time.outbox_v2_default`, DENIED],
        [
          `with x as (delete from lifecycle.dated_tables returning 1) select count(*)::int as n from x`,
          DENIED,
        ],
      ];
      if (role === 'client') {
        tries.push(
          [`select count(*)::int as n from lifecycle.dated_tables`, DENIED],
          [
            `with x as (delete from tenant.audit_log_v2 returning 1) select count(*)::int as n from x`,
            DENIED,
          ],
          [`select count(*)::int as n from tenant_fn.uuid7_floor(now())`, DENIED],
          [`select count(*)::int as n from tenant_fn.uuid7_time(gen_random_uuid())`, DENIED],
        );
      } else {
        tries.push(
          [
            `with x as (update tenant.audit_log_v2 set action = action returning 1) select count(*)::int as n from x`,
            DENIED,
          ],
          [
            `with x as (delete from tenant.audit_log_v2 returning 1) select count(*)::int as n from x`,
            DENIED,
          ],
        );
      }
      const got = await inTenant(role, target, tenantId, async (c) => {
        const out: [string, string][] = [];
        for (const [text] of tries) out.push([text, String(await countOrCode(c, text))]);
        return out;
      });
      expect(got).toEqual(tries);
    },
  );
});
