// The write path of the shared record index (step T01BS01, docs/design/part-01.md §2.3, §4.7):
// `create`, `update` and `remove` keep the entries of a record in their own transaction, one per
// kept field with a value, in the column of its kind, equal to what `indexValueSql` reads from the
// stored row, on both storage settings.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createRecordStore, type RecordStore, type RecordTypeDef } from '../src/index.ts';
import { INDEX_FIELD_TYPES, indexColumnOf, indexValueSql } from '../src/store/index-entries.ts';
import { systemPolicy } from '../src/system.ts';
import { recordTablesOf, sampleSchema, testIndexTable } from '../src/testing.ts';

const STORAGES = ['json', 'table'] as const;
const USER = newId();
const SUPPORTED = [
  'number',
  'date',
  'date_time',
  'choice',
  'reference',
  'user',
  'text',
  'email',
  'phone',
  'url',
];
const UNSUPPORTED = ['long_text', 'money', 'boolean', 'multi_choice'];

interface Entry {
  field: string;
  column: string;
  value: string;
}

describe('which fields the index keeps', () => {
  it('keeps number, date, date-time, choice, reference, user, org unit, legal entity and the text types, each in its column', () => {
    expect([...INDEX_FIELD_TYPES].sort()).toEqual(
      [
        'choice',
        'date',
        'dateTime',
        'number',
        'orgUnit',
        'legalEntity',
        'reference',
        'user',
        'text',
        'email',
        'phone',
        'url',
      ].sort(),
    );
    for (const type of ['text', 'email', 'phone', 'url'] as const) {
      expect(indexColumnOf({ type })).toBe('v_text');
    }
    expect(indexColumnOf({ type: 'number' })).toBe('v_num');
    expect(indexColumnOf({ type: 'date' })).toBe('v_date');
    expect(indexColumnOf({ type: 'dateTime' })).toBe('v_time');
    expect(indexColumnOf({ type: 'choice' })).toBe('v_text');
    expect(indexColumnOf({ type: 'reference' })).toBe('v_id');
    expect(indexColumnOf({ type: 'user' })).toBe('v_id');
    expect(indexColumnOf({ type: 'orgUnit' })).toBe('v_id');
    expect(indexColumnOf({ type: 'legalEntity' })).toBe('v_id');
    for (const type of ['longText', 'money', 'boolean', 'multiChoice'] as const) {
      expect(indexColumnOf({ type })).toBeNull();
    }
  });
});

describe.each(STORAGES)('index entries on %s storage', (storage) => {
  let tenant: TestTenant;
  let db: TenantDb;
  let base: RecordTypeDef;

  const f = (key: string): string => {
    const field = base.fields.find((x) => x.key === key);
    if (!field) throw new Error(`no field ${key}`);
    return field.id;
  };
  /** The sample type with exactly the fields of `flagged` (short keys) flagged `indexed`. */
  const typeWith = (flagged: readonly string[]): RecordTypeDef => ({
    ...base,
    fields: base.fields.map(({ indexed: _indexed, ...field }) =>
      flagged.includes(field.key) ? { ...field, indexed: true } : field,
    ),
  });
  const storeWith = (flagged: readonly string[]): RecordStore => {
    const schema = sampleSchema();
    const type = typeWith(flagged);
    return createRecordStore({
      db,
      schema: { types: schema.types.map((t) => (t.id === type.id ? type : t)) },
      policy: systemPolicy(),
      actor: { userId: USER, staffId: null, requestId: 'test.index-entries' },
    });
  };
  const byKey = (values: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(values).map(([k, v]) => [f(k), v])) as never;

  /** Reads the tenant's tables as `erp_admin` (it may read the index, never write it). */
  const read = <T>(fn: (q: (text: string, params?: unknown[]) => Promise<T[]>) => Promise<T[]>) =>
    withConn('admin', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      try {
        return await fn((text, params) => c.query(text, params ?? []) as Promise<T[]>);
      } finally {
        await c.query('rollback');
      }
    });

  /** The entries of a record, by field short key, with the value of the one column that is set. */
  const entries = async (recordId: string): Promise<Record<string, Entry>> => {
    const rows = await read<{
      field_id: string;
      v_num: string | null;
      v_date: string | null;
      v_time: string | null;
      v_text: string | null;
      v_id: string | null;
      set: number;
    }>((q) =>
      q(
        `select field_id::text, v_num::text, v_date::text, v_time::text, v_text, v_id::text,
                num_nonnulls(v_num, v_date, v_time, v_text, v_id) as set
           from ${testIndexTable()}
          where type_id = $1::uuid and record_id = $2::uuid`,
        [base.id, recordId],
      ),
    );
    const out: Record<string, Entry> = {};
    for (const row of rows) {
      const field = base.fields.find((x) => x.id === row.field_id);
      expect(Number(row.set)).toBe(1);
      const column = (['v_num', 'v_date', 'v_time', 'v_text', 'v_id'] as const).find(
        (c) => row[c] !== null,
      ) as string;
      out[field?.key ?? row.field_id] = {
        field: row.field_id,
        column,
        value: String(row[column as 'v_num']),
      };
    }
    return out;
  };

  /** What `indexValueSql` reads from the stored row, for every supported field with a value. */
  const indexed = async (recordId: string, keys: readonly string[]) => {
    const out: Record<string, string> = {};
    // The record table of the tenant's layout; a typed type keeps its own table.
    const table =
      base.storage === 'json' ? (await recordTablesOf(db)).records : `tenant."${base.table}"`;
    for (const key of keys) {
      const field = base.fields.find((x) => x.key === key);
      if (!field) throw new Error(`no field ${key}`);
      const [row] = await read<{ v: string | null }>((q) =>
        q(
          `select (${indexValueSql(base, field)})::text as v from ${table} r
            where r.type_id = $1::uuid and r.id = $2::uuid`,
          [base.id, recordId],
        ),
      );
      if (row?.v != null) out[key] = row.v;
    }
    return out;
  };

  const stateRows = () =>
    read<{ field_id: string; ready: boolean }>((q) =>
      q(
        `select field_id::text, ready from tenant.record_index_fields
          where type_id = $1::uuid order by field_id`,
        [base.id],
      ),
    );
  const stateKeys = async () =>
    (await stateRows()).map((r) => base.fields.find((x) => x.id === r.field_id)?.key).sort();

  const REF = newId();
  const OWNER = newId();
  const FULL = {
    text: 'Alpha',
    long_text: 'Long words',
    number: 12.5,
    money: { amount: 1050, currency: 'EUR' },
    date: '2031-05-04',
    date_time: '2031-05-04T10:20:30.000Z',
    boolean: true,
    choice: 'doing',
    multi_choice: ['red', 'blue'],
    reference: REF,
    user: OWNER,
    email: 'a@example.test',
    phone: '+49 30 1234',
    url: 'https://example.test',
  };
  // Every field flagged but `user`: unsupported flags have no effect, `user` has no state row.
  const FLAGGED = [...SUPPORTED.filter((k) => k !== 'user'), ...UNSUPPORTED];

  beforeAll(async () => {
    // The record index holds the entries of the shared record table; a moved type has its own indexes.
    tenant = await createTestTenant({ placement: 'shared' });
    db = getTenantDb(tenant.tenantId);
    const found = sampleSchema().types.find((t) => t.storage === storage);
    if (!found) throw new Error(`no ${storage} sample type`);
    base = found;
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('a type without a flagged field leaves no entry and no state row', async () => {
    const row = await storeWith([]).create(base.id, { values: byKey(FULL) });
    expect(await entries(row.id)).toEqual({});
    expect(await stateRows()).toEqual([]);
  });

  it('writes one entry per supported flagged field with a value, as indexValueSql reads it', async () => {
    const row = await storeWith(FLAGGED).create(base.id, { values: byKey(FULL) });
    const got = await entries(row.id);
    const kept = SUPPORTED.filter((k) => k !== 'user');
    expect(Object.keys(got).sort()).toEqual([...kept].sort());
    expect(got.number).toMatchObject({ column: 'v_num', value: '12.5' });
    expect(got.date).toMatchObject({ column: 'v_date', value: '2031-05-04' });
    expect(got.date_time?.column).toBe('v_time');
    expect(new Date(String(got.date_time?.value)).toISOString()).toBe(FULL.date_time);
    expect(got.choice).toMatchObject({ column: 'v_text', value: 'doing' });
    expect(got.reference).toMatchObject({ column: 'v_id', value: REF });
    expect(got.text).toMatchObject({ column: 'v_text', value: 'Alpha' });
    expect(got.email).toMatchObject({ column: 'v_text', value: 'a@example.test' });
    expect(got.phone).toMatchObject({ column: 'v_text', value: '+49301234' });
    expect(got.url).toMatchObject({ column: 'v_text', value: 'https://example.test' });
    const want = await indexed(row.id, kept);
    expect(Object.fromEntries(Object.entries(got).map(([k, e]) => [k, e.value]))).toEqual(want);
    // No long-text, boolean, money or multi-choice entry; no entry for `user`, neither flagged
    // nor with a state row.
    for (const key of [...UNSUPPORTED, 'user']) expect(got[key]).toBeUndefined();
  });

  it('gives a flagged supported field a state row, not ready, on its first write', async () => {
    const rows = await stateRows();
    expect(await stateKeys()).toEqual(SUPPORTED.filter((k) => k !== 'user').sort());
    expect(rows.every((r) => r.ready === false)).toBe(true);
  });

  it('writes no entry for an empty value', async () => {
    const { number: _n, choice: _c, ...rest } = FULL;
    const row = await storeWith(FLAGGED).create(base.id, { values: byKey(rest) });
    const got = await entries(row.id);
    expect(Object.keys(got).sort()).toEqual([
      'date',
      'date_time',
      'email',
      'phone',
      'reference',
      'text',
      'url',
    ]);
  });

  it('an update that changes a value replaces its entry, one that clears it deletes it', async () => {
    const store = storeWith(FLAGGED);
    const row = await store.create(base.id, { values: byKey(FULL) });
    const saved = await store.update(base.id, row.id, {
      expectedVersion: 1,
      values: byKey({ number: -3, choice: 'done', date: null, reference: null, text: 'Beta' }),
    });
    const got = await entries(saved.id);
    expect(Object.keys(got).sort()).toEqual([
      'choice',
      'date_time',
      'email',
      'number',
      'phone',
      'text',
      'url',
    ]);
    expect(got.number).toMatchObject({ column: 'v_num', value: '-3' });
    expect(got.text).toMatchObject({ column: 'v_text', value: 'Beta' });
    expect(got.choice).toMatchObject({ column: 'v_text', value: 'done' });
    // `user` has a value but neither a flag nor a state row: it is not in the index.
    const want = await indexed(
      saved.id,
      SUPPORTED.filter((k) => k !== 'user'),
    );
    expect(Object.fromEntries(Object.entries(got).map(([k, e]) => [k, e.value]))).toEqual(want);
  });

  it('remove leaves no entry', async () => {
    const store = storeWith(FLAGGED);
    const row = await store.create(base.id, { values: byKey(FULL) });
    expect(Object.keys(await entries(row.id)).length).toBe(9);
    await store.remove(base.id, row.id, { expectedVersion: 1 });
    expect(await entries(row.id)).toEqual({});
  });

  it('keeps the entries of a field un-flagged after it got a state row up to date', async () => {
    const flagged = storeWith(FLAGGED);
    const row = await flagged.create(base.id, { values: byKey(FULL) });
    // No field is flagged now; the state rows still name nine of them.
    const plain = storeWith([]);
    await plain.update(base.id, row.id, {
      expectedVersion: 1,
      values: byKey({ number: 99, date_time: null, user: newId() }),
    });
    const got = await entries(row.id);
    expect(Object.keys(got).sort()).toEqual([
      'choice',
      'date',
      'email',
      'number',
      'phone',
      'reference',
      'text',
      'url',
    ]);
    expect(got.number?.value).toBe('99');
    const made = await plain.create(base.id, { values: byKey({ ...FULL, choice: 'todo' }) });
    const fresh = await entries(made.id);
    expect(Object.keys(fresh).sort()).toEqual([
      'choice',
      'date',
      'date_time',
      'email',
      'number',
      'phone',
      'reference',
      'text',
      'url',
    ]);
    expect(fresh.choice?.value).toBe('todo');
    expect(await indexed(made.id, Object.keys(fresh))).toEqual(
      Object.fromEntries(Object.entries(fresh).map(([k, e]) => [k, e.value])),
    );
    // No state row was added for a field nobody flagged.
    expect(await stateKeys()).not.toContain('user');
  });

  it('a field flagged later gets its state row and entries from the next write on', async () => {
    const store = storeWith([...FLAGGED, 'user']);
    const row = await store.create(base.id, { values: byKey(FULL) });
    const got = await entries(row.id);
    expect(got.user).toMatchObject({ column: 'v_id', value: OWNER });
    expect(await stateKeys()).toEqual([...SUPPORTED].sort());
  });

  it('keeps the entry of a field removed from the type while the record lives', async () => {
    const row = await storeWith(FLAGGED).create(base.id, { values: byKey(FULL) });
    // The `number` field is removed (a tombstone); a rollback may bring it back with its values.
    const type = typeWith(FLAGGED);
    const without = { ...type, fields: type.fields.filter((x) => x.key !== 'number') };
    const schema = sampleSchema();
    const store = createRecordStore({
      db,
      schema: { types: schema.types.map((t) => (t.id === without.id ? without : t)) },
      policy: systemPolicy(),
      actor: { userId: USER, staffId: null, requestId: 'test.index-entries' },
    });
    await store.update(base.id, row.id, {
      expectedVersion: 1,
      values: Object.fromEntries([[f('choice'), 'done']]) as never,
    });
    const got = await entries(row.id);
    expect(got.number).toMatchObject({ column: 'v_num', value: '12.5' });
    expect(got.choice).toMatchObject({ column: 'v_text', value: 'done' });
    // The value is still in the row, so the entry is right when the field comes back.
    expect(await indexed(row.id, ['number'])).toEqual({ number: '12.5' });
    await store.remove(base.id, row.id, { expectedVersion: 2 });
    expect(await entries(row.id)).toEqual({});
  });

  it('a text value longer than 200 characters has the first 200 as its entry', async () => {
    const store = storeWith(FLAGGED);
    const head = 'Ä'.repeat(150) + 'b'.repeat(50);
    const long = { ...FULL, text: `${head}one`, url: `https://example.test/${'x'.repeat(300)}` };
    const row = await store.create(base.id, { values: byKey(long) });
    const got = await entries(row.id);
    expect(got.text).toMatchObject({ column: 'v_text', value: head });
    expect(got.url?.value).toBe(long.url.slice(0, 200));
    expect(Object.fromEntries(Object.entries(got).map(([k, e]) => [k, e.value]))).toEqual(
      await indexed(row.id, Object.keys(got)),
    );
    // Another value with the same first 200 characters keeps the same entry; a short one replaces it.
    await store.update(base.id, row.id, {
      expectedVersion: 1,
      values: byKey({ text: `${head}two` }),
    });
    expect((await entries(row.id)).text?.value).toBe(head);
    await store.update(base.id, row.id, { expectedVersion: 2, values: byKey({ text: 'short' }) });
    expect((await entries(row.id)).text?.value).toBe('short');
    // An empty text is no value (records.md §2.2): its entry goes.
    await store.update(base.id, row.id, { expectedVersion: 3, values: byKey({ text: '  ' }) });
    expect((await entries(row.id)).text).toBeUndefined();
  });

  it('every sample field flagged: entries equal indexValueSql for every supported field', async () => {
    const all = base.fields.map((x) => x.key);
    const row = await storeWith(all).create(base.id, { values: byKey(FULL) });
    const got = await entries(row.id);
    expect(Object.keys(got).sort()).toEqual([...SUPPORTED].sort());
    expect(Object.fromEntries(Object.entries(got).map(([k, e]) => [k, e.value]))).toEqual(
      await indexed(row.id, SUPPORTED),
    );
  });
});
