// Migration 0646_limits_text: limits stored as one JSON string become the object, so that
// 0646_limits_zero, which comes right after it, can read them. Runs in transactions that are rolled
// back.
import { readdirSync, readFileSync } from 'node:fs';
import { newId } from '@erp/db/id';
import { type SqlRunner, withConn } from '@erp/db/testing';
import { expect, it } from 'vitest';

const DIR = new URL('../../migrations/platform/', import.meta.url);
const TEXT = readFileSync(new URL('0646_limits_text.sql', DIR), 'utf8');
const ZERO = readFileSync(new URL('0646_limits_zero.sql', DIR), 'utf8');

/** Runs `fn` as the migrator in a transaction that is rolled back. */
const rolledBack = (fn: (c: SqlRunner) => Promise<void>) =>
  withConn('migrator', 'platform', async (c) => {
    await c.query('begin');
    try {
      // The migrations go over every offer, those of other tests too, and run long before 4202 made
      // what a published one gives unchangeable. First, so that nothing waits for the lock of it.
      await c.query('alter table platform.trial_offers disable trigger trial_offers_version_fixed');
      await fn(c);
    } finally {
      await c.query('rollback');
    }
  });

/**
 * An offer whose limits are exactly `limits`, given as the text of a JSON value. A draft: 0646 runs long
 * before 4202, which fixes the limits of a published offer, and these tests run on a finished database.
 */
async function offerWith(c: SqlRunner, limits: string): Promise<string> {
  const [plan, id] = [`text${newId().replaceAll('-', '').slice(-10)}`, newId()];
  await c.query('insert into platform.plans (key, name) values ($1, $1)', [plan]);
  await c.query(
    `insert into platform.trial_offers (id, scope, plan_key, days, card_required, limits, status,
       created_by) values ($1::uuid, 'plan', $2, 14, false, ($3::text)::jsonb, 'draft', $1::uuid)`,
    [id, plan, limits],
  );
  return id;
}
async function overrideWith(c: SqlRunner, limits: string): Promise<string> {
  const id = newId();
  await c.query(
    `insert into platform.tenants (id, name, subdomain, region, database_id, plan_key)
     select $1::uuid, 'text', $2, d.region, d.id, (select key from platform.plans order by key limit 1)
       from platform.databases d where d.id = 'main'`,
    [id, `text-${id.slice(-12)}`],
  );
  await c.query(
    `insert into platform.tenant_overrides (tenant_id, limits) values ($1::uuid, ($2::text)::jsonb)`,
    [id, limits],
  );
  return id;
}
const limitsOf = async (c: SqlRunner, table: string, key: string, id: string) =>
  (await c.query(`select limits from platform.${table} where ${key} = $1::uuid`, [id]))[0]?.limits;
/** The value as the driver stored it: the text of the object, encoded once more. */
const twice = (value: object) => JSON.stringify(JSON.stringify(value));

it('runs right before 0646_limits_zero', () => {
  const names = readdirSync(DIR).sort();
  expect(names[names.indexOf('0646_limits_zero.sql') - 1]).toBe('0646_limits_text.sql');
});

it('makes the object of a string, and the next migration then takes its zeros out', async () => {
  await rolledBack(async (c) => {
    const offer = await offerWith(c, twice({ 'records.count': 0, 'ai.tokens_month': 7 }));
    const override = await overrideWith(c, twice({ 'rate.user': 0, seats: 0, 'records.count': 5 }));
    const whole = await offerWith(c, '{"seats": 3}');
    await c.query(TEXT);
    await c.query(TEXT);
    const defaults = { 'email.external': 0, 'storage.bytes': 1073741824, 'rate.key': 60 };
    expect(await limitsOf(c, 'trial_offers', 'id', offer)).toEqual({
      ...defaults,
      'records.count': 0,
      'ai.tokens_month': 7,
    });
    await c.query(ZERO);
    expect(await limitsOf(c, 'trial_offers', 'id', offer)).toEqual({
      ...defaults,
      'ai.tokens_month': 7,
    });
    expect(await limitsOf(c, 'tenant_overrides', 'tenant_id', override)).toEqual({
      seats: 0,
      'records.count': 5,
    });
    // One that was an object already is not touched.
    expect(await limitsOf(c, 'trial_offers', 'id', whole)).toEqual({ seats: 3 });
  });
});

it('without it 0646_limits_zero stops at such a row', async () => {
  await rolledBack(async (c) => {
    await offerWith(c, twice({ seats: 1 }));
    await expect(c.query(ZERO)).rejects.toThrow(/jsonb_each/);
  });
});

it.each(['"no json"', '"[1]"', '[1]', '7', 'null'])(
  'stops and names the row when the limits are %s',
  async (limits) => {
    await rolledBack(async (c) => {
      const id = await offerWith(c, limits);
      await expect(c.query(TEXT)).rejects.toThrow(new RegExp(`by hand first:.*trial_offers ${id}`));
    });
  },
);
