// The script tables (T19AS09, docs/design/part-19.md 3.1): the six platform tables of migration
// 1900, read and written as the migrator, and `tenant.script_invocations` of tenant migration
// 1910, written as erp_client inside a tenant context. Each check refuses a bad value, each unique
// key refuses a duplicate, the settings row exists, the cascades hold, and erp_client holds
// nothing on any `platform.script*` table.
import { describe, expect, it } from 'vitest';
import type { JsonObject } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import {
  createTestTenant,
  newTenantId,
  purgeTenant,
  tenantDatabases,
  withConn,
} from '../src/testing.ts';
import { countOrCode, insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK = '23514';
const UNIQUE = '23505';
const DENIED = '42501';
const PLATFORM_TABLES = [
  'scripts',
  'script_versions',
  'script_tenant_policy',
  'script_settings',
  'script_deployments',
  'script_operations',
];

/** Runs a statement as the migrator on the platform in a savepoint: its row count or SQLSTATE. */
const platformCode = (text: string, params: unknown[] = []): Promise<number | string> =>
  withConn('migrator', 'platform', async (c) => {
    await c.query('begin');
    const out = await countOrCode(
      c,
      `with i as (${text} returning 1) select count(*)::int as n from i`,
      params,
    );
    await c.query('rollback');
    return out;
  });

/** Insert of a `platform.<table>` row given as JSON (columns cast by PostgreSQL). */
const put = (table: string, row: JsonObject): Promise<number | string> => {
  const cols = Object.keys(row).join(', ');
  return platformCode(
    `insert into platform.${table} (${cols})
     select ${cols} from jsonb_populate_record(null::platform.${table}, $1::jsonb)`,
    [JSON.stringify(row)],
  );
};

const script = (tenantId: string, over: JsonObject = {}): JsonObject => ({
  id: newId(),
  tenant_id: tenantId,
  key: 'sync_orders',
  name: 'Sync orders',
  purpose: 'Copies new orders to the warehouse system.',
  created_by: newId(),
  updated_by: newId(),
  ...over,
});
const version = (scriptId: string, tenantId: string, over: JsonObject = {}): JsonObject => ({
  id: newId(),
  script_id: scriptId,
  tenant_id: tenantId,
  number: 1,
  state: 'draft',
  source: 'export default () => {}',
  author_id: newId(),
  author_name: 'Ada',
  ...over,
});
const operation = (tenantId: string, over: JsonObject = {}): JsonObject => ({
  id: newId(),
  tenant_id: tenantId,
  kind: 'test',
  requested_by: newId(),
  ...over,
});

/** A tenant with one script, as the migrator (committed; removed with the tenant at the end). */
async function seedScript(tenantId: string, over: JsonObject = {}): Promise<string> {
  const row = script(tenantId, over);
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.scripts (id, tenant_id, key, name, purpose, created_by, updated_by)
       values ($1::uuid, $2::uuid, $3, $4, $5, $6::uuid, $7::uuid)`,
      [row.id, tenantId, row.key, row.name, row.purpose, row.created_by, row.updated_by],
    ),
  );
  return String(row.id);
}

describe('the checks of the platform script tables', () => {
  const tenantId = newId();
  /** A script row of a tenant that exists, inserted inside the savepoint the helper opens. */
  const withScript = async (
    table: string,
    make: (scriptId: string, tenantId: string) => JsonObject,
  ): Promise<number | string> => {
    const t = await createTestTenant();
    const row = script(t.tenantId);
    return withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      const s = insertParts('scripts', row);
      await c.query(s.text, s.params);
      const body = make(String(row.id), t.tenantId);
      const i = insertParts(table, body);
      const out = await countOrCode(
        c,
        `with i as (${i.text} returning 1) select count(*)::int as n from i`,
        i.params,
      );
      await c.query('rollback');
      return out;
    });
  };
  const insertParts = (table: string, row: JsonObject) => {
    const cols = Object.keys(row).join(', ');
    return {
      text: `insert into platform.${table} (${cols})
             select ${cols} from jsonb_populate_record(null::platform.${table}, $1::jsonb)`,
      params: [JSON.stringify(row)],
    };
  };

  const badScripts: [string, JsonObject][] = [
    ['a key that starts with a digit', { key: '1abc' }],
    ['a key of one character', { key: 'a' }],
    ['a key of 41 characters', { key: `a${'b'.repeat(40)}` }],
    ['a key with an upper case letter', { key: 'Sync' }],
    ['a key with a hyphen', { key: 'sync-orders' }],
    ['an empty name', { name: '' }],
    ['a name of 101 characters', { name: 'n'.repeat(101) }],
    ['an empty purpose', { purpose: '' }],
    ['a purpose of 1,001 characters', { purpose: 'p'.repeat(1001) }],
    ['a version of 0', { version: 0 }],
  ];
  it.each(badScripts)('platform.scripts refuses %s', async (_what, over) => {
    const t = await createTestTenant();
    expect(await put('scripts', script(t.tenantId, over))).toBe(CHECK);
  });

  it('platform.scripts accepts its limits', async () => {
    const t = await createTestTenant();
    for (const over of [
      { key: 'ab' },
      { key: `a${'b'.repeat(39)}` },
      { name: 'n'.repeat(100) },
      { purpose: 'p'.repeat(1000) },
    ]) {
      expect(await put('scripts', script(t.tenantId, over))).toBe(1);
    }
  });

  const badVersions: [string, JsonObject][] = [
    ['a number of 0', { number: 0 }],
    ['an unknown state', { state: 'published' }],
    ['a source over 102,400 bytes', { source: 'x'.repeat(102401) }],
    ['a compiled over 204,800 bytes', { compiled: 'x'.repeat(204801) }],
    ['an unknown approval', { approval: 'first_staff' }],
  ];
  it.each(badVersions)('platform.script_versions refuses %s', async (_what, over) => {
    expect(await withScript('script_versions', (s, t) => version(s, t, over))).toBe(CHECK);
  });

  it('platform.script_versions accepts its limits, the states and a null compiled', async () => {
    for (const over of [
      { source: 'x'.repeat(102400) },
      { compiled: 'x'.repeat(204800) },
      { compiled: null },
      { approval: 'second_staff' },
      { approval: 'step_up' },
      { member_id: newId() },
      ...['draft', 'submitted', 'approved', 'active', 'superseded', 'refused', 'withdrawn'].map(
        (state) => ({ state }),
      ),
    ]) {
      expect(await withScript('script_versions', (s, t) => version(s, t, over)), String(over)).toBe(
        1,
      );
    }
  });

  it('platform.script_versions has member_id and no grant_id, and the design defaults', async () => {
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query<{ column_name: string }>(
        `select column_name::text from information_schema.columns
          where table_schema = 'platform' and table_name = 'script_versions'`,
      ),
    );
    const names = rows.map((r) => r.column_name);
    expect(names).toContain('member_id');
    expect(names).not.toContain('grant_id');
    const t = await createTestTenant();
    const sid = await seedScript(t.tenantId);
    const vid = newId();
    const got = await withConn('migrator', 'platform', async (c) => {
      await c.query(
        `insert into platform.script_versions
           (id, script_id, tenant_id, number, state, source, author_id, author_name)
         values ($1::uuid, $2::uuid, $3::uuid, 1, 'draft', 's', $4::uuid, 'Ada')`,
        [vid, sid, t.tenantId, newId()],
      );
      return c.query(
        `select diagnostics, sdk_version, connections, limits, flagged from platform.script_versions
          where id = $1::uuid`,
        [vid],
      );
    });
    expect(got[0]).toEqual({
      diagnostics: [],
      sdk_version: 1,
      connections: [],
      limits: {},
      flagged: false,
    });
  });

  it('platform.script_tenant_policy refuses a reason under 10 characters (after trimming)', async () => {
    const t = await createTestTenant();
    const row = (reason: string) => ({
      tenant_id: t.tenantId,
      blocked: true,
      reason,
      set_by: newId(),
    });
    expect(await put('script_tenant_policy', row('too short'))).toBe(CHECK);
    expect(await put('script_tenant_policy', row('   abcdefghi   '))).toBe(CHECK);
    expect(await put('script_tenant_policy', row('abcdefghij'))).toBe(1);
  });

  it('platform.script_settings holds the row (1, null) and refuses any other id', async () => {
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query('select id, two_person_since from platform.script_settings'),
    );
    expect(rows).toEqual([{ id: 1, two_person_since: null }]);
    expect(await put('script_settings', { id: 2 })).toBe(CHECK);
    expect(await put('script_settings', { id: 1 })).toBe(UNIQUE);
  });

  const badOperations: [string, JsonObject][] = [
    ['an unknown kind', { kind: 'deploy' }],
    ['an unknown state', { state: 'cancelled' }],
    ['a result over 131,072 bytes', { result: { text: 'x'.repeat(131072) } }],
  ];
  it.each(badOperations)('platform.script_operations refuses %s', async (_what, over) => {
    expect(await put('script_operations', operation(tenantId, over))).toBe(CHECK);
  });

  it('platform.script_operations accepts every kind and state, and a result at the limit', async () => {
    for (const over of [
      ...['activate', 'test', 'notice'].map((kind) => ({ kind })),
      ...['queued', 'running', 'done', 'failed'].map((state) => ({ state })),
      // `{"text": "..."}` is 12 bytes besides the text.
      { result: { text: 'x'.repeat(131072 - 12) } },
    ]) {
      expect(await put('script_operations', operation(tenantId, over)), String(over)).toBe(1);
    }
  });

  it('platform.script_operations and script_deployments have no foreign key', async () => {
    const t = newId();
    expect(await put('script_operations', operation(t))).toBe(1);
    expect(
      await put('script_deployments', { name: 'erp-s-x', tenant_id: t, version_id: newId() }),
    ).toBe(1);
  });
});

describe('the unique keys of the platform script tables', () => {
  it('refuse a second script key in one tenant, not in another', async () => {
    const [a, b] = [await createTestTenant(), await createTestTenant()];
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      const ins = async (tenantId: string) => {
        const row = script(tenantId);
        const { text, params } = {
          text: `insert into platform.scripts (id, tenant_id, key, name, purpose, created_by, updated_by)
                 values ($1::uuid, $2::uuid, $3, 'n', 'p', $4::uuid, $4::uuid)`,
          params: [row.id, tenantId, row.key, newId()],
        };
        return countOrCode(
          c,
          `with i as (${text} returning 1) select count(*)::int as n from i`,
          params,
        );
      };
      expect([await ins(a.tenantId), await ins(a.tenantId), await ins(b.tenantId)]).toEqual([
        1,
        UNIQUE,
        1,
      ]);
      await c.query('rollback');
    });
  });

  it('refuse a second number of one script, and a second open version', async () => {
    const t = await createTestTenant();
    const sid = await seedScript(t.tenantId);
    const other = await seedScript(t.tenantId, { key: 'other_script' });
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      const ins = (scriptId: string, number: number, state: string) =>
        countOrCode(
          c,
          `with i as (insert into platform.script_versions
                        (id, script_id, tenant_id, number, state, source, author_id, author_name)
                      values ($1::uuid, $2::uuid, $3::uuid, $4, $5, 's', $6::uuid, 'Ada')
                      returning 1)
           select count(*)::int as n from i`,
          [newId(), scriptId, t.tenantId, number, state, newId()],
        );
      const codes = [
        await ins(sid, 1, 'active'),
        // Same number of the same script.
        await ins(sid, 1, 'superseded'),
        // One open version per script: draft, then submitted and approved are refused.
        await ins(sid, 2, 'draft'),
        await ins(sid, 3, 'submitted'),
        await ins(sid, 4, 'approved'),
        // Closed states repeat freely; another script has its own open version.
        await ins(sid, 5, 'refused'),
        await ins(sid, 6, 'withdrawn'),
        await ins(other, 1, 'draft'),
      ];
      await c.query('rollback');
      expect(codes).toEqual([1, UNIQUE, 1, UNIQUE, UNIQUE, 1, 1, 1]);
    });
  });

  it('refuse a second policy row and a second deployment name', async () => {
    const t = await createTestTenant();
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      const run = (text: string, params: unknown[]) =>
        countOrCode(c, `with i as (${text} returning 1) select count(*)::int as n from i`, params);
      const policy = `insert into platform.script_tenant_policy (tenant_id, blocked, reason, set_by)
                      values ($1::uuid, true, 'abuse of the sandbox', $2::uuid)`;
      const dep = `insert into platform.script_deployments (name, tenant_id, version_id)
                   values ('erp-s-1', $1::uuid, $2::uuid)`;
      const codes = [
        await run(policy, [t.tenantId, newId()]),
        await run(policy, [t.tenantId, newId()]),
        await run(dep, [t.tenantId, newId()]),
        await run(dep, [t.tenantId, newId()]),
      ];
      await c.query('rollback');
      expect(codes).toEqual([1, UNIQUE, 1, UNIQUE]);
    });
  });
});

describe('the indexes and cascades of the platform script tables', () => {
  it('have the indexes of the design', async () => {
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query<{ name: string; def: string }>(
        `select indexname::text as name, indexdef::text as def from pg_indexes
          where schemaname = 'platform' and tablename like 'script\\_%' order by 1`,
      ),
    );
    const defs = Object.fromEntries(rows.map((r) => [r.name, r.def.replace(/^.* USING /, '')]));
    expect(defs).toMatchObject({
      script_versions_open_idx:
        "btree (script_id) WHERE (state = ANY (ARRAY['draft'::text, 'submitted'::text, 'approved'::text]))",
      script_versions_tenant_idx: 'btree (tenant_id, script_id)',
      script_deployments_live_idx: 'btree (deployed_at) WHERE (removed_at IS NULL)',
      script_operations_due_idx: 'btree (state, created_at)',
      script_operations_tenant_idx: 'btree (tenant_id, created_at DESC)',
    });
    expect(rows.find((r) => r.name === 'script_versions_open_idx')?.def).toMatch(/UNIQUE/);
  });

  it('deleting a tenant removes its scripts, versions and policy and no other tenant’s', async () => {
    const [a, b] = [await createTestTenant(), await createTestTenant()];
    const [sa, sb] = [await seedScript(a.tenantId), await seedScript(b.tenantId)];
    const counts = (tenantId: string) =>
      withConn('migrator', 'platform', async (c) => {
        const n = async (table: string) =>
          (
            await c.query<{ n: number }>(
              `select count(*)::int as n from platform.${table} where tenant_id = $1::uuid`,
              [tenantId],
            )
          )[0]?.n;
        return [await n('scripts'), await n('script_versions'), await n('script_tenant_policy')];
      });
    await withConn('migrator', 'platform', async (c) => {
      for (const [tenantId, scriptId] of [
        [a.tenantId, sa],
        [b.tenantId, sb],
      ] as const) {
        await c.query(
          `insert into platform.script_versions
             (id, script_id, tenant_id, number, state, source, author_id, author_name)
           values ($1::uuid, $2::uuid, $3::uuid, 1, 'draft', 's', $4::uuid, 'Ada')`,
          [newId(), scriptId, tenantId, newId()],
        );
        await c.query(
          `insert into platform.script_tenant_policy (tenant_id, blocked, reason, set_by)
           values ($1::uuid, true, 'abuse of the sandbox', $2::uuid)`,
          [tenantId, newId()],
        );
      }
    });
    expect(await counts(a.tenantId)).toEqual([1, 1, 1]);
    await withConn('migrator', 'platform', async (c) => {
      await c.query('delete from platform.tenant_domains where tenant_id = $1::uuid', [a.tenantId]);
      await c.query('delete from platform.tenants where id = $1::uuid', [a.tenantId]);
    });
    expect(await counts(a.tenantId)).toEqual([0, 0, 0]);
    expect(await counts(b.tenantId)).toEqual([1, 1, 1]);
  });

  it('deleting a script removes its versions only', async () => {
    const t = await createTestTenant();
    const [s1, s2] = [await seedScript(t.tenantId), await seedScript(t.tenantId, { key: 'two' })];
    await withConn('migrator', 'platform', async (c) => {
      for (const scriptId of [s1, s2]) {
        await c.query(
          `insert into platform.script_versions
             (id, script_id, tenant_id, number, state, source, author_id, author_name)
           values ($1::uuid, $2::uuid, $3::uuid, 1, 'draft', 's', $4::uuid, 'Ada')`,
          [newId(), scriptId, t.tenantId, newId()],
        );
      }
      await c.query('delete from platform.scripts where id = $1::uuid', [s1]);
      const left = await c.query<{ script_id: string }>(
        'select script_id::text from platform.script_versions where tenant_id = $1::uuid',
        [t.tenantId],
      );
      expect(left.map((r) => r.script_id)).toEqual([s2]);
    });
  });

  it('erp_client gets 42501 on select of every platform.script* table', async () => {
    const names = await withConn('migrator', 'platform', (c) =>
      c.query<{ t: string }>(
        `select tablename::text as t from pg_tables
          where schemaname = 'platform' and (tablename like 'script\\_%' or tablename = 'scripts')
          order by 1`,
      ),
    );
    expect(names.map((r) => r.t).sort()).toEqual([...PLATFORM_TABLES].sort());
    for (const { t } of names) {
      const code = await withConn('client', 'platform', async (c) => {
        await c.query('begin');
        const out = await countOrCode(c, `select count(*)::int as n from platform.${t}`);
        await c.query('rollback');
        return out;
      });
      expect(code, t).toBe(DENIED);
    }
  });
});

describe('tenant.script_invocations', () => {
  const rowOf = (tenant: string, over: JsonObject = {}): JsonObject => {
    const make = tenantRows.script_invocations;
    if (make === undefined) throw new Error('no row factory for script_invocations');
    return { ...make(tenant).row, ...over };
  };
  const code = (c: Parameters<typeof countOrCode>[0], row: JsonObject) => {
    const { text, params } = insertSql('script_invocations', row);
    return countOrCode(
      c,
      `with i as (${text} returning 1) select count(*)::int as n from i`,
      params,
    );
  };

  const bad: [string, JsonObject][] = [
    ['an unknown trigger', { trigger: 'webhook' }],
    ['an unknown status', { status: 'done' }],
    ['an error_detail of 501 characters', { error_detail: 'e'.repeat(501) }],
    ['an output over 1 MB', { output: { text: 'x'.repeat(1048576) } }],
    ['a script_key of 41 characters', { script_key: 'k'.repeat(41) }],
    ['a trigger_ref of 101 characters', { trigger_ref: 'r'.repeat(101) }],
  ];
  it.each(bad)('refuses %s', async (_what, over) => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, (c) => code(c, rowOf(tenant, over)));
      expect(got, id).toBe(CHECK);
    }
  });

  it('accepts every limit and every value, and gives the defaults', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const out = await inTenant('client', target, tenant, async (c) => {
        const codes: (number | string)[] = [];
        for (const over of [
          ...['workflow', 'datasource', 'test'].map((trigger) => ({ trigger })),
          ...['running', 'ok', 'error', 'timeout', 'limit', 'refused', 'lost'].map((status) => ({
            status,
          })),
          { error_detail: 'e'.repeat(500) },
          // `{"text": "..."}` is 12 bytes besides the text.
          { output: { text: 'x'.repeat(1048576 - 12) } },
          { script_key: 'k'.repeat(40) },
          { trigger_ref: 'r'.repeat(100) },
          { trigger_ref: null, error_detail: null, output: null, logs: ['a line'] },
        ]) {
          codes.push(await code(c, rowOf(tenant, over)));
        }
        const row = rowOf(tenant);
        await c.query(
          insertSql('script_invocations', row).text,
          insertSql('script_invocations', row).params,
        );
        const [d] = await c.query(
          `select status, read_only, api_calls, connector_calls, input_bytes, output_bytes, hosts,
                  token_hash, finished_at, logs
             from tenant.script_invocations where id = $1::uuid`,
          [row.id],
        );
        return { codes, d };
      });
      expect(out.codes, id).toEqual(out.codes.map(() => 1));
      expect(out.codes.length, id).toBe(15);
      expect(out.d, id).toEqual({
        status: 'running',
        read_only: false,
        api_calls: 0,
        connector_calls: 0,
        input_bytes: 0,
        output_bytes: 0,
        hosts: [],
        token_hash: null,
        finished_at: null,
        logs: null,
      });
    }
  });

  it('refuses a second row with one id in one tenant, not in another', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const row = rowOf(a);
      const own = await inTenant('client', target, a, async (c) => [
        await code(c, row),
        await code(c, row),
      ]);
      const theirs = await inTenant('client', target, b, (c) => code(c, { ...row, tenant_id: b }));
      expect([...own, theirs], id).toEqual([1, UNIQUE, 1]);
    }
  });

  it('has the indexes of the design, a key that starts with tenant_id and no foreign key', async () => {
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query<{ name: string; def: string }>(
          `select indexname::text as name, indexdef::text as def from pg_indexes
            where schemaname = 'tenant' and tablename = 'script_invocations' order by 1`,
        ),
      );
      const defs = Object.fromEntries(rows.map((r) => [r.name, r.def.replace(/^.* USING /, '')]));
      expect(defs, id).toMatchObject({
        script_invocations_list_idx: 'btree (tenant_id, script_id, started_at DESC, id)',
        script_invocations_time_idx: 'btree (tenant_id, started_at)',
        script_invocations_ref_idx:
          'btree (tenant_id, trigger_ref) WHERE (trigger_ref IS NOT NULL)',
      });
      const [k] = await withConn('migrator', target, (c) =>
        c.query<{ key: string; fks: number; rls: boolean }>(
          `select (select a.attname::text from pg_index i
                     join pg_attribute a on a.attrelid = c.oid and a.attnum = i.indkey[0]
                    where i.indrelid = c.oid and i.indisprimary) as key,
                  (select count(*)::int from pg_constraint o
                    where o.conrelid = c.oid and o.contype = 'f') as fks,
                  c.relrowsecurity as rls
             from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'tenant' and c.relname = 'script_invocations'`,
        ),
      );
      expect(k, id).toEqual({ key: 'tenant_id', fks: 0, rls: true });
    }
  });

  it('a row written in tenant A is invisible in the context of tenant B', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      await inTenant('client', target, a, (c) => code(c, rowOf(a)), true);
      const count = (tenant: string) =>
        inTenant('client', target, tenant, async (c) => {
          const rows = await c.query<{ n: number }>(
            'select count(*)::int as n from tenant.script_invocations',
          );
          return rows[0]?.n;
        });
      expect([await count(a), await count(b)], id).toEqual([1, 0]);
    }
    await purgeTenant(a);
  });
});
