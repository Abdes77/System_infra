// The tables of meeting scheduling (TSCHS03a, docs/design/part-37.md M3 and 3, Q37.32 as changed
// by the plan review): `tenant.schedule_settings` (3720), `tenant.schedule_holds` (3721) and
// `tenant.schedule_calendly` (3724), written as erp_client inside a tenant context, and the
// source `schedule` of `tenant.connector_calls` (3723). Each check refuses a bad value; each
// unique index holds per tenant; no table has a foreign key and no extension was created.
import { describe, expect, it } from 'vitest';
import type { JsonObject } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { TENANT_TABLES } from '../src/tenant-tables.ts';
import { newTenantId, tenantDatabases, withConn } from '../src/testing.ts';
import { countOrCode, insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK = '23514';
const UNIQUE = '23505';
const TABLES = ['schedule_settings', 'schedule_holds', 'schedule_calendly'];
const SOURCES = [
  'test',
  'workflow',
  'datasource',
  'import',
  'script',
  'inbox',
  'integrations',
  'schedule',
];

/** The factory's valid row of `table` for `tenant`, with `over` set on it. */
const rowOf = (table: string, tenant: string, over: JsonObject = {}): JsonObject => {
  const make = tenantRows[table];
  if (make === undefined) throw new Error(`no row factory for ${table}`);
  return { ...make(tenant).row, ...over };
};
const code = (c: Parameters<typeof countOrCode>[0], table: string, row: JsonObject) => {
  const { text, params } = insertSql(table, row);
  return countOrCode(c, `with i as (${text} returning 1) select count(*)::int as n from i`, params);
};
const big = (bytes: number): JsonObject => ({ text: 'x'.repeat(bytes) });
const KEY = 'aZ09_-'.repeat(8).slice(0, 43);

describe('the checks of the schedule tables', () => {
  const bad: [string, string, JsonObject][] = [
    ['schedule_settings', 'bindings that are not an object', { bindings: [] }],
    ['schedule_settings', 'bindings over 8,192 bytes', { bindings: big(8192) }],
    ['schedule_settings', 'rules that are not an object', { rules: 'weekdays' }],
    ['schedule_settings', 'rules over 16,384 bytes', { rules: big(16384) }],
    [
      'schedule_holds',
      'an end equal to the start',
      { starts_at: '2030-01-07T09:00:00Z', ends_at: '2030-01-07T09:00:00Z' },
    ],
    [
      'schedule_holds',
      'an end before the start',
      { starts_at: '2030-01-07T09:00:00Z', ends_at: '2030-01-07T08:59:59Z' },
    ],
    ['schedule_holds', 'an unknown state', { state: 'pending' }],
    ['schedule_holds', 'an unknown source', { source: 'google' }],
    ['schedule_holds', 'an external_id of 501 characters', { external_id: 'e'.repeat(501) }],
    [
      'schedule_holds',
      'a calendar_event_id of 501 characters',
      { calendar_event_id: 'c'.repeat(501) },
    ],
    ['schedule_calendly', 'a route key of 42 characters', { route_key: KEY.slice(0, 42) }],
    ['schedule_calendly', 'a route key of 44 characters', { route_key: `${KEY}a` }],
    ['schedule_calendly', 'a route key with a "+"', { route_key: `${KEY.slice(0, 42)}+` }],
    ['schedule_calendly', 'a route key with a "="', { route_key: `${KEY.slice(0, 42)}=` }],
    [
      'schedule_calendly',
      'a route key ending in a newline',
      { route_key: `${KEY.slice(0, 42)}\n` },
    ],
    [
      'schedule_calendly',
      'a subscription_uri of 501 characters',
      { subscription_uri: 'u'.repeat(501) },
    ],
    ['schedule_calendly', 'an error_code of 65 characters', { error_code: 'e'.repeat(65) }],
  ];
  it.each(bad)('%s refuses %s', async (table, _what, over) => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, (c) =>
        code(c, table, rowOf(table, tenant, over)),
      );
      expect(got, id).toBe(CHECK);
    }
  });

  it('accept every valid value at its limit', async () => {
    for (const { id, target } of tenantDatabases()) {
      const out: (number | string)[] = [];
      // One row per tenant in settings and Calendly: each value gets its own tenant.
      const one = async (table: string, over: JsonObject) => {
        const tenant = newTenantId();
        out.push(
          await inTenant('client', target, tenant, (c) =>
            code(c, table, rowOf(table, tenant, over)),
          ),
        );
      };
      // `{"text": "..."}` is 12 bytes besides the text.
      await one('schedule_settings', { bindings: big(8192 - 12), rules: big(16384 - 12) });
      const tenant = newTenantId();
      const holds = await inTenant('client', target, tenant, async (c) => {
        const got: (number | string)[] = [];
        const ok = async (over: JsonObject) =>
          got.push(await code(c, 'schedule_holds', rowOf('schedule_holds', tenant, over)));
        for (const state of ['held', 'confirmed', 'cancelled']) await ok({ state });
        for (const source of ['manual', 'ai', 'calendly']) await ok({ source });
        await ok({
          starts_at: '2030-01-07T09:00:00Z',
          ends_at: '2030-01-07T09:00:00.001Z',
          external_id: `${newId()}${'e'.repeat(464)}`,
          calendar_event_id: 'c'.repeat(500),
          command_id: newId(),
          created_by: newId(),
        });
        return got;
      });
      out.push(...holds);
      for (const route_key of [KEY, 'A'.repeat(43), '-'.repeat(43), '_'.repeat(43)]) {
        await one('schedule_calendly', {
          route_key,
          subscription_uri: 'u'.repeat(500),
          error_code: 'e'.repeat(64),
          synced_at: '2030-01-07T09:00:00Z',
        });
      }
      expect(out, id).toEqual(out.map(() => 1));
      expect(out.length, id).toBe(12);
    }
  });

  it('give the defaults of the design', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const rows = await inTenant('client', target, tenant, async (c) => {
        for (const t of TABLES) {
          const { text, params } = insertSql(t, rowOf(t, tenant));
          await c.query(text, params);
        }
        const one = async (text: string) => (await c.query(text))[0];
        return {
          settings: await one(
            `select bindings, rules, version, updated_by, updated_at is not null as at
               from tenant.schedule_settings`,
          ),
          hold: await one(
            `select external_id, calendar_event_id, command_id, created_by,
                    created_at is not null and updated_at is not null as at
               from tenant.schedule_holds`,
          ),
          calendly: await one(
            `select subscription_uri, synced_at, error_code,
                    created_at is not null and updated_at is not null as at
               from tenant.schedule_calendly`,
          ),
        };
      });
      expect(rows, id).toEqual({
        settings: { bindings: {}, rules: {}, version: 1, updated_by: null, at: true },
        hold: {
          external_id: null,
          calendar_event_id: null,
          command_id: null,
          created_by: null,
          at: true,
        },
        calendly: { subscription_uri: null, synced_at: null, error_code: null, at: true },
      });
    }
  });

  it('refuse a null in every column the design makes required', async () => {
    const required: Record<string, string[]> = {
      schedule_holds: ['type_id', 'starts_at', 'ends_at', 'state', 'source'],
      schedule_calendly: ['connection_id', 'route_key', 'signing_box'],
    };
    for (const { id, target } of tenantDatabases()) {
      for (const [table, columns] of Object.entries(required)) {
        for (const column of columns) {
          const tenant = newTenantId();
          const got = await inTenant('client', target, tenant, (c) =>
            code(c, table, rowOf(table, tenant, { [column]: null })),
          );
          expect(got, `${id}: ${table}.${column}`).toBe('23502');
        }
      }
    }
  });
});

describe('the unique keys of the schedule tables', () => {
  /** Inserts each row in tenant `a`'s context, then `other` in tenant `b`'s; the codes. */
  const codesOf = async (
    target: Parameters<typeof inTenant>[1],
    a: string,
    table: string,
    rows: JsonObject[],
    b: string,
    other: JsonObject,
  ): Promise<(number | string)[]> => {
    const own = await inTenant('client', target, a, async (c) => {
      const out: (number | string)[] = [];
      for (const row of rows) out.push(await code(c, table, row));
      return out;
    });
    const theirs = await inTenant('client', target, b, (c) => code(c, table, other));
    return [...own, theirs];
  };

  it('refuse a second settings row and a second Calendly row of one tenant, not of another', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      for (const table of ['schedule_settings', 'schedule_calendly']) {
        const codes = await codesOf(
          target,
          a,
          table,
          [rowOf(table, a), rowOf(table, a)],
          b,
          rowOf(table, b),
        );
        expect(codes, `${id}: ${table}`).toEqual([1, UNIQUE, 1]);
      }
    }
  });

  it('refuse a second hold of one booking of one tenant, not of another', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const same = { booking_id: newId() };
      const codes = await codesOf(
        target,
        a,
        'schedule_holds',
        [rowOf('schedule_holds', a, same), rowOf('schedule_holds', a, same)],
        b,
        rowOf('schedule_holds', b, same),
      );
      expect(codes, id).toEqual([1, UNIQUE, 1]);
    }
  });

  it('refuse a second hold with one external id of one tenant, not of another; null repeats', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const same = { external_id: 'https://api.calendly.com/scheduled_events/E1/invitees/I1' };
      const codes = await codesOf(
        target,
        a,
        'schedule_holds',
        [
          rowOf('schedule_holds', a, { ...same, source: 'calendly' }),
          rowOf('schedule_holds', a, { ...same, source: 'calendly', state: 'cancelled' }),
          rowOf('schedule_holds', a, { external_id: null }),
          rowOf('schedule_holds', a, { external_id: null }),
        ],
        b,
        rowOf('schedule_holds', b, { ...same, source: 'calendly' }),
      );
      expect(codes, id).toEqual([1, UNIQUE, 1, 1, 1]);
    }
  });

  it('refuse a repeated command id of one creator, also of the system (created_by null)', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const command = newId();
      const user = newId();
      const codes = await codesOf(
        target,
        a,
        'schedule_holds',
        [
          rowOf('schedule_holds', a, { command_id: command, created_by: user }),
          rowOf('schedule_holds', a, { command_id: command, created_by: user }),
          // Another member's call may carry the same id.
          rowOf('schedule_holds', a, { command_id: command, created_by: newId() }),
          // A system write has no creator: its repeat is refused all the same.
          rowOf('schedule_holds', a, { command_id: command, created_by: null }),
          rowOf('schedule_holds', a, { command_id: command, created_by: null }),
          // Without a command id nothing is unique.
          rowOf('schedule_holds', a, { command_id: null, created_by: null }),
          rowOf('schedule_holds', a, { command_id: null, created_by: null }),
        ],
        b,
        rowOf('schedule_holds', b, { command_id: command, created_by: null }),
      );
      expect(codes, id).toEqual([1, UNIQUE, 1, 1, UNIQUE, 1, 1, 1]);
    }
  });

  it('have the indexes of the design, keys that start with tenant_id, no foreign key', async () => {
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query<{ name: string; def: string }>(
          `select indexname::text as name, indexdef::text as def from pg_indexes
            where schemaname = 'tenant' and tablename like 'schedule\\_%' order by 1`,
        ),
      );
      const defs = Object.fromEntries(rows.map((r) => [r.name, r.def.replace(/^.* USING /, '')]));
      expect(defs, id).toEqual({
        schedule_settings_pkey: 'btree (tenant_id)',
        schedule_holds_pkey: 'btree (tenant_id, booking_id)',
        schedule_calendly_pkey: 'btree (tenant_id)',
        schedule_calendars_pkey: 'btree (tenant_id)',
        schedule_offers_pkey: 'btree (tenant_id, caller_kind, caller_key, slot_id)',
        schedule_offers_expires_idx: 'btree (tenant_id, expires_at)',
        schedule_holds_caller_idx:
          "btree (tenant_id, caller_kind, caller_key, ends_at) WHERE ((caller_key IS NOT NULL) AND (state <> 'cancelled'::text))",
        schedule_holds_external_idx:
          'btree (tenant_id, external_id) WHERE (external_id IS NOT NULL)',
        schedule_holds_command_idx:
          'btree (tenant_id, created_by, command_id) NULLS NOT DISTINCT WHERE (command_id IS NOT NULL)',
        schedule_holds_span_idx:
          "btree (tenant_id, starts_at, ends_at) WHERE (state <> 'cancelled'::text)",
        schedule_holds_state_idx: 'btree (tenant_id, state, created_at)',
      });
      const unique = rows.filter((r) => r.def.startsWith('CREATE UNIQUE')).map((r) => r.name);
      expect(unique.sort(), id).toEqual([
        'schedule_calendars_pkey',
        'schedule_calendly_pkey',
        'schedule_holds_command_idx',
        'schedule_holds_external_idx',
        'schedule_holds_pkey',
        'schedule_offers_pkey',
        'schedule_settings_pkey',
      ]);
      const keys = await withConn('migrator', target, (c) =>
        c.query<{ table: string; key: string; fks: number; excl: number }>(
          `select c.relname::text as table,
                  (select a.attname::text from pg_index i
                     join pg_attribute a on a.attrelid = c.oid and a.attnum = i.indkey[0]
                    where i.indrelid = c.oid and i.indisprimary) as key,
                  (select count(*)::int from pg_constraint o
                    where o.conrelid = c.oid and o.contype = 'f') as fks,
                  (select count(*)::int from pg_constraint o
                    where o.conrelid = c.oid and o.contype = 'x') as excl
             from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'tenant' and c.relkind = 'r' and c.relname like 'schedule\\_%'
            order by 1`,
        ),
      );
      expect(
        keys.map((k) => k.table),
        id,
      ).toEqual([...TABLES, 'schedule_calendars', 'schedule_offers'].sort());
      for (const k of keys) {
        expect({ key: k.key, fks: k.fks, excl: k.excl }, `${id}: ${k.table}`).toEqual({
          key: 'tenant_id',
          fks: 0,
          excl: 0,
        });
      }
      // No extension of the schedule (no btree_gist): only the ones the platform already had.
      const ext = await withConn('migrator', target, (c) =>
        c.query<{ name: string }>(`select extname::text as name from pg_extension`),
      );
      expect(
        ext.map((e) => e.name),
        id,
      ).not.toContain('btree_gist');
    }
  });

  it('give the restore kinds of the plan review', () => {
    expect({
      schedule_settings: TENANT_TABLES.schedule_settings,
      schedule_holds: TENANT_TABLES.schedule_holds,
      schedule_calendly: TENANT_TABLES.schedule_calendly,
    }).toEqual({
      schedule_settings: { restore: 'restore', lockBeforeSwap: true },
      schedule_holds: { restore: 'restore' },
      schedule_calendly: { restore: 'keep' },
    });
  });
});

describe('the source of a connector call (3723)', () => {
  const call = (tenant: string, source: string): JsonObject => ({
    tenant_id: tenant,
    id: newId(),
    connection_id: newId(),
    source,
    method: 'GET',
    host: 'api.example.test',
    path: '/users/me',
    duration_ms: 12,
  });

  it('accepts each of the eight sources and refuses another', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        const out: Record<string, number | string> = {};
        for (const s of [...SOURCES, 'calendly', 'Schedule', '']) {
          out[s] = await code(c, 'connector_calls', call(tenant, s));
        }
        return out;
      });
      expect(got, id).toEqual({
        ...Object.fromEntries(SOURCES.map((s) => [s, 1])),
        calendly: CHECK,
        Schedule: CHECK,
        '': CHECK,
      });
    }
  });

  it('is one validated check that holds exactly the eight sources', async () => {
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query<{ valid: boolean; def: string }>(
          `select o.convalidated as valid, pg_get_constraintdef(o.oid) as def
             from pg_constraint o
            where o.conrelid = 'tenant.connector_calls'::regclass
              and o.conname = 'connector_calls_source_check'`,
        ),
      );
      expect(rows.length, id).toBe(1);
      expect(rows[0]?.valid, id).toBe(true);
      const values = [...String(rows[0]?.def).matchAll(/'([^']*)'::text/g)].map((m) => m[1]);
      expect(values.sort(), id).toEqual([...SOURCES].sort());
    }
  });
});

describe('isolation of the schedule tables', () => {
  it('a row written in tenant A is invisible in the context of tenant B', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const seen = async (tenant: string) =>
        inTenant('client', target, tenant, async (c) => {
          const out: Record<string, number> = {};
          for (const t of TABLES) {
            const rows = await c.query(`select count(*)::int as n from tenant.${t}`);
            out[t] = Number(rows[0]?.n);
          }
          return out;
        });
      await inTenant(
        'client',
        target,
        a,
        async (c) => {
          for (const t of TABLES) {
            const { text, params } = insertSql(t, rowOf(t, a));
            await c.query(text, params);
          }
        },
        true,
      );
      try {
        expect(await seen(a), id).toEqual(Object.fromEntries(TABLES.map((t) => [t, 1])));
        expect(await seen(b), id).toEqual(Object.fromEntries(TABLES.map((t) => [t, 0])));
        // Another tenant's id in the row is refused outright, not stored.
        for (const t of TABLES) {
          const refused = await inTenant('client', target, b, (c) => code(c, t, rowOf(t, a)));
          expect(refused, `${id}: ${t}`).toBe('42501');
        }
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
