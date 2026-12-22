// T07DS14a review: `writeComputed` (records.md §6.15) after the KD2 repair writes its changes in
// rounds that name each record once, one `update` per shape of patch, and follows the search
// index and the record index for all changed records together (`syncSearchIndexMany`,
// `maintainIndexMany`). These cases pin what the per-record code did and the slices of
// `recalcComputed` never send: one record named by several changes of one call (each over the
// values the one before left), patches of different shapes in one call, removals that empty the
// search row and the index entry of several records at once, and every column-backed computed
// type of the `table` storage (money as amount and currency) in one statement. Both storages.
import { commitChange, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { type FieldDef, type RecordTypeDef, writeComputed } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type Case,
  corePlan,
  dropTenants,
  indexEntriesOf,
  insertRecords,
  inTenant,
  newCase,
  STORAGES,
  schemaWith,
  storedOf,
} from './records-formula-support.ts';

let planKey: string;
const tenants: string[] = [];
beforeAll(async () => {
  planKey = await corePlan();
}, 60_000);
afterAll(async () => {
  await dropTenants(tenants);
}, 120_000);

async function make(storage: 'json' | 'table'): Promise<Case> {
  const k = await newCase(planKey, storage);
  tenants.push(k.tenant.tenantId);
  return k;
}

/** `writeComputed(changes)` on `type` in one change of the case's tenant. */
const writer =
  (k: Case, type: RecordTypeDef) => (changes: { id: string; values: Record<string, Json> }[]) =>
    commitChange(k.db, {
      actor: { userId: null, staffId: null, requestId: 'test.formula' },
      action: 'test.write_computed',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => writeComputed(tx, type, changes as never),
      audit: () => ({}),
      events: () => [{ topic: 'test.write_computed', payload: {} }],
    });

/** The record ids of the type's search rows, sorted. */
const searchRows = async (k: Case): Promise<string[]> =>
  (
    await inTenant<{ r: string }>(
      k.tenant,
      `select record_id::text as r from tenant.search_index where type_id = $1::uuid order by 1`,
      [k.type.id],
    )
  ).map((x) => x.r);

describe.each(STORAGES)('writeComputed in rounds on the %s storage', (storage) => {
  it('a record named several times gets its changes in order; shapes mix; both indexes follow, removals included', async () => {
    const k = await make(storage);
    const [r0, r1, r2, r3] = (await insertRecords(k, 4)).map((r) => r.id) as [
      string,
      string,
      string,
      string,
    ];
    const { a, text } = k.ids;
    const schema = schemaWith(
      storage,
      k.ids,
      { a: 'number * 2', text: '"N" & number' },
      { indexed: true },
    );
    k.current = schema;
    const write = writer(k, schema.types.find((t) => t.id === k.type.id) as RecordTypeDef);

    expect(
      await write([
        { id: r2, values: { [a]: 5, [text]: 'alpha' } },
        { id: r0, values: { [a]: 7 } },
        { id: r2, values: { [a]: 6 } },
        { id: r1, values: { [text]: 'beta' } },
        { id: r3, values: { [a]: 1, [text]: 'gamma' } },
        { id: r2, values: { [text]: null } },
      ]),
    ).toEqual([r2, r0, r1, r3]);
    expect(await storedOf(k, [a, text])).toEqual([
      { [a]: 7, [text]: null },
      { [a]: null, [text]: 'beta' },
      { [a]: 6, [text]: null },
      { [a]: 1, [text]: 'gamma' },
    ]);
    expect(await indexEntriesOf(k, a)).toEqual([`${r0}=7`, `${r2}=6`, `${r3}=1`].sort());
    expect(await searchRows(k)).toEqual([r1, r3].sort());

    // The second write of an unchanged value is no change; removals empty both indexes.
    expect(
      await write([
        { id: r2, values: { [a]: 6 } },
        { id: r0, values: { [a]: null } },
        { id: r3, values: { [a]: null, [text]: null } },
        { id: r1, values: { [text]: null } },
      ]),
    ).toEqual([r0, r3, r1]);
    expect(await indexEntriesOf(k, a)).toEqual([`${r2}=6`]);
    expect(await searchRows(k)).toEqual([]);
  }, 120_000);
});

describe('writeComputed in rounds, the column-backed types of the table storage', () => {
  it('money, date, dateTime and boolean columns of several records in one call', async () => {
    const k = await make('table');
    const [r0, r1] = (await insertRecords(k, 2)).map((r) => r.id) as [string, string];
    const keys = ['money', 'date', 'date_time', 'boolean'];
    const type: RecordTypeDef = {
      ...k.type,
      fields: k.type.fields.map(
        (f): FieldDef => (keys.includes(f.key) ? { ...f, computed: { formula: 'number' } } : f),
      ),
    };
    const id = (key: string) => (type.fields.find((f) => f.key === key) as FieldDef).id;
    const write = writer(k, type);
    const columns = async () =>
      inTenant<Record<string, unknown>>(
        k.tenant,
        `select c_money::text as m, c_money_currency as cur, c_date::text as d,
                to_char(c_timestamptz at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS') as t,
                c_boolean as b
           from tenant.rt_sample where type_id = $1::uuid order by id`,
        [k.type.id],
      );

    expect(
      await write([
        {
          id: r0,
          values: {
            [id('money')]: { amount: 12345, currency: 'EUR' },
            [id('date')]: '2026-12-17',
            [id('date_time')]: '2026-12-17T10:11:12.000Z',
            [id('boolean')]: true,
          },
        },
        { id: r1, values: { [id('money')]: { amount: -5, currency: 'SEK' } } },
        { id: r1, values: { [id('boolean')]: false, [id('date')]: '2027-01-02' } },
      ]),
    ).toEqual([r0, r1]);
    expect(await columns()).toEqual([
      { m: '12345', cur: 'EUR', d: '2026-12-17', t: '2026-12-17T10:11:12', b: true },
      { m: '-5', cur: 'SEK', d: '2027-01-02', t: null, b: false },
    ]);

    expect(
      await write([
        { id: r0, values: { [id('money')]: null, [id('boolean')]: true } },
        { id: r1, values: { [id('money')]: null, [id('date')]: null } },
      ]),
    ).toEqual([r0, r1]);
    expect(await columns()).toEqual([
      { m: null, cur: null, d: '2026-12-17', t: '2026-12-17T10:11:12', b: true },
      { m: null, cur: null, d: null, t: null, b: false },
    ]);
  }, 120_000);
});
