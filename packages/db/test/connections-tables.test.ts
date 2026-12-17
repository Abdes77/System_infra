// The tables of connections and their call records (docs/design/part-08.md §3.1): each check
// refuses a bad value, the key is unique per tenant only, and row-level security keeps one
// tenant's rows from another. Every transaction runs as erp_client and is rolled back.
import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import type { JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { connectorCalls } from '../src/schema/tenant.ts';
import { newTenantId, tenantDatabases } from '../src/testing.ts';
import { insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK = '23514'; // check_violation
const UNIQUE = '23505'; // unique_violation
const SET = `select set_config('app.tenant_id', $1, true)`;

/** Inserts one row in a savepoint; answers 'accepted' or the SQLSTATE it failed with. */
async function tryInsert(c: SqlRunner, table: string, row: JsonObject): Promise<string> {
  const { text, params } = insertSql(table, row);
  await c.query('savepoint attempt');
  try {
    await c.query(text, params);
    await c.query('release savepoint attempt');
    return 'accepted';
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    return String((e as { code?: unknown }).code ?? e);
  }
}

const connection = (tenantId: string, change: JsonObject = {}): JsonObject => ({
  ...(tenantRows.integration_connections?.(tenantId).row ?? {}),
  ...change,
});
const call = (tenantId: string, change: JsonObject = {}): JsonObject => ({
  ...(tenantRows.connector_calls?.(tenantId).row ?? {}),
  ...change,
});

describe('tenant.integration_connections', () => {
  const bad: [string, JsonObject][] = [
    ['a key with an upper-case letter', { key: 'Shop' }],
    ['a key that starts with a digit', { key: '1shop' }],
    ['a key with a hyphen', { key: 'my-shop' }],
    ['a key of 41 characters', { key: `k${'a'.repeat(40)}` }],
    ['an empty name', { name: '' }],
    ['a name of 101 characters', { name: 'n'.repeat(101) }],
    ['a connector of 61 characters', { connector: 'c'.repeat(61) }],
    ['a host of 254 characters', { host: 'h'.repeat(254) }],
    ['settings that are an array', { settings: [1, 2] }],
    ['settings that are a string', { settings: 'x' }],
    ['settings over 8192 bytes', { settings: { v: 'x'.repeat(8200) } }],
    // jsonb prints `{"v": "…"}`: nine bytes around the value.
    ['settings of 8193 bytes', { settings: { v: 'x'.repeat(8193 - 9) } }],
    ['settings over 8192 bytes in fewer characters', { settings: { v: 'é'.repeat(4096) } }],
    ['an unknown status', { status: 'paused' }],
    ['version 0', { version: 0 }],
  ];

  it('takes a good row with its defaults', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const row = connection(tenant, { key: `k${'a'.repeat(39)}`, settings: { a: 1 } });
      const out = await inTenant('client', target, tenant, async (c) => {
        const code = await tryInsert(c, 'integration_connections', row);
        const [r] = await c.query(
          `select status, version, secret_names, secret_box from tenant.integration_connections
            where id = $1::uuid`,
          [row.id],
        );
        return { code, r };
      });
      expect(out, id).toEqual({
        code: 'accepted',
        r: { status: 'active', version: 1, secret_names: [], secret_box: null },
      });
    }
  });

  // The limits are the interface later tracks build on (design 10.1): a limit one tighter than
  // design 3.1 must fail here, as a limit one looser fails the refusals below.
  it('takes the largest values design 3.1 allows, counted as the design counts them', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const row = connection(tenant, {
        // Characters, not bytes: 100 letters of two bytes each.
        name: 'é'.repeat(100),
        connector: 'c'.repeat(60),
        host: 'h'.repeat(253),
        // Bytes of the jsonb text: nine around the value.
        settings: { v: 'x'.repeat(8192 - 9) },
        status: 'disabled',
      });
      const plain = connection(tenant, { key: 'plain' });
      const out = await inTenant('client', target, tenant, async (c) => {
        const codes = [
          await tryInsert(c, 'integration_connections', row),
          await tryInsert(c, 'integration_connections', plain),
        ];
        const rows = await c.query(
          `select char_length(name) as name, octet_length(settings::text) as settings, status
             from tenant.integration_connections where id = any ($1::uuid[]) order by key desc`,
          [[row.id, plain.id]],
        );
        return { codes, rows };
      });
      expect(out, id).toEqual({
        codes: ['accepted', 'accepted'],
        rows: [
          { name: 100, settings: 8192, status: 'disabled' },
          // A row that names no settings gets the empty object.
          { name: 'Test connection'.length, settings: 2, status: 'active' },
        ],
      });
    }
  });

  it.each(bad)('refuses %s', async (_what, change) => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const code = await inTenant('client', target, tenant, (c) =>
        tryInsert(c, 'integration_connections', connection(tenant, change)),
      );
      expect(code, id).toBe(CHECK);
    }
  });

  it('keeps the key unique per tenant and allows the same key in two tenants', async () => {
    const a = newTenantId();
    const b = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const codes = await inTenant('client', target, a, async (c) => {
        const first = await tryInsert(c, 'integration_connections', connection(a, { key: 'shop' }));
        const again = await tryInsert(c, 'integration_connections', connection(a, { key: 'shop' }));
        await c.query(SET, [b]);
        const other = await tryInsert(c, 'integration_connections', connection(b, { key: 'shop' }));
        return [first, again, other];
      });
      expect(codes, id).toEqual(['accepted', UNIQUE, 'accepted']);
    }
  });
});

describe('tenant.connector_calls', () => {
  const bad: [string, JsonObject][] = [
    ['an unknown source', { source: 'button' }],
    ['a path of 501 characters', { path: `/${'p'.repeat(500)}` }],
  ];

  it('takes a good row with its defaults and a path of 500 characters', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const row = call(tenant, {
        source: 'workflow',
        run_id: newId(),
        path: `/${'p'.repeat(499)}`,
      });
      const out = await inTenant('client', target, tenant, async (c) => {
        const code = await tryInsert(c, 'connector_calls', row);
        const [r] = await c.query(
          `select request_bytes, response_bytes, at is not null as has_at
             from tenant.connector_calls where id = $1::uuid`,
          [row.id],
        );
        return { code, r };
      });
      expect(out, id).toEqual({
        code: 'accepted',
        r: { request_bytes: 0, response_bytes: 0, has_at: true },
      });
    }
  });

  it.each(bad)('refuses %s', async (_what, change) => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const code = await inTenant('client', target, tenant, (c) =>
        tryInsert(c, 'connector_calls', call(tenant, change)),
      );
      expect(code, id).toBe(CHECK);
    }
  });
});

// TINTS01 (3752): after every migration the call source check takes each source known, so a
// call of a sync rule (`integrations`) and of the inbox (`inbox`, TINB2) is recorded; the Drizzle
// description lists the same values.
describe('the call sources of tenant.connector_calls', () => {
  const SOURCES = ['test', 'workflow', 'inbox', 'integrations'];
  const quoted = (text: string): string[] =>
    [...text.matchAll(/'([a-z_]+)'/g)].map((m) => m[1] ?? '').sort();

  it('takes test, workflow, inbox and integrations, and refuses button', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const codes = await inTenant('client', target, tenant, async (c) => {
        const out: string[] = [];
        for (const source of [...SOURCES, 'button']) {
          out.push(await tryInsert(c, 'connector_calls', call(tenant, { source })));
        }
        return out;
      });
      expect(codes, id).toEqual(['accepted', 'accepted', 'accepted', 'accepted', CHECK]);
    }
  });

  it('is validated in the database and matches the Drizzle check', async () => {
    const check = getTableConfig(connectorCalls).checks.find(
      (k) => k.name === 'connector_calls_source_check',
    );
    const chunks = (check?.value.queryChunks ?? [])
      .map((chunk) =>
        typeof chunk === 'object' && chunk !== null && 'value' in chunk
          ? String((chunk as { value: unknown }).value)
          : '',
      )
      .join('');
    expect(quoted(chunks)).toEqual([...SOURCES].sort());
    for (const { id, target } of tenantDatabases()) {
      const [r] = await inTenant('client', target, null, (c) =>
        c.query<{ def: string; validated: boolean }>(
          `select pg_get_constraintdef(k.oid) as def, k.convalidated as validated
             from pg_constraint k
            where k.conname = 'connector_calls_source_check'
              and k.conrelid = 'tenant.connector_calls'::regclass`,
        ),
      );
      expect(r?.validated, id).toBe(true);
      expect(quoted(r?.def ?? ''), id).toEqual([...SOURCES].sort());
    }
  });
});

describe('row-level security of both tables', () => {
  it("does not read B's rows with A's tenant set", async () => {
    const a = newTenantId();
    const b = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const seen = await inTenant('client', target, b, async (c) => {
        const inserted = [
          await tryInsert(c, 'integration_connections', connection(b)),
          await tryInsert(c, 'connector_calls', call(b)),
        ];
        const count = async (): Promise<number[]> => {
          const out: number[] = [];
          for (const table of ['integration_connections', 'connector_calls']) {
            const [r] = await c.query<{ n: number }>(
              `select count(*)::int as n from tenant.${table} where tenant_id = $1::uuid`,
              [b],
            );
            out.push(Number(r?.n));
          }
          return out;
        };
        const asB = await count();
        await c.query(SET, [a]);
        const asA = await count();
        return { inserted, asB, asA };
      });
      expect(seen, id).toEqual({
        inserted: ['accepted', 'accepted'],
        asB: [1, 1],
        asA: [0, 0],
      });
    }
  });
});
