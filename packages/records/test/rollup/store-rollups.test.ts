// TS9BS07 (spec Q32.33): every totals case of the frozen store tests (`store-cases.json`, read only)
// asked of a store with stored totals, on both storage settings (`pnpm test:legacy` runs the legacy
// layout). Each case has a rollup of its own with the fields it needs: built over other values of the
// same records, then brought up to date by one pass, so both the building and the upkeep are in the
// answer. Which cases are answered from it is named here: one that silently goes live fails.
import type { TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { beforeAll, describe, expect, it } from 'vitest';
import type { RecordTypeDef } from '../../src/index.ts';
import { setRollupState } from '../../src/store/rollup/index.ts';
import table from '../contract/store-cases.json';
import { ref, withIds } from '../contract/support.ts';
import { type Query, refusalOf, storeOf } from './store-support.ts';
import {
  announce,
  buildAll,
  definition,
  inChange,
  putRecords,
  rollupOf,
  runPass,
  STORAGES,
  sampleType,
  startRollup,
  testTenants,
} from './support.ts';

/** The rollup of a case, by the short keys of the sample fields. */
interface Needs {
  date?: string;
  dims?: string[];
  measures?: string[];
}

/** Answered from stored totals. */
const ANSWERED: Record<string, Needs> = {
  'count of all rows, without the deleted one': {},
  'no group, nothing matches: one group of zeros': {
    dims: ['$text'],
    measures: ['$number', '$money'],
  },
  'sum of a number skips missing values': { measures: ['$number'] },
  'money sums and averages are per currency, in minor units': { measures: ['$money'] },
  'grouped by single choice, in option order, no value last': {
    dims: ['$choice'],
    measures: ['$number'],
  },
  'grouped by yes/no': { dims: ['$boolean'] },
  'grouped by text, in the und-x-icu order': { dims: ['$text'] },
  'grouped by user': { dims: ['$user'] },
  'grouped by number': { dims: ['$number'] },
  'grouped by date': { date: '$date' },
  'grouped by month of a date, with money sums': { date: '$date', measures: ['$money'] },
  'grouped by day of a date-time, in UTC': { date: '$date_time' },
  'grouped by week: weeks start on Monday': { date: '$date_time' },
  'grouped by quarter of a date': { date: '$date' },
  'grouped by year of a date-time': { date: '$date_time' },
  'grouped by month of a system column': { date: 'createdAt' },
  'grouped, under a filter': { dims: ['$user', '$choice'], measures: ['$number'] },
  'grouped, nothing matches: no group': { dims: ['$text', '$choice'] },
};
/** Computed live although the rollup holds every field: a range on a number, a condition on money. */
const COMPUTED: Record<string, Needs> = {
  'sum and average of a number under a filter': { dims: ['$number'], measures: ['$number'] },
  'a money average is rounded to a whole minor unit': { measures: ['$money'] },
};
/** Refused as by a store without stored totals. */
const REFUSED: Record<string, Needs> = {
  'sum of a text field': { dims: ['$text'] },
  'grouped by a multiple choice': {},
  'grouped by a date-time without a period': { date: '$date_time' },
  'a period on a number': { dims: ['$number'] },
  'a measure on an unknown field': { measures: ['$number'] },
};

const deps = { user: table.userId, now: () => new Date(table.now) };

it('every-case: the 25 cases are the 18 answered from stored totals, the 2 computed live and the 5 refused', () => {
  const lists = [ANSWERED, COMPUTED, REFUSED].map((list) => Object.keys(list));
  expect(lists.map((names) => names.length)).toEqual([18, 2, 5]);
  expect(lists.flat().sort()).toEqual(table.totals.map((c) => c.name).sort());
});

describe.each(STORAGES)('the frozen totals cases from stored totals, %s storage', (storage) => {
  const type: RecordTypeDef = sampleType(storage);
  const ids = table.rows.map(() => newId());
  let db: TenantDb;
  let version = 0;
  const tenantDb = testTenants();
  beforeAll(async () => {
    db = await tenantDb();
  });

  /** Every record with the values, the time and the deletion of the row `shift` further on. */
  async function write(shift: number): Promise<void> {
    version += 1;
    const records = table.rows.map((_, i) => {
      const row = table.rows[(i + shift) % table.rows.length] as (typeof table.rows)[number];
      const { values, createdAt } = row;
      const deleted = 'deleted' in row && row.deleted === true;
      return { id: ids[i] as string, values, createdAt, deleted, version };
    });
    await putRecords(db, type, records);
  }

  /** The one active rollup of the type: built over other values, then up to date with the rows. */
  async function rollupFor({ date, dims = [], measures = [] }: Needs): Promise<string> {
    await write(1);
    const id = await startRollup(
      db,
      definition(type, {
        dateField: date === undefined ? null : ref(type, date),
        grain: date === undefined ? 'none' : date === '$date' ? 'day' : 'hour',
        dims: dims.map((name) => ref(type, name)),
        measures: measures.map((name) => ref(type, name)),
      }),
    );
    await buildAll(db, id, type);
    await write(0);
    await announce(db, type, ids);
    expect(await runPass(db, id, type)).toBe(ids.length);
    const { state, syncedAt, memberCount } = await rollupOf(db, id);
    expect([state, syncedAt instanceof Date, memberCount]).toEqual(['live', true, 7]);
    return id;
  }

  it.each(table.totals)('every-case: $name', async (c) => {
    const needs = ANSWERED[c.name] ?? COMPUTED[c.name] ?? REFUSED[c.name];
    if (!needs) throw new Error('a case that stands in no list');
    const id = await rollupFor(needs);
    const query = { typeId: type.id, ...(withIds(type, c.query) as Query) };
    const ask = () =>
      storeOf(db, type, { ...deps, rollups: true, explainTotals: true }).totals(query);
    if (Object.hasOwn(REFUSED, c.name)) {
      const refused = await refusalOf(ask);
      expect(refused).toMatchObject({ issues: [{ code: c.expected.error }] });
      expect(refused).toEqual(await refusalOf(() => storeOf(db, type, deps).totals(query)));
    } else {
      const { computedAt, advice, ...result } = await ask();
      expect(result).toEqual(c.expected);
      const answered = Object.hasOwn(ANSWERED, c.name);
      expect(computedAt !== undefined).toBe(answered);
      expect(advice).toEqual(answered ? undefined : { reason: 'filter' });
    }
    // The next case has its own rollup alone.
    await inChange(db, (tx) => setRollupState(tx, [id], 'disabled', 'test'));
  });
});
