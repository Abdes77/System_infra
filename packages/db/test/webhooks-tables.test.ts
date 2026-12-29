// The two webhook tables (docs/design/part-09.md §3.2, 0930_webhooks): each check refuses a bad
// value, the defaults, one delivery per endpoint and event, the same ids in two tenants, and no
// row of another tenant. Every transaction runs as erp_client and is rolled back.
import { describe, expect, it } from 'vitest';
import type { JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { newTenantId, tenantDatabases } from '../src/testing.ts';
import { DENIED, insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK = '23514'; // check_violation
const UNIQUE = '23505'; // unique_violation
const NOT_NULL = '23502'; // not_null_violation
const SET = `select set_config('app.tenant_id', $1, true)`;
const TABLES = ['webhook_endpoints', 'webhook_deliveries'] as const;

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

const endpoint = (tenantId: string, change: JsonObject = {}): JsonObject => ({
  ...(tenantRows.webhook_endpoints?.(tenantId).row ?? {}),
  ...change,
});
const delivery = (tenantId: string, change: JsonObject = {}): JsonObject => ({
  ...(tenantRows.webhook_deliveries?.(tenantId).row ?? {}),
  ...change,
});

const events = (n: number): string[] => Array.from({ length: n }, (_, i) => `record.topic${i}`);
const url = (length: number): string => `https://${'u'.repeat(length - 'https://'.length)}`;

/** The SQLSTATE of one insert of `row` in every tenant database of this run. */
async function refused(tenant: string, table: string, row: JsonObject, expected: string) {
  for (const { id, target } of tenantDatabases()) {
    const code = await inTenant('client', target, tenant, (c) => tryInsert(c, table, row));
    expect(code, id).toBe(expected);
  }
}

describe('tenant.webhook_endpoints', () => {
  const bad: [string, JsonObject][] = [
    ['an empty name', { name: '' }],
    ['a name of 101 characters', { name: 'n'.repeat(101) }],
    ['an http url', { url: 'http://hooks.example.com/in' }],
    ['a url with no scheme', { url: 'hooks.example.com/in' }],
    ['a url that only holds https:// later', { url: 'ftp://x/https://' }],
    ['a url of 2001 characters', { url: url(2001) }],
    ['no event', { events: [] }],
    ['21 events', { events: events(21) }],
    ['an unknown status', { status: 'deleted' }],
    ['an unknown paused reason', { status: 'paused', paused_reason: 'tired' }],
  ];

  it('takes a good row with its defaults', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const row = endpoint(tenant);
      const out = await inTenant('client', target, tenant, async (c) => {
        const code = await tryInsert(c, 'webhook_endpoints', row);
        const [r] = await c.query(
          `select status, consecutive_failures, version, type_ids, previous_until, paused_reason,
                  url_since is not null as has_url_since, created_at is not null as has_created,
                  updated_at is not null as has_updated, created_by, updated_by
             from tenant.webhook_endpoints where id = $1::uuid`,
          [row.id],
        );
        return { code, r };
      });
      expect(out, id).toEqual({
        code: 'accepted',
        r: {
          status: 'active',
          consecutive_failures: 0,
          version: 1,
          type_ids: null,
          previous_until: null,
          paused_reason: null,
          has_url_since: true,
          has_created: true,
          has_updated: true,
          created_by: null,
          updated_by: null,
        },
      });
    }
  });

  // The limits are the interface later steps build on: one tighter than design 3.2 must fail
  // here, as one looser fails the refusals below.
  it('takes the largest values and every status and paused reason', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const rows = [
        // Characters, not bytes: 100 letters of two bytes each.
        endpoint(tenant, { name: 'é'.repeat(100), url: url(2000), events: events(20) }),
        endpoint(tenant, { status: 'paused', paused_reason: 'failing', type_ids: [newId()] }),
        endpoint(tenant, { status: 'paused', paused_reason: 'role_gone' }),
        endpoint(tenant, { status: 'disabled' }),
      ];
      const codes = await inTenant('client', target, tenant, async (c) => {
        const out: string[] = [];
        for (const row of rows) out.push(await tryInsert(c, 'webhook_endpoints', row));
        return out;
      });
      expect(codes, id).toEqual(['accepted', 'accepted', 'accepted', 'accepted']);
    }
  });

  it.each(bad)('refuses %s', async (_what, change) => {
    const tenant = newTenantId();
    await refused(tenant, 'webhook_endpoints', endpoint(tenant, change), CHECK);
  });

  it.each(['name', 'url', 'host', 'events', 'role_id', 'secret_box'])(
    'refuses a row without %s',
    async (column) => {
      const tenant = newTenantId();
      const row = endpoint(tenant, { [column]: null });
      await refused(tenant, 'webhook_endpoints', row, NOT_NULL);
    },
  );
});

describe('tenant.webhook_deliveries', () => {
  const bad: [string, JsonObject][] = [
    ['an unknown status', { status: 'sending' }],
    ['an eighth attempt', { attempts: 8 }],
  ];

  it('takes a good row with its defaults', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const row = delivery(tenant);
      const out = await inTenant('client', target, tenant, async (c) => {
        const code = await tryInsert(c, 'webhook_deliveries', row);
        const [r] = await c.query(
          `select status, attempts, type_id, record_id, next_at, outbox_id, last_status, last_code,
                  last_ms, payload_bytes, finished_at, delivered_at,
                  created_at is not null as has_created
             from tenant.webhook_deliveries where id = $1::uuid`,
          [row.id],
        );
        return { code, r };
      });
      expect(out, id).toEqual({
        code: 'accepted',
        r: {
          status: 'queued',
          attempts: 0,
          type_id: null,
          record_id: null,
          next_at: null,
          outbox_id: null,
          last_status: null,
          last_code: null,
          last_ms: null,
          payload_bytes: null,
          finished_at: null,
          delivered_at: null,
          has_created: true,
        },
      });
    }
  });

  it('takes every status and a seventh attempt', async () => {
    const tenant = newTenantId();
    const statuses = ['queued', 'held', 'delivered', 'failed', 'skipped', 'expired'];
    for (const { id, target } of tenantDatabases()) {
      const codes = await inTenant('client', target, tenant, async (c) => {
        const out: string[] = [];
        for (const status of statuses) {
          const row = delivery(tenant, { status, attempts: 7 });
          out.push(await tryInsert(c, 'webhook_deliveries', row));
        }
        return out;
      });
      expect(codes, id).toEqual(statuses.map(() => 'accepted'));
    }
  });

  it.each(bad)('refuses %s', async (_what, change) => {
    const tenant = newTenantId();
    await refused(tenant, 'webhook_deliveries', delivery(tenant, change), CHECK);
  });

  it.each(['endpoint_id', 'event_id', 'topic'])('refuses a row without %s', async (column) => {
    const tenant = newTenantId();
    const row = delivery(tenant, { [column]: null });
    await refused(tenant, 'webhook_deliveries', row, NOT_NULL);
  });

  it('keeps one delivery per endpoint and event', async () => {
    const tenant = newTenantId();
    const endpointId = newId();
    const eventId = newId();
    const change = { endpoint_id: endpointId, event_id: eventId };
    for (const { id, target } of tenantDatabases()) {
      const codes = await inTenant('client', target, tenant, async (c) => [
        await tryInsert(c, 'webhook_deliveries', delivery(tenant, change)),
        await tryInsert(c, 'webhook_deliveries', delivery(tenant, change)),
        await tryInsert(c, 'webhook_deliveries', delivery(tenant, { endpoint_id: endpointId })),
        await tryInsert(c, 'webhook_deliveries', delivery(tenant, { event_id: eventId })),
      ]);
      expect(codes, id).toEqual(['accepted', UNIQUE, 'accepted', 'accepted']);
    }
  });
});

describe('both webhook tables and two tenants', () => {
  it('allows the same ids, endpoint and event in two tenants', async () => {
    const a = newTenantId();
    const b = newTenantId();
    const endpointId = newId();
    const deliveryId = newId();
    const eventId = newId();
    const change = { id: deliveryId, endpoint_id: endpointId, event_id: eventId };
    for (const { id, target } of tenantDatabases()) {
      const codes = await inTenant('client', target, a, async (c) => {
        const insert = async (tenant: string) => [
          await tryInsert(c, 'webhook_endpoints', endpoint(tenant, { id: endpointId })),
          await tryInsert(c, 'webhook_deliveries', delivery(tenant, change)),
        ];
        const asA = await insert(a);
        await c.query(SET, [b]);
        return [...asA, ...(await insert(b))];
      });
      expect(codes, id).toEqual(['accepted', 'accepted', 'accepted', 'accepted']);
    }
  });

  it("neither reads, changes, deletes nor writes B's rows with A's tenant set", async () => {
    const a = newTenantId();
    const b = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const out = await inTenant('client', target, b, async (c) => {
        const inserted = [
          await tryInsert(c, 'webhook_endpoints', endpoint(b)),
          await tryInsert(c, 'webhook_deliveries', delivery(b)),
        ];
        /** Rows of B each statement reaches, per table. */
        const reached = async (sql: (table: string) => string): Promise<number[]> => {
          const counts: number[] = [];
          for (const table of TABLES) {
            counts.push((await c.query(sql(table), [b])).length);
          }
          return counts;
        };
        const read = (t: string) => `select 1 from tenant.${t} where tenant_id = $1::uuid`;
        const change = (t: string) =>
          `update tenant.${t} set id = id where tenant_id = $1::uuid returning 1`;
        const remove = (t: string) =>
          `delete from tenant.${t} where tenant_id = $1::uuid returning 1`;
        const asB = await reached(read);
        await c.query(SET, [a]);
        const asA = [await reached(read), await reached(change), await reached(remove)];
        const forged = [
          await tryInsert(c, 'webhook_endpoints', endpoint(b)),
          await tryInsert(c, 'webhook_deliveries', delivery(b)),
        ];
        await c.query(SET, [b]);
        return { inserted, asB, asA, forged, after: await reached(read) };
      });
      expect(out, id).toEqual({
        inserted: ['accepted', 'accepted'],
        asB: [1, 1],
        asA: [
          [0, 0],
          [0, 0],
          [0, 0],
        ],
        forged: [DENIED, DENIED],
        after: [1, 1],
      });
    }
  });

  it('has the indexes of design 3.2, the one for deleted records and the one for what is due', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const rows = await inTenant('client', target, tenant, (c) =>
        c.query<{ indexname: string; indexdef: string }>(
          `select indexname, indexdef from pg_indexes
            where schemaname = 'tenant' and tablename = any ($1::text[])
            order by indexname`,
          [[...TABLES]],
        ),
      );
      const defs = Object.fromEntries(
        rows.map((r) => [r.indexname, r.indexdef.slice(r.indexdef.indexOf('USING btree ') + 12)]),
      );
      expect(defs, id).toEqual({
        webhook_deliveries_age_idx: '(tenant_id, created_at)',
        webhook_deliveries_due_idx: "(tenant_id, next_at, id) WHERE (status = 'queued'::text)",
        webhook_deliveries_list_idx: '(tenant_id, endpoint_id, created_at DESC, id)',
        webhook_deliveries_once_idx: '(tenant_id, endpoint_id, event_id)',
        webhook_deliveries_pkey: '(tenant_id, id)',
        webhook_deliveries_record_idx:
          '(tenant_id, endpoint_id, record_id) WHERE (delivered_at IS NOT NULL)',
        webhook_endpoints_active_idx: "(tenant_id) WHERE (status = 'active'::text)",
        webhook_endpoints_pkey: '(tenant_id, id)',
      });
    }
  });
});
