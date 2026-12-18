// The tables of the module settings (TSETS03, docs/design/part-37.md section 3, autobuild/SPEC.md
// Q37.121): `tenant.module_settings` of tenant migration 3790, written as erp_client inside a
// tenant context, and `platform.module_setting_presets` with the column
// `platform.tenant_overrides.setting_preset` and the two functions of platform migration 3791,
// called as erp_client. Each check refuses a bad value; each primary key refuses a duplicate; the
// client role reaches the presets only through `module_setting_presets_of`.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { DbRole, JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { platformApi } from '../src/platform-api.ts';
import { createTestTenant, newTenantId, tenantDatabases, withConn } from '../src/testing.ts';
import { countOrCode, insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK = '23514';
const UNIQUE = '23505';
const DENIED = '42501';
const NAMES = ['module_setting_preset_name', 'module_setting_presets_of'];

/** The factory's valid row of `tenant.module_settings` for `tenant`, with `over` set on it. */
const rowOf = (tenant: string, over: JsonObject = {}): JsonObject => {
  const make = tenantRows.module_settings;
  if (make === undefined) throw new Error('no row factory for module_settings');
  return { ...make(tenant).row, ...over };
};
/** Inserts `row` into `tenant.<table>` in a savepoint: 1 or the SQLSTATE. */
const code = (c: SqlRunner, table: string, row: JsonObject) => {
  const { text, params } = insertSql(table, row);
  return countOrCode(c, `with i as (${text} returning 1) select count(*)::int as n from i`, params);
};
/** Inserts `row` into `platform.module_setting_presets` in a savepoint: 1 or the SQLSTATE. */
const presetCode = (c: SqlRunner, row: JsonObject) =>
  countOrCode(
    c,
    `with i as (insert into platform.module_setting_presets (preset, module, key, value)
                values ($1, $2, $3, $4::jsonb) returning 1)
     select count(*)::int as n from i`,
    [row.preset, row.module, row.key, row.value === null ? null : JSON.stringify(row.value)],
  );
/** `{"text": "..."}` of exactly `bytes` bytes as `jsonb::text` prints it (12 bytes besides the text). */
const sized = (bytes: number): JsonObject => ({ text: 'x'.repeat(bytes - 12) });

const BAD_MODULES = ['', 'Test', '1test', '_test', 'te-st', 'te.st', 'm'.repeat(41)];
const BAD_KEYS = [
  '',
  'Key',
  '1key',
  '_key',
  'key-name',
  'key..name',
  'key.',
  '.key',
  'key.1a',
  'key name',
  'k'.repeat(65),
  `${'a.'.repeat(32)}b`,
];
const GOOD_KEYS = ['k', 'k'.repeat(64), 'reply.tone', 'a_1.b_2.c3', `${'a.'.repeat(31)}bc`];

describe('tenant.module_settings', () => {
  it('refuses a bad module, a bad key and a version below 1', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        const out: Record<string, number | string> = {};
        for (const module of BAD_MODULES) {
          out[`module ${module}`] = await code(c, 'module_settings', rowOf(tenant, { module }));
        }
        for (const key of BAD_KEYS) {
          out[`key ${key}`] = await code(c, 'module_settings', rowOf(tenant, { key }));
        }
        out['version 0'] = await code(c, 'module_settings', rowOf(tenant, { version: 0 }));
        return out;
      });
      expect(
        Object.entries(got).filter(([, v]) => v !== CHECK),
        id,
      ).toEqual([]);
      expect(Object.keys(got).length, id).toBe(BAD_MODULES.length + BAD_KEYS.length + 1);
    }
  });

  it('accepts every valid module and key at its limit', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        const out: (number | string)[] = [];
        for (const module of ['m', 'm'.repeat(40), 'crm_2', 'inbox']) {
          out.push(await code(c, 'module_settings', rowOf(tenant, { module })));
        }
        for (const key of GOOD_KEYS) {
          out.push(await code(c, 'module_settings', rowOf(tenant, { key })));
        }
        return out;
      });
      expect(got, id).toEqual(got.map(() => 1));
      expect(got.length, id).toBe(4 + GOOD_KEYS.length);
    }
  });

  it('holds the tombstone: a null value only with cleared_at, a value only without', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => ({
        nullWithout: await code(c, 'module_settings', rowOf(tenant, { value: null })),
        valueWith: await code(
          c,
          'module_settings',
          rowOf(tenant, { cleared_at: '2026-12-01T00:00:00Z' }),
        ),
        tombstone: await code(
          c,
          'module_settings',
          rowOf(tenant, { value: null, cleared_at: '2026-12-01T00:00:00Z', version: 3 }),
        ),
        value: await code(c, 'module_settings', rowOf(tenant)),
      }));
      expect(got, id).toEqual({ nullWithout: CHECK, valueWith: CHECK, tombstone: 1, value: 1 });
    }
  });

  it('a reset keeps the row and bumps its version; a later write counts on from it', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        const row = rowOf(tenant, { module: 'test', key: 'reply.tone' });
        const { text, params } = insertSql('module_settings', row);
        await c.query(text, params);
        const where = `where module = 'test' and key = 'reply.tone'`;
        await c.query(
          `update tenant.module_settings set value = null, cleared_at = now(),
                  version = version + 1 ${where}`,
        );
        const cleared = (
          await c.query(`select value, cleared_at is not null as cleared, version from
                           tenant.module_settings ${where}`)
        )[0];
        await c.query(
          `update tenant.module_settings set value = '"warm"'::jsonb, cleared_at = null,
                  version = version + 1 ${where}`,
        );
        const written = (
          await c.query(`select value, cleared_at, version from tenant.module_settings ${where}`)
        )[0];
        return { cleared, written };
      });
      expect(got, id).toEqual({
        cleared: { value: null, cleared: true, version: 2 },
        written: { value: 'warm', cleared_at: null, version: 3 },
      });
    }
  });

  it('accepts a value of 20,000 bytes and of 32,768, refuses one over 32,768 (the backstop)', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => [
        await code(c, 'module_settings', rowOf(tenant, { value: sized(20_000) })),
        await code(c, 'module_settings', rowOf(tenant, { value: sized(32_768) })),
        await code(c, 'module_settings', rowOf(tenant, { value: sized(32_769) })),
      ]);
      expect(got, id).toEqual([1, 1, CHECK]);
    }
  });

  it('gives the defaults of the design', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const row = await inTenant('client', target, tenant, async (c) => {
        const { text, params } = insertSql('module_settings', rowOf(tenant));
        await c.query(text, params);
        return (
          await c.query(
            `select version, cleared_at, updated_by, updated_at is not null as stamped
               from tenant.module_settings`,
          )
        )[0];
      });
      expect(row, id).toEqual({ version: 1, cleared_at: null, updated_by: null, stamped: true });
    }
  });

  it('the primary key refuses a second row of one module and key of one tenant, not of another', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const same = { module: 'test', key: 'reply.tone' };
      const own = await inTenant('client', target, a, async (c) => [
        await code(c, 'module_settings', rowOf(a, same)),
        await code(c, 'module_settings', rowOf(a, { ...same, value: { n: 2 } })),
        await code(c, 'module_settings', rowOf(a, { ...same, module: 'other' })),
        await code(c, 'module_settings', rowOf(a, { ...same, key: 'reply.length' })),
      ]);
      const theirs = await inTenant('client', target, b, (c) =>
        code(c, 'module_settings', rowOf(b, same)),
      );
      expect([...own, theirs], id).toEqual([1, UNIQUE, 1, 1, 1]);
    }
  });

  it('has its primary key start with tenant_id, no foreign key, and is protected', async () => {
    for (const { id, target } of tenantDatabases()) {
      const [shape] = await withConn('migrator', target, (c) =>
        c.query<{ key: string; fks: number; rls: boolean; forced: boolean }>(
          `select (select string_agg(a.attname::text, ',' order by k.n) from pg_index i
                     cross join unnest(i.indkey) with ordinality k(attnum, n)
                     join pg_attribute a on a.attrelid = c.oid and a.attnum = k.attnum
                    where i.indrelid = c.oid and i.indisprimary) as key,
                  (select count(*)::int from pg_constraint o
                    where o.conrelid = c.oid and o.contype = 'f') as fks,
                  c.relrowsecurity as rls, c.relforcerowsecurity as forced
             from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'tenant' and c.relname = 'module_settings'`,
        ),
      );
      expect(shape, id).toEqual({ key: 'tenant_id,module,key', fks: 0, rls: true, forced: true });
    }
  });

  it('a row written in tenant A is invisible to tenant B, and B cannot write A’s tenant id', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const count = (tenant: string) =>
        inTenant('client', target, tenant, async (c) =>
          Number((await c.query('select count(*)::int as n from tenant.module_settings'))[0]?.n),
        );
      await inTenant(
        'client',
        target,
        a,
        async (c) => {
          const { text, params } = insertSql('module_settings', rowOf(a));
          await c.query(text, params);
        },
        true,
      );
      try {
        expect(await count(a), id).toBe(1);
        expect(await count(b), id).toBe(0);
        const refused = await inTenant('client', target, b, (c) =>
          code(c, 'module_settings', rowOf(a)),
        );
        expect(refused, id).toBe(DENIED);
      } finally {
        await inTenant(
          'migrator',
          target,
          a,
          async (c) => {
            await c.query('select tenant_fn.purge_tenant($1::uuid)', [a]);
          },
          true,
        );
      }
    }
  });
});

// ---------- platform.module_setting_presets, tenant_overrides.setting_preset, the functions ----------

const RUN = newId().replaceAll('-', '').slice(-10);
let seq = 0;
/** A named preset of this run, unique per call (`[a-z][a-z0-9_-]{0,39}`). */
const presetName = (label: string): string => `${label}-${RUN}-${++seq}`;
const pa = (role: DbRole = 'client') => platformApi(role);
const sql = (text: string, params: unknown[] = [], role: DbRole = 'migrator') =>
  withConn(role, 'platform', (c) => c.query(text, params));
/** The SQLSTATE a statement fails with, or 'resolved'. */
const failure = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'resolved',
    (e: unknown) => String((e as { code?: unknown }).code ?? e),
  );
/** Runs `fn` as `role` on the platform database in a transaction that is rolled back. */
const rolledBack = <T>(role: DbRole, fn: (c: SqlRunner) => Promise<T>): Promise<T> =>
  withConn(role, 'platform', async (c) => {
    await c.query('begin');
    try {
      return await fn(c);
    } finally {
      await c.query('rollback');
    }
  });
const preset = (over: JsonObject = {}): JsonObject => ({
  preset: presetName('p'),
  module: 'test',
  key: 'reply.tone',
  value: { n: 1 },
  ...over,
});
/** The plan key `tools/seed/platform.mjs` seeds (read as text: packages/db imports no tool). */
const seededPlanKey = (): string => {
  const text = readFileSync(new URL('../../../tools/seed/platform.mjs', import.meta.url), 'utf8');
  const key = /export const STANDARD_PLAN = \{\s*key: '([^']+)'/.exec(text)?.[1];
  if (key === undefined) throw new Error('tools/seed/platform.mjs names no STANDARD_PLAN key');
  return key;
};

describe('platform.module_setting_presets', () => {
  it('refuses a bad preset name, module and key, a null value and a value over 32,768 bytes', async () => {
    const bad: [string, JsonObject][] = [
      ['an empty preset', { preset: '' }],
      ['an upper-case preset', { preset: 'Staff' }],
      ['a preset starting with a digit', { preset: '1staff' }],
      ['a preset with a dot', { preset: 'staff.pick' }],
      ['a preset of 41 characters', { preset: 'p'.repeat(41) }],
      ['a plan preset without a key', { preset: 'plan:' }],
      ['a plan preset with a space', { preset: 'plan:pro plan' }],
      ['a plan preset of a 65-character key', { preset: `plan:${'k'.repeat(65)}` }],
      ['a plan preset with a non-ASCII key', { preset: 'plan:prö' }],
      ['an upper-case plan prefix', { preset: 'Plan:standard' }],
      ['a null value', { value: null }],
      ['a value over 32,768 bytes', { value: sized(32_769) }],
      ...BAD_MODULES.map((module): [string, JsonObject] => [`the module "${module}"`, { module }]),
      ...BAD_KEYS.map((key): [string, JsonObject] => [`the key "${key}"`, { key }]),
    ];
    const got = await rolledBack('admin', async (c) => {
      const out: Record<string, number | string> = {};
      for (const [what, over] of bad) out[what] = await presetCode(c, preset(over));
      return out;
    });
    expect(Object.keys(got).length).toBe(bad.length);
    expect(
      Object.entries(got).filter(([what, v]) => v !== (what === 'a null value' ? '23502' : CHECK)),
    ).toEqual([]);
  });

  it('accepts named and plan presets, modules and keys at their limits, a value of 20,000 bytes', async () => {
    const good: JsonObject[] = [
      { preset: `p${RUN}${'p'.repeat(29)}` },
      { preset: `staff-pick_${RUN}` },
      { preset: `plan:${RUN}${'k'.repeat(54)}` },
      { preset: `plan:Pro+Plan/${RUN}!~` },
      { module: 'm'.repeat(40) },
      ...GOOD_KEYS.map((key) => ({ key })),
      { value: sized(20_000) },
      { value: sized(32_768) },
    ];
    const got = await rolledBack('admin', async (c) => {
      const out: (number | string)[] = [];
      for (const over of good) out.push(await presetCode(c, preset(over)));
      return out;
    });
    expect(got).toEqual(good.map(() => 1));
  });

  it('every seeded plan key and every plan of the test database passes as plan:<key>', async () => {
    const keys = new Set([seededPlanKey(), 'testing']);
    for (const r of await sql('select key from platform.plans')) keys.add(String(r.key));
    expect(keys.size).toBeGreaterThan(1);
    const got = await rolledBack('admin', async (c) => {
      const out: Record<string, number | string> = {};
      for (const key of keys) {
        out[key] = await presetCode(c, preset({ preset: `plan:${key}` }));
      }
      return out;
    });
    expect(Object.entries(got).filter(([, v]) => v !== 1)).toEqual([]);
  });

  it('the primary key refuses a second row of one preset, module and key', async () => {
    const name = presetName('dup');
    const got = await rolledBack('admin', async (c) => [
      await presetCode(c, preset({ preset: name })),
      await presetCode(c, preset({ preset: name, value: { n: 2 } })),
      await presetCode(c, preset({ preset: name, module: 'other' })),
      await presetCode(c, preset({ preset: name, key: 'reply.length' })),
      await presetCode(c, preset()),
    ]);
    expect(got).toEqual([1, UNIQUE, 1, 1, 1]);
  });

  it('erp_client gets 42501 on platform.module_setting_presets for every verb', async () => {
    for (const text of [
      'select 1 from platform.module_setting_presets',
      `insert into platform.module_setting_presets (preset, module, key, value)
       values ('cf', 'test', 'k', '1'::jsonb)`,
      'update platform.module_setting_presets set value = value',
      'delete from platform.module_setting_presets',
    ]) {
      expect(await failure(sql(text, [], 'client')), text).toBe(DENIED);
    }
  });

  it('tenant_overrides.setting_preset takes a named preset or null, never a plan preset', async () => {
    const t = await createTestTenant();
    const got = await rolledBack('admin', async (c) => {
      const set = async (value: string | null) => {
        await c.query('savepoint attempt');
        try {
          await c.query(
            `insert into platform.tenant_overrides (tenant_id, setting_preset) values ($1::uuid, $2)
             on conflict (tenant_id) do update set setting_preset = excluded.setting_preset`,
            [t.tenantId, value],
          );
          await c.query('release savepoint attempt');
          return 1;
        } catch (e) {
          await c.query('rollback to savepoint attempt');
          return String((e as { code?: unknown }).code ?? e);
        }
      };
      const out: Record<string, number | string> = {};
      for (const value of [
        'plan:standard',
        'plan:testing',
        '',
        'Staff',
        '1staff',
        'staff.pick',
        'p'.repeat(41),
      ]) {
        out[`bad ${value}`] = await set(value);
      }
      for (const value of [null, 'p', 'p'.repeat(40), 'staff-pick_2']) {
        out[`good ${value}`] = await set(value);
      }
      return out;
    });
    expect(got).toEqual({
      'bad plan:standard': CHECK,
      'bad plan:testing': CHECK,
      'bad ': CHECK,
      'bad Staff': CHECK,
      'bad 1staff': CHECK,
      'bad staff.pick': CHECK,
      [`bad ${'p'.repeat(41)}`]: CHECK,
      'good null': 1,
      'good p': 1,
      [`good ${'p'.repeat(40)}`]: 1,
      'good staff-pick_2': 1,
    });
  });
});

describe('the module setting preset functions, as erp_client', () => {
  it('are security definer with pg_temp last, granted to erp_client and erp_admin by name only', async () => {
    const rows = await sql(
      `select p.proname::text as name, p.prosecdef as definer,
              pg_get_userbyid(p.proowner)::text as owner,
              array_to_string(p.proconfig, ';') as config,
              has_function_privilege('erp_client', p.oid, 'EXECUTE') as client,
              has_function_privilege('erp_admin', p.oid, 'EXECUTE') as admin,
              coalesce((select bool_or(a.grantee = 0) from aclexplode(p.proacl) a), false)
                as public
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'platform_api' and p.proname like 'module\\_setting\\_preset%'
        order by 1`,
    );
    expect(rows.map((r) => r.name)).toEqual(NAMES);
    for (const r of rows) {
      expect(r, String(r.name)).toMatchObject({
        definer: true,
        owner: 'erp_migrator',
        config: 'search_path=pg_catalog, platform, pg_temp',
        client: true,
        admin: true,
        public: false,
      });
    }
  });

  it('module_setting_presets_of answers only the named preset’s rows, by module and key', async () => {
    const [mine, other] = [presetName('mine'), presetName('other')];
    try {
      for (const [p, module, key, value] of [
        [mine, 'reply', 'tone', '"warm"'],
        [mine, 'crm', 'lead.score', '{"min": 3}'],
        [mine, 'crm', 'lead.age', '7'],
        [other, 'crm', 'lead.age', '9'],
        [`plan:${mine}`, 'crm', 'lead.age', '11'],
      ] as const) {
        await sql(
          `insert into platform.module_setting_presets (preset, module, key, value)
           values ($1, $2, $3, $4::jsonb)`,
          [p, module, key, value],
          'admin',
        );
      }
      expect(await pa().module_setting_presets_of(mine)).toEqual([
        { module: 'crm', key: 'lead.age', value: 7 },
        { module: 'crm', key: 'lead.score', value: { min: 3 } },
        { module: 'reply', key: 'tone', value: 'warm' },
      ]);
      expect(await pa().module_setting_presets_of(other)).toEqual([
        { module: 'crm', key: 'lead.age', value: 9 },
      ]);
      expect(await pa().module_setting_presets_of(`plan:${mine}`)).toEqual([
        { module: 'crm', key: 'lead.age', value: 11 },
      ]);
      expect(await pa().module_setting_presets_of(presetName('unknown'))).toEqual([]);
      expect(await pa().module_setting_presets_of('%')).toEqual([]);
    } finally {
      await sql(
        'delete from platform.module_setting_presets where preset = any($1::text[])',
        [[mine, other, `plan:${mine}`]],
        'admin',
      );
    }
  });

  it('module_setting_preset_name: null without an assignment, the assigned name, null for an unknown tenant', async () => {
    const [a, b] = [await createTestTenant(), await createTestTenant()];
    // No overrides row.
    expect(await pa().module_setting_preset_name(a.tenantId)).toBeNull();
    // An overrides row without a preset.
    await sql(
      'insert into platform.tenant_overrides (tenant_id) values ($1::uuid)',
      [a.tenantId],
      'admin',
    );
    expect(await pa().module_setting_preset_name(a.tenantId)).toBeNull();
    // The assigned name, of that tenant only.
    const name = presetName('assigned');
    await sql(
      'update platform.tenant_overrides set setting_preset = $2 where tenant_id = $1::uuid',
      [a.tenantId, name],
      'admin',
    );
    expect(await pa().module_setting_preset_name(a.tenantId)).toBe(name);
    expect(await pa().module_setting_preset_name(b.tenantId)).toBeNull();
    const other = presetName('other');
    await sql(
      `insert into platform.tenant_overrides (tenant_id, setting_preset) values ($1::uuid, $2)`,
      [b.tenantId, other],
      'admin',
    );
    expect(await pa().module_setting_preset_name(b.tenantId)).toBe(other);
    expect(await pa().module_setting_preset_name(a.tenantId)).toBe(name);
    // An unknown tenant.
    expect(await pa().module_setting_preset_name(newTenantId())).toBeNull();
    // As the admin role too (staff read the assignment back).
    expect(await pa('admin').module_setting_preset_name(a.tenantId)).toBe(name);
  });
});
