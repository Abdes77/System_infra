// Migration 5984 (TUI08S06): the limits of trial offers and the descriptions of plans that the old
// staff API stored as one JSON string become objects. The driver of that time made the fault, by encoding
// a text for `::jsonb` once more; it no longer does (packages/db/src/json-types.ts), so the statements
// below store the same strings themselves (`stored`). The file runs on temporary copies of
// the two tables, so it changes no row another test reads. Below it: what the readers of the two
// columns make of such a value (`storedMap`).
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { authDb, platformApi, type SqlRunner, storedMap } from '../../src/index.ts';
import { newTenantId as uuid } from '../../src/testing.ts';

const MIGRATION = readFileSync(
  new URL('../../migrations/platform/5984_trial_limits_repair.sql', import.meta.url),
  'utf8',
);
/** The statements of the file, one by one: a query of the pool takes one. */
const statements = MIGRATION.replace(/^--.*$/gm, '')
  .split(';')
  .filter((text) => text.trim() !== '');
const GUARDS = {
  'email.external': 0,
  'ai.tokens_month': 200_000,
  'storage.bytes': 1_073_741_824,
  'rate.key': 60,
};
const HIGH = { ...GUARDS, 'email.external': 25, 'rate.key': 500 };

/** What the old code left in the column for its parameter: a text as one JSON string, else the document. */
const stored = (json: unknown): string => JSON.stringify(json);
/** The statements of `trials.offers.save` and `plans.save` before the repair, for `stored`. */
const OLD_OFFER = `insert into platform.trial_offers (id, scope, code, plan_key, days, card_required, status, created_by, limits)
  values ($1::uuid, 'campaign', $2::text, 'p', 14, false, $3::text, $1::uuid, $4::text::jsonb)`;
const OLD_OFFER_CHANGE =
  'update platform.trial_offers set limits = coalesce($2::text::jsonb, limits) where code = $1';
const OLD_PLAN =
  'insert into platform.plans (key, name, description) values ($1, $1, $2::text::jsonb)';

afterEach(() => {
  vi.restoreAllMocks();
});

/** Runs `work` in a transaction of the shared pool with empty temporary copies, and rolls back. */
async function onCopies(work: (run: SqlRunner['query'], tx: SqlRunner) => Promise<void>) {
  const done = new Error('rolled back');
  await authDb('migrator')
    .transaction(async (tx) => {
      for (const table of ['trial_offers', 'plans']) {
        await tx.query(`create temp table ${table} (like platform.${table} including defaults)`);
      }
      await work(
        ((text: string, params?: unknown[]) =>
          tx.query(text.replaceAll('platform.', 'pg_temp.'), params)) as SqlRunner['query'],
        tx,
      );
      throw done;
    })
    .catch((error: unknown) => {
      if (error !== done) throw error;
    });
}

it('5984 makes an object of what the old code stored, touches nothing else, and may run again', async () => {
  await onCopies(async (run) => {
    const offer = (name: string, json: unknown, status = 'active') =>
      run(OLD_OFFER, [uuid(), name, status, stored(json)]);
    await offer('some limits', JSON.stringify({ 'email.external': 25, 'records.count': 7 }));
    await offer('no limits, ended', JSON.stringify({}), 'ended');
    await offer('every guard', JSON.stringify(HIGH));
    await offer('changed by the old code', JSON.stringify({}));
    await run(OLD_OFFER_CHANGE, [
      'changed by the old code',
      stored(JSON.stringify({ 'rate.key': 5 })),
    ]);
    // An object is no fault, whatever it lacks.
    await offer('an object without guards', { 'records.count': 7 });
    await offer('a list', JSON.stringify([1]));
    await offer('plain text', 'none');
    await run(
      `insert into platform.trial_offers (id, scope, code, plan_key, days, card_required, created_by)
       values ($1::uuid, 'campaign', 'left out', 'p', 14, false, $1::uuid)`,
      [uuid()],
    );
    const map = { en: 'Text', ar: 'نص "x" \\ 1' };
    await run(OLD_PLAN, ['a map', stored(JSON.stringify(map))]);
    await run(OLD_PLAN, ['an empty map', stored(JSON.stringify({}))]);
    await run(OLD_PLAN, ['an object', stored(map)]);
    await run(OLD_PLAN, ['plain text', stored('For small teams')]);
    await run(OLD_PLAN, ['a number as text', stored('7')]);

    const read = async () => ({
      offers: Object.fromEntries(
        (await run('select code as name, limits as value from platform.trial_offers')).map((r) => [
          r.name,
          r.value,
        ]),
      ),
      plans: Object.fromEntries(
        (await run('select key as name, description as value from platform.plans')).map((r) => [
          r.name,
          r.value,
        ]),
      ),
    });
    const before = await read();
    // The fault itself: a string where a map belongs.
    expect(before.offers['some limits']).toBe('{"email.external":25,"records.count":7}');
    expect(before.plans['a map']).toBe(JSON.stringify(map));

    expect(statements).toHaveLength(2);
    const migrate = async () => {
      const changed: string[][] = [];
      for (const [at, text] of statements.entries()) {
        const rows = await run(`${text} returning ${at === 0 ? 'key' : 'code'} as name`);
        changed.push(rows.map((r) => String(r.name)).sort());
      }
      return changed;
    };
    expect(await migrate()).toEqual([
      ['a map', 'an empty map'],
      ['changed by the old code', 'every guard', 'no limits, ended', 'some limits'],
    ]);
    const after = {
      offers: {
        ...before.offers,
        'some limits': { ...GUARDS, 'email.external': 25, 'records.count': 7 },
        'no limits, ended': GUARDS,
        'every guard': HIGH,
        'changed by the old code': { ...GUARDS, 'rate.key': 5 },
      },
      plans: { ...before.plans, 'a map': map, 'an empty map': {} },
    };
    expect(await read()).toEqual(after);
    // In the database too, no map is left as a string: neither of the rows the old code wrote.
    const strings = async (table: string, name: string, column: string) =>
      (
        await run(`select ${name} as name from platform.${table}
          where jsonb_typeof(${column}) = 'string' order by 1`)
      ).map((r) => r.name);
    expect(await strings('trial_offers', 'code', 'limits')).toEqual(['a list', 'plain text']);
    expect(await strings('plans', 'key', 'description')).toEqual([
      'a number as text',
      'plain text',
    ]);
    // The values written out in the file are the defaults of the column.
    expect(after.offers['left out']).toEqual(GUARDS);
    expect(await migrate()).toEqual([[], []]);
    expect(await read()).toEqual(after);
  });
});

it('5984 reads a 0 of the old code as "not set" for exactly the keys of 0646, any other 0 as none', async () => {
  const keysOf = (sql: string) => {
    const list = /array\[\s*('[a-zA-Z._']+(?:,\s*'[a-zA-Z._']+)*)\s*\]/.exec(sql)?.[1] ?? '';
    return list.split(/,\s*/).map((key) => key.slice(1, -1));
  };
  const zeros = readFileSync(
    new URL('../../migrations/platform/0646_limits_zero.sql', import.meta.url),
    'utf8',
  );
  const keys = keysOf(zeros);
  expect(keys.length).toBeGreaterThan(20);
  expect(keysOf(MIGRATION).sort()).toEqual(keys.sort());
  await onCopies(async (run) => {
    const put = (name: string, limits: Record<string, number>) =>
      run(OLD_OFFER, [uuid(), name, 'active', stored(JSON.stringify(limits))]);
    await put('zeros', { ...Object.fromEntries(keys.map((key) => [key, 0])), seats: 0 });
    await put('others', { 'records.count': 7, 'storage.bytes': 0, 'email.perDay': 0 });
    for (const text of statements) await run(text);
    const rows = await run('select code, limits from platform.trial_offers');
    expect(Object.fromEntries(rows.map((r) => [r.code, r.limits]))).toEqual({
      zeros: { ...GUARDS, seats: 0 },
      others: { ...GUARDS, 'records.count': 7, 'email.perDay': 0 },
    });
  });
});

it('5984 takes the plans before the offers, as a save of an offer does, so the two never deadlock', () => {
  const at = (table: string) => MIGRATION.indexOf(`\nupdate platform.${table}\n`);
  expect(at('plans')).toBeGreaterThan(0);
  expect(at('trial_offers')).toBeGreaterThan(at('plans'));
});

describe('a value that is no map', () => {
  it('storedMap says so, logs the column and the row without the value, and reads a string', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(storedMap({ a: 1 }, 't.c')).toEqual({ map: { a: 1 }, sound: true });
    expect(log).not.toHaveBeenCalled();
    expect(storedMap('{"secret":1}', 't.c', 'r1')).toEqual({ map: { secret: 1 }, sound: false });
    for (const value of ['text', '[1]', '7', [1], 7, null]) {
      expect(storedMap(value, 't.c')).toEqual({ map: null, sound: false });
    }
    expect(log).toHaveBeenCalledTimes(7);
    expect(log.mock.calls[0]).toEqual(['platform.not_a_map {"column":"t.c","row":"r1"}']);
  });

  it('plans_public gives the description of a plan the old code wrote, and logs the fault', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const [key, plain] = [`tl-${uuid().slice(-12)}`, `tl-${uuid().slice(-12)}`];
    const admin = authDb('admin');
    try {
      await admin.query(OLD_PLAN, [key, stored(JSON.stringify({ en: 'Text' }))]);
      await admin.query(OLD_PLAN, [plain, stored('Text')]);
      await admin.query('update platform.plans set public = true where key = any($1::text[])', [
        [key, plain],
      ]);
      const plans = await platformApi('client').plans_public();
      expect(plans.find((p) => p.key === key)?.description).toEqual({ en: 'Text' });
      expect(plans.find((p) => p.key === plain)?.description).toEqual({});
      for (const row of [key, plain]) {
        expect(log).toHaveBeenCalledWith(
          `platform.not_a_map ${JSON.stringify({ column: 'plans.description', row })}`,
        );
      }
    } finally {
      await authDb('migrator').query('delete from platform.plans where key = any($1::text[])', [
        [key, plain],
      ]);
    }
  });
});
