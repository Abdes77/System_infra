// The table of the questions about the business (TWS11S08, migration 4549), written as erp_client
// inside a tenant context: the defaults, each check at and past its limit, an answer exactly while
// the question is answered, and each question once per tenant.
import { describe, expect, it } from 'vitest';
import type { JsonObject } from '../src/contract.ts';
import { newTenantId, tenantDatabases } from '../src/testing.ts';
import { countOrCode, insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const TABLE = 'knowledge_questions';
const CHECK = '23514';
const UNIQUE = '23505';

const rowOf = (tenant: string, over: JsonObject = {}): JsonObject => {
  const make = tenantRows[TABLE];
  if (make === undefined) throw new Error(`no row factory for ${TABLE}`);
  return { ...make(tenant).row, ...over };
};
const code = (c: Parameters<typeof countOrCode>[0], row: JsonObject) => {
  const { text, params } = insertSql(TABLE, row);
  return countOrCode(c, `with i as (${text} returning 1) select count(*)::int as n from i`, params);
};
/** A choice with which the list has `octets` octets in the database: `["…"]`. */
const choiceOf = (octets: number) => ['x'.repeat(octets - '[""]'.length)];

/** What the insert of each row gives, in a tenant of its own. */
async function each(rows: JsonObject[]): Promise<unknown[]> {
  const out: unknown[] = [];
  for (const over of rows) {
    const tenant = newTenantId();
    for (const { target } of tenantDatabases()) {
      out.push(await inTenant('client', target, tenant, (c) => code(c, rowOf(tenant, over))));
    }
  }
  return [...new Set(out)];
}

describe('the table of the questions', () => {
  it('takes the factory row, open and at version 1', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        await code(c, rowOf(tenant));
        return c.query(
          `select state, answer, answered_at, answered_by, version from tenant.${TABLE}`,
        );
      });
      expect(got, id).toEqual([
        { state: 'open', answer: null, answered_at: null, answered_by: null, version: 1 },
      ]);
    }
  });

  it.each<[string, JsonObject]>([
    ['a key of 65 characters', { key: 'a'.repeat(65) }],
    ['a key that starts with a digit', { key: '1a' }],
    ['a key with a blank', { key: 'profile phone' }],
    ['an empty asked_for', { asked_for: '' }],
    ['an asked_for of 65 characters', { asked_for: 'a'.repeat(65) }],
    ['an unknown state', { state: 'closed' }],
    ['six choices', { choices: [1, 2, 3, 4, 5, 6] }],
    ['choices that are no list', { choices: { a: 1 } }],
    ['choices of 16,385 octets', { choices: choiceOf(16_385) }],
    ['an answer of 16,385 octets', { state: 'answered', answer: choiceOf(16_385) }],
    ['an answer while it is open', { answer: ['x'] }],
    ['an answer to a skipped one', { state: 'skipped', answer: ['x'] }],
    ['an answered one without an answer', { state: 'answered' }],
    ['version 0', { version: 0 }],
  ])('refuses %s', async (_what, over) => {
    expect(await each([over])).toEqual([CHECK]);
  });

  it('accepts every value at its limit', async () => {
    expect(
      await each([
        { key: `a${'.Z_9'.repeat(15)}bcd`, asked_for: 'a'.repeat(64) },
        { choices: null },
        { choices: [1, 2, 3, 4, 5] },
        { choices: choiceOf(16_384) },
        { state: 'answered', answer: choiceOf(16_384) },
        { state: 'skipped' },
      ]),
    ).toEqual([1]);
  });

  it('has each question once in a tenant', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => [
        await code(c, rowOf(tenant)),
        await code(c, rowOf(tenant, { key: 'fact.pricing' })),
        await code(c, rowOf(tenant)),
      ]);
      expect(got, id).toEqual([1, 1, UNIQUE]);
    }
  });
});
