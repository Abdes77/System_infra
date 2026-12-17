// The tables of track TINT (TINTS01, docs/design/part-37.md section 3, autobuild/SPEC.md Q37.73
// and Q37.75): the sync rules of 3750 and the delivery journal of 3751, written as erp_client
// inside a tenant context. Each check refuses a bad value, the idempotency key is unique per
// rule, and row-level security keeps one tenant's rows from another. Every transaction is
// rolled back.
import { describe, expect, it } from 'vitest';
import type { JsonObject } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { newTenantId, tenantDatabases } from '../src/testing.ts';
import { countOrCode, insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK = '23514';
const UNIQUE = '23505';
const NOT_NULL = '23502';
const SET = `select set_config('app.tenant_id', $1, true)`;
const TABLES = ['integration_sync_rules', 'integration_events'];

/** The factory's valid row of `table` for `tenant`, with `over` set on it. */
const rowOf = (table: string, tenant: string, over: JsonObject = {}): JsonObject => {
  const make = tenantRows[table];
  if (make === undefined) throw new Error(`no row factory for ${table}`);
  return { ...make(tenant).row, ...over };
};
/** Inserts one row in a savepoint: 1 when taken, else the SQLSTATE it failed with. */
const code = (c: Parameters<typeof countOrCode>[0], table: string, row: JsonObject) => {
  const { text, params } = insertSql(table, row);
  return countOrCode(c, `with i as (${text} returning 1) select count(*)::int as n from i`, params);
};
/** A mapping of `n` pairs; distinct ids keep it from compressing well. */
const mappingOf = (n: number): JsonObject[] =>
  Array.from({ length: n }, () => ({ field: newId(), property: newId() }));

describe('the checks of the integration tables', () => {
  const bad: [string, string, JsonObject, string][] = [
    ['integration_sync_rules', 'an empty name', { name: '' }, CHECK],
    ['integration_sync_rules', 'a name of 201 characters', { name: 'n'.repeat(201) }, CHECK],
    [
      'integration_sync_rules',
      'an object with an upper-case letter',
      { object: 'Contacts' },
      CHECK,
    ],
    ['integration_sync_rules', 'an object that starts with a digit', { object: '1deals' }, CHECK],
    ['integration_sync_rules', 'an object with a hyphen', { object: 'line-items' }, CHECK],
    [
      'integration_sync_rules',
      'an object of 41 characters',
      { object: `o${'a'.repeat(40)}` },
      CHECK,
    ],
    ['integration_sync_rules', 'no events', { events: [] }, CHECK],
    ['integration_sync_rules', 'an unknown event', { events: ['created', 'deleted'] }, CHECK],
    ['integration_sync_rules', 'the event test', { events: ['test'] }, CHECK],
    ['integration_sync_rules', 'a mapping that is an object', { mapping: { a: 'b' } }, CHECK],
    ['integration_sync_rules', 'a mapping that is a string', { mapping: 'email' }, CHECK],
    ['integration_sync_rules', 'a mapping over 32,768 bytes', { mapping: mappingOf(300) }, CHECK],
    ['integration_sync_rules', 'conditions that are an array', { min_conditions: [] }, CHECK],
    ['integration_sync_rules', 'conditions that are a string', { min_conditions: 'x' }, CHECK],
    ['integration_sync_rules', 'no role', { role_id: null }, NOT_NULL],
    ['integration_events', 'an unknown event', { event: 'deleted' }, CHECK],
    ['integration_events', 'an unknown state', { state: 'queued' }, CHECK],
    ['integration_events', 'attempts below 0', { attempts: -1 }, CHECK],
    ['integration_events', 'a key of 201 characters', { idempotency_key: 'k'.repeat(201) }, CHECK],
    [
      'integration_events',
      'an external id of 201 characters',
      { external_id: 'e'.repeat(201) },
      CHECK,
    ],
    [
      'integration_events',
      'an error code of 101 characters',
      { error_code: 'c'.repeat(101) },
      CHECK,
    ],
    [
      'integration_events',
      'a payload hash of 65 characters',
      { payload_hash: 'h'.repeat(65) },
      CHECK,
    ],
  ];
  it.each(bad)('%s refuses %s', async (table, _what, over, expected) => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, (c) =>
        code(c, table, rowOf(table, tenant, over)),
      );
      expect(got, id).toBe(expected);
    }
  });

  it('accept every valid value at its limit', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const done = await inTenant('client', target, tenant, async (c) => {
        const out: (number | string)[] = [];
        const ok = async (table: string, over: JsonObject) =>
          out.push(await code(c, table, rowOf(table, tenant, over)));
        await ok('integration_sync_rules', {
          name: 'é'.repeat(200),
          object: `o${'a'.repeat(39)}`,
          mapping: [],
          min_conditions: { all: [] },
        });
        await ok('integration_sync_rules', { name: 'n', object: 'x', events: ['created'] });
        await ok('integration_sync_rules', { events: ['updated'], active: false });
        // About 28,000 bytes; 300 pairs are about 33,600 and refused above.
        await ok('integration_sync_rules', { mapping: mappingOf(250) });
        for (const event of ['created', 'updated', 'test']) {
          await ok('integration_events', { event });
        }
        for (const state of ['pending', 'sent', 'skipped', 'failed']) {
          await ok('integration_events', { state });
        }
        await ok('integration_events', {
          idempotency_key: 'k'.repeat(200),
          external_id: 'e'.repeat(200),
          error_code: 'c'.repeat(100),
          payload_hash: 'h'.repeat(64),
          created: true,
          attempts: 0,
        });
        return out;
      });
      expect(done, id).toEqual(done.map(() => 1));
      expect(done.length, id).toBe(12);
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
          rule: await one(
            `select active, version, min_conditions, created_by, events,
                    created_at is not null and updated_at is not null as has_times
               from tenant.integration_sync_rules`,
          ),
          event: await one(
            `select state, attempts, external_id, created, payload_hash, error_code, locked_until,
                    first_attempt_at, sent_at, next_attempt_at is not null as has_due
               from tenant.integration_events`,
          ),
        };
      });
      expect(rows, id).toEqual({
        rule: {
          active: true,
          version: 1,
          min_conditions: null,
          created_by: null,
          events: ['created', 'updated'],
          has_times: true,
        },
        event: {
          state: 'pending',
          attempts: 0,
          external_id: null,
          created: null,
          payload_hash: null,
          error_code: null,
          locked_until: null,
          first_attempt_at: null,
          sent_at: null,
          has_due: true,
        },
      });
    }
  });
});

describe('the idempotency key of the journal', () => {
  it('refuses a repeated (rule_id, idempotency_key) of one tenant, not of another rule or tenant', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const rule = newId();
      const key = `${newId()}:${rule}`;
      const codes = await inTenant('client', target, a, async (c) => {
        const same = { rule_id: rule, idempotency_key: key };
        const out = [
          await code(c, 'integration_events', rowOf('integration_events', a, same)),
          await code(c, 'integration_events', rowOf('integration_events', a, same)),
          await code(
            c,
            'integration_events',
            rowOf('integration_events', a, { ...same, rule_id: newId() }),
          ),
        ];
        await c.query(SET, [b]);
        out.push(await code(c, 'integration_events', rowOf('integration_events', b, same)));
        return out;
      });
      expect(codes, id).toEqual([1, UNIQUE, 1, 1]);
    }
  });
});

describe('row-level security of the integration tables', () => {
  it("does not read B's rows with A's tenant set, and refuses a row of B written as A", async () => {
    const a = newTenantId();
    const b = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const seen = await inTenant('client', target, b, async (c) => {
        const inserted: (number | string)[] = [];
        for (const t of TABLES) inserted.push(await code(c, t, rowOf(t, b)));
        const count = async (): Promise<number[]> => {
          const out: number[] = [];
          for (const t of TABLES) {
            const [r] = await c.query<{ n: number }>(
              `select count(*)::int as n from tenant.${t} where tenant_id = $1::uuid`,
              [b],
            );
            out.push(Number(r?.n));
          }
          return out;
        };
        const asB = await count();
        await c.query(SET, [a]);
        const asA = await count();
        const foreign: (number | string)[] = [];
        for (const t of TABLES) foreign.push(await code(c, t, rowOf(t, b)));
        return { inserted, asB, asA, foreign };
      });
      expect(seen, id).toEqual({
        inserted: [1, 1],
        asB: [1, 1],
        asA: [0, 0],
        foreign: ['42501', '42501'],
      });
    }
  });
});
