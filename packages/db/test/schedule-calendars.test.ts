// The tables of the calendars and callers of meeting scheduling (TSCH2S01, docs/design/part-37.md
// M3 and 3, Q37.51 and Q37.58): `tenant.schedule_calendars` (3730), the caller pair and
// `calendar_error_code` of `tenant.schedule_holds` (3731), `tenant.schedule_offers` (3732) and the
// caller's index (3733), written as erp_client inside a tenant context. Each check refuses a bad
// value and accepts a good one, so no text of an event, no name, address or raw token is stored.
import { describe, expect, it } from 'vitest';
import type { JsonObject } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { TENANT_TABLES } from '../src/tenant-tables.ts';
import { newTenantId, tenantDatabases, withConn } from '../src/testing.ts';
import { countOrCode, insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK = '23514';
const UNIQUE = '23505';
const NOT_NULL = '23502';
const NEW_TABLES = ['schedule_calendars', 'schedule_offers'];
// One tenant pair for the file; nothing is committed except in the isolation test, which purges.
const [A, B] = [newTenantId(), newTenantId()];

type Conn = Parameters<typeof countOrCode>[0];
type Case = [table: string, what: string, over: JsonObject];

/** The factory's valid row of `table` for `tenant`, with `over` set on it. */
const rowOf = (table: string, tenant: string, over: JsonObject = {}): JsonObject => {
  const make = tenantRows[table];
  if (make === undefined) throw new Error(`no row factory for ${table}`);
  return { ...make(tenant).row, ...over };
};
const code = (c: Conn, table: string, row: JsonObject) => {
  const { text, params } = insertSql(table, row);
  return countOrCode(c, `with i as (${text} returning 1) select count(*)::int as n from i`, params);
};
/** Inserts each case's row on its own, in a transaction rolled back; the answers by name. */
const answers = async (target: Parameters<typeof inTenant>[1], cases: Case[]) =>
  inTenant('client', target, A, async (c) => {
    const out: Record<string, number | string> = {};
    for (const [table, what, over] of cases) {
      await c.query('savepoint one');
      out[`${table}: ${what}`] = await code(c, table, rowOf(table, A, over));
      await c.query('rollback to savepoint one');
    }
    return out;
  });
const all = (cases: Case[], answer: number | string) =>
  Object.fromEntries(cases.map(([table, what]) => [`${table}: ${what}`, answer]));

const HASH = '0123456789abcdef'.repeat(4);
/** A visitor's raw token as the platform makes them: 32 bytes, base64url, 43 characters. */
const TOKEN = 'aZ09_-'.repeat(8).slice(0, 43);
const SPAN = { start: '2030-01-07T09:00:00.000Z', end: '2030-01-07T09:30:00.000Z' };
/** `n` spans; `jsonb` writes `n` of them, with ", " between and "[]" around, in 74 * n bytes. */
const spans = (n: number) => Array.from({ length: n }, () => ({ ...SPAN }));
const MOST_SPANS = Math.floor(262144 / 74);

const BAD_KEYS: [string, string][] = [
  ['a raw token of 43 characters', TOKEN],
  ['an address', 'visitor@example.test'],
  ['a name', 'Ada Lovelace'],
  ['an empty key', ''],
];
const badCallers = (table: string, uuidKinds: string[]): Case[] => [
  ...[...uuidKinds, 'website_visitor'].flatMap((kind) =>
    BAD_KEYS.map(
      ([what, key]): Case => [
        table,
        `${kind} with ${what}`,
        { caller_kind: kind, caller_key: key },
      ],
    ),
  ),
  ...uuidKinds.flatMap((kind): Case[] => [
    [table, `${kind} with a hash`, { caller_kind: kind, caller_key: HASH }],
    [
      table,
      `${kind} with an upper-case id`,
      { caller_kind: kind, caller_key: 'ABCDEF00-0000-7000-8000-000000000000' },
    ],
    [table, `${kind} with a line after the id`, { caller_kind: kind, caller_key: `${newId()}\n` }],
  ]),
  [table, 'a visitor with an id', { caller_kind: 'website_visitor', caller_key: newId() }],
  [
    table,
    'a visitor with an upper-case hash',
    { caller_kind: 'website_visitor', caller_key: HASH.toUpperCase() },
  ],
  [
    table,
    'a visitor with 65 hex characters',
    { caller_kind: 'website_visitor', caller_key: `${HASH}0` },
  ],
  [table, 'an unknown kind', { caller_kind: 'phone', caller_key: newId() }],
];

describe('the checks of the calendar and caller tables', () => {
  it('refuse a bad calendar', async () => {
    const t = 'schedule_calendars';
    const bad: Case[] = [
      [t, 'an unknown provider', { provider: 'calendly' }],
      [t, 'a calendar id of 501 characters', { calendar_id: 'c'.repeat(501) }],
      [t, 'a time zone of 65 characters', { time_zone: 'z'.repeat(65) }],
      [t, 'an error code of 65 characters', { error_code: 'e'.repeat(65) }],
      [t, 'an error code of text', { error_code: 'Not found: Dinner' }],
      [t, 'an empty error code', { error_code: '' }],
      [t, 'a cache that is an object', { busy_cache: SPAN }],
      [t, 'a cache that is a text', { busy_cache: 'busy' }],
      [t, 'a cache over 262,144 bytes', { busy_cache: spans(MOST_SPANS + 1) }],
      [
        t,
        'a window that ends at its start',
        { busy_from: '2030-01-07T00:00:00Z', busy_until: '2030-01-07T00:00:00Z' },
      ],
    ];
    for (const { id, target } of tenantDatabases()) {
      expect(await answers(target, bad), id).toEqual(all(bad, CHECK));
    }
  });

  it('refuse anything but spans in the cache, so no text of an event', async () => {
    const t = 'schedule_calendars';
    const bad: Case[] = [
      [t, 'a title', { busy_cache: [SPAN, { ...SPAN, title: 'Dinner' }] }],
      [t, 'people', { busy_cache: [{ ...SPAN, attendees: ['a@example.test'] }] }],
      [t, 'a text as an element', { busy_cache: ['Dinner'] }],
      [t, 'a number as an element', { busy_cache: [1] }],
      [t, 'null as an element', { busy_cache: [null] }],
      [t, 'a list in the list', { busy_cache: [[SPAN]] }],
      [t, 'an empty object', { busy_cache: [{}] }],
      [t, 'no end', { busy_cache: [{ start: SPAN.start }] }],
      [t, 'no start', { busy_cache: [{ end: SPAN.end }] }],
      [t, 'a text as the start', { busy_cache: [{ ...SPAN, start: 'Dinner' }] }],
      [t, 'a text after the end', { busy_cache: [{ ...SPAN, end: `${SPAN.end} Dinner` }] }],
      [t, 'a line before the start', { busy_cache: [{ ...SPAN, start: `Dinner\n${SPAN.start}` }] }],
      [t, 'a line after the start', { busy_cache: [{ ...SPAN, start: `${SPAN.start}\nDinner` }] }],
      [t, 'a list as the start', { busy_cache: [{ ...SPAN, start: [SPAN.start, 'Dinner'] }] }],
      [t, 'an object as the end', { busy_cache: [{ ...SPAN, end: { at: SPAN.end } }] }],
      [t, 'a time with an offset', { busy_cache: [{ ...SPAN, end: '2030-01-07T10:30:00+01:00' }] }],
    ];
    for (const { id, target } of tenantDatabases()) {
      expect(await answers(target, bad), id).toEqual(all(bad, CHECK));
    }
  });

  it('refuse a bad caller, half a pair and a bad error code on a hold', async () => {
    const t = 'schedule_holds';
    const bad: Case[] = [
      ...badCallers(t, ['inbox_lead']),
      [t, 'a user as the caller', { caller_kind: 'user', caller_key: newId() }],
      [t, 'a lead without a key', { caller_kind: 'inbox_lead' }],
      [t, 'a visitor without a key', { caller_kind: 'website_visitor' }],
      [t, 'an unknown kind without a key', { caller_kind: 'phone' }],
      [t, 'a key without a kind', { caller_key: newId() }],
      [t, 'an error code of 65 characters', { calendar_error_code: 'e'.repeat(65) }],
      [t, 'an error code of text', { calendar_error_code: 'Not found: Dinner' }],
      [t, 'an empty error code', { calendar_error_code: '' }],
    ];
    for (const { id, target } of tenantDatabases()) {
      expect(await answers(target, bad), id).toEqual(all(bad, CHECK));
    }
  });

  it('refuse a bad caller and a malformed slot id on an offer', async () => {
    const t = 'schedule_offers';
    const bad: Case[] = [
      ...badCallers(t, ['inbox_lead', 'user']),
      ...[
        '2030-01-07T09:00:00Z',
        '2030-01-07T09:00',
        '2030-01-07 09:00Z',
        'slot-2030-01-07T09:00Z',
        '2030-01-07T09:00Z\n',
        'Monday at nine',
        '',
      ].map((slot_id): Case => [t, `the slot id ${JSON.stringify(slot_id)}`, { slot_id }]),
    ];
    for (const { id, target } of tenantDatabases()) {
      expect(await answers(target, bad), id).toEqual(all(bad, CHECK));
    }
  });

  it('accept every valid value at its limit', async () => {
    const calendars = 'schedule_calendars';
    const [holds, offers] = ['schedule_holds', 'schedule_offers'];
    const lead = { caller_kind: 'inbox_lead', caller_key: newId() };
    const visitor = { caller_kind: 'website_visitor', caller_key: HASH };
    const good: Case[] = [
      [calendars, 'Google, nothing chosen', {}],
      [
        calendars,
        'Microsoft, every column at its limit',
        {
          provider: 'microsoft_calendar',
          calendar_id: 'c'.repeat(500),
          time_zone: 'z'.repeat(64),
          error_code: 'e'.repeat(64),
          busy_cache: spans(MOST_SPANS),
          busy_from: '2030-01-07T00:00:00Z',
          busy_until: '2030-01-07T00:00:00.001Z',
          synced_at: '2030-01-07T00:00:00Z',
        },
      ],
      [calendars, 'a window without an end', { busy_from: '2030-01-07T00:00:00Z' }],
      [
        calendars,
        'times to the minute, the second and the microsecond',
        {
          busy_cache: [
            { start: '2030-01-07T09:00Z', end: '2030-01-07T09:30:00Z' },
            { start: '2030-01-07T10:00:00.5Z', end: '2030-01-07T10:30:00.123456Z' },
          ],
        },
      ],
      [holds, 'no caller', { caller_kind: null, caller_key: null, calendar_error_code: null }],
      [holds, 'a lead', lead],
      [holds, 'a visitor', visitor],
      [holds, 'an error code', { calendar_error_code: `not_found_${'4'.repeat(54)}` }],
      [offers, 'a conversation', lead],
      [offers, 'a visitor', visitor],
      [offers, 'a user', { caller_kind: 'user', caller_key: newId() }],
    ];
    for (const { id, target } of tenantDatabases()) {
      expect(await answers(target, good), id).toEqual(all(good, 1));
    }
  });

  it('refuse a null in every column the design makes required', async () => {
    const required: Case[] = [
      ...['connection_id', 'provider', 'busy_cache', 'version'].map(
        (column): Case => ['schedule_calendars', column, { [column]: null }],
      ),
      ...['caller_kind', 'caller_key', 'slot_id', 'expires_at'].map(
        (column): Case => ['schedule_offers', column, { [column]: null }],
      ),
    ];
    for (const { id, target } of tenantDatabases()) {
      expect(await answers(target, required), id).toEqual(all(required, NOT_NULL));
    }
  });
});

describe('the values and keys of the calendar and caller tables', () => {
  it('give the defaults, also on a hold written without the new columns', async () => {
    for (const { id, target } of tenantDatabases()) {
      const rows = await inTenant('client', target, A, async (c) => {
        for (const t of [...NEW_TABLES, 'schedule_holds']) {
          expect(await code(c, t, rowOf(t, A)), `${id}: ${t}`).toBe(1);
        }
        const one = async (text: string) => (await c.query(text))[0];
        return {
          calendar: await one(
            `select calendar_id, time_zone, busy_cache, busy_from, busy_until, synced_at,
                    error_code, version, created_at is not null and updated_at is not null as at
               from tenant.schedule_calendars`,
          ),
          hold: await one(
            'select caller_kind, caller_key, calendar_error_code from tenant.schedule_holds',
          ),
          offer: await one('select created_at is not null as at from tenant.schedule_offers'),
        };
      });
      expect(rows, id).toEqual({
        calendar: {
          calendar_id: null,
          time_zone: null,
          busy_cache: [],
          busy_from: null,
          busy_until: null,
          synced_at: null,
          error_code: null,
          version: 1,
          at: true,
        },
        hold: { caller_kind: null, caller_key: null, calendar_error_code: null },
        offer: { at: true },
      });
    }
  });

  it('read back the caller pair and the calendar error code of a hold', async () => {
    const lead = { caller_kind: 'inbox_lead', caller_key: newId(), calendar_error_code: null };
    const visitor = {
      caller_kind: 'website_visitor',
      caller_key: HASH,
      calendar_error_code: 'calendar_not_found',
    };
    for (const { id, target } of tenantDatabases()) {
      const rows = await inTenant('client', target, A, async (c) => {
        for (const over of [lead, visitor]) {
          await code(c, 'schedule_holds', rowOf('schedule_holds', A, over));
        }
        return c.query(
          `select caller_kind, caller_key, calendar_error_code from tenant.schedule_holds
            order by caller_kind`,
        );
      });
      expect(rows, id).toEqual([lead, visitor]);
    }
  });

  it('allow one calendar per tenant and one offer per caller and slot, the same in another tenant', async () => {
    const offer = rowOf('schedule_offers', A);
    const calendar = rowOf('schedule_calendars', A);
    for (const { id, target } of tenantDatabases()) {
      const own = await inTenant('client', target, A, async (c) => [
        await code(c, 'schedule_calendars', calendar),
        await code(c, 'schedule_calendars', { ...calendar, connection_id: newId() }),
        await code(c, 'schedule_offers', offer),
        await code(c, 'schedule_offers', { ...offer, expires_at: '2030-01-09T09:00:00Z' }),
        // Another slot, another kind and another caller are rows of their own.
        await code(c, 'schedule_offers', { ...offer, slot_id: '2030-01-07T09:30Z' }),
        await code(c, 'schedule_offers', { ...offer, caller_kind: 'user' }),
        await code(c, 'schedule_offers', { ...offer, caller_key: newId() }),
      ]);
      expect(own, id).toEqual([1, UNIQUE, 1, UNIQUE, 1, 1, 1]);
      const theirs = await inTenant('client', target, B, async (c) => [
        await code(c, 'schedule_calendars', { ...calendar, tenant_id: B }),
        await code(c, 'schedule_offers', { ...offer, tenant_id: B }),
      ]);
      expect(theirs, id).toEqual([1, 1]);
    }
  });

  it('have the indexes of the design, keys that start with tenant_id and no foreign key', async () => {
    for (const { id, target } of tenantDatabases()) {
      const { indexes, foreign } = await withConn('migrator', target, async (c) => ({
        indexes: await c.query<{ name: string; def: string; valid: boolean }>(
          `select c.relname::text as name, pg_get_indexdef(c.oid) as def, i.indisvalid as valid
             from pg_index i join pg_class c on c.oid = i.indexrelid
            where i.indrelid in ('tenant.schedule_calendars'::regclass,
                                 'tenant.schedule_offers'::regclass)
               or c.relname = 'schedule_holds_caller_idx'`,
        ),
        foreign: await c.query(
          `select conname from pg_constraint
            where contype = 'f' and conrelid in ('tenant.schedule_calendars'::regclass,
              'tenant.schedule_offers'::regclass, 'tenant.schedule_holds'::regclass)`,
        ),
      }));
      const defs = Object.fromEntries(
        indexes.map((r) => [r.name, r.def.replace(/^.* USING /, '')]),
      );
      expect(defs, id).toEqual({
        schedule_calendars_pkey: 'btree (tenant_id)',
        schedule_offers_pkey: 'btree (tenant_id, caller_kind, caller_key, slot_id)',
        schedule_offers_expires_idx: 'btree (tenant_id, expires_at)',
        schedule_holds_caller_idx:
          "btree (tenant_id, caller_kind, caller_key, ends_at) WHERE ((caller_key IS NOT NULL) AND (state <> 'cancelled'::text))",
      });
      expect(
        indexes.map((r) => r.valid),
        id,
      ).toEqual(indexes.map(() => true));
      expect(foreign, id).toEqual([]);
    }
  });

  it('are kept by a tenant restore', () => {
    expect(NEW_TABLES.map((t) => TENANT_TABLES[t])).toEqual([
      { restore: 'keep' },
      { restore: 'keep' },
    ]);
  });
});

describe('isolation of the calendar and caller tables', () => {
  it('a row written in tenant A is invisible in tenant B, and B cannot write one for A', async () => {
    for (const { id, target } of tenantDatabases()) {
      const seen = (tenant: string) =>
        inTenant('client', target, tenant, async (c) => {
          const out: number[] = [];
          for (const t of NEW_TABLES) {
            const rows = await c.query(`select count(*)::int as n from tenant.${t}`);
            out.push(Number(rows[0]?.n));
          }
          return out;
        });
      try {
        await inTenant(
          'client',
          target,
          A,
          async (c) => {
            for (const t of NEW_TABLES) await code(c, t, rowOf(t, A));
          },
          true,
        );
        expect(await seen(A), id).toEqual([1, 1]);
        expect(await seen(B), id).toEqual([0, 0]);
        for (const t of NEW_TABLES) {
          const refused = await inTenant('client', target, B, (c) => code(c, t, rowOf(t, A)));
          expect(refused, `${id}: ${t}`).toBe('42501');
        }
      } finally {
        await inTenant(
          'migrator',
          target,
          A,
          async (c) => {
            await c.query('select tenant_fn.purge_tenant($1::uuid)', [A]);
          },
          true,
        );
      }
    }
  });
});
