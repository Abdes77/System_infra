// The fill of the shared record index (step T01BS03, docs/design/part-01.md §2.3 forks 3 and 4):
// pass 1 gives every flagged, supported field a state row; pass 2 fills the records that existed
// before it, page by page, only 60 seconds after the row was created, and makes the field ready
// on the page that finds no record left. The entries equal what the write path (`maintainIndex`)
// writes, also while creates, updates and removes go through the store at the same time.
import { commitChange, getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  createRecordStore,
  ensureRecordIndexFields,
  type FillBudget,
  type FillResult,
  fillRecordIndex,
  type RecordTypeDef,
  type SchemaView,
} from '../src/index.ts';
import { indexColumnOf, indexValueSql, maintainIndex } from '../src/store/index-entries.ts';
import { systemPolicy } from '../src/system.ts';
import { insertRawRecord, recordTablesOf, sampleSchema, testIndexTable } from '../src/testing.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

const STORAGES = ['json', 'table'] as const;
const ACTOR = { userId: newId(), staffId: null, requestId: 'test.index-fill' };

/** A clock 61 seconds ahead: every state row made so far is past the 60-second rule. */
const later = () => new Date(Date.now() + 61_000);
/** A budget that lets one page run per call. */
function onePage(): FillBudget {
  let asked = 0;
  return { remainingMs: () => (asked > 0 ? 0 : 1_000), expired: () => asked++ >= 1 };
}
const unlimited: FillBudget = { remainingMs: () => Number.POSITIVE_INFINITY, expired: () => false };

// T01BS04 makes `insertRawRecord` write entries when the sample flags every field; the fill
// must find these records without entries.
vi.stubEnv('SAMPLE_FORCE_INDEXED', '');

function sampleType(storage: (typeof STORAGES)[number]): RecordTypeDef {
  const type = sampleSchema().types.find((t) => t.storage === storage);
  if (!type) throw new Error(`no ${storage} sample type`);
  return type;
}
const fieldOf = (type: RecordTypeDef, key: string) => {
  const field = type.fields.find((f) => f.key === key);
  if (!field) throw new Error(`no field ${key}`);
  return field;
};
const idOf = (type: RecordTypeDef, key: string): string => fieldOf(type, key).id;
const byId = (type: RecordTypeDef, values: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [idOf(type, k), v])) as never;
/** The sample type with exactly the fields of `flagged` (keys) flagged `indexed`. */
const flaggedType = (type: RecordTypeDef, flagged: readonly string[]): RecordTypeDef => ({
  ...type,
  fields: type.fields.map(({ indexed: _i, ...f }) =>
    flagged.includes(f.key) ? { ...f, indexed: true } : f,
  ),
});
const viewOf = (type: RecordTypeDef): SchemaView => ({ types: [type] });

/** Reads the tenant's tables as `erp_admin` (it may read the index, never write it). */
async function read<T>(tenantId: string, text: string, params: unknown[] = []): Promise<T[]> {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    try {
      return (await c.query(text, params)) as T[];
    } finally {
      await c.query('rollback');
    }
  });
}

/** Writes test rows the store never writes (stale entries, a hard-deleted record). */
function rawWrite(db: TenantDb, text: string, params: unknown[]): Promise<unknown> {
  return commitChange(db, {
    actor: ACTOR,
    action: 'test.index_fill',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => tx.query(text, params),
    audit: () => ({}),
    events: () => [{ topic: 'test.index_fill', payload: {} }],
  });
}

/** Inserts raw records, a few at a time; returns their ids in id order. */
async function insertMany(
  db: TenantDb,
  type: RecordTypeDef,
  count: number,
  make: (i: number) => { values: Record<string, unknown>; deleted?: boolean },
): Promise<string[]> {
  const ids: string[] = [];
  const BATCH = 16;
  for (let start = 0; start < count; start += BATCH) {
    const rows = await Promise.all(
      Array.from({ length: Math.min(BATCH, count - start) }, (_, k) => {
        const spec = make(start + k);
        return insertRawRecord(db, type.id, byId(type, spec.values), {
          id: newId(),
          ...(spec.deleted ? { deletedAt: new Date().toISOString() } : {}),
        });
      }),
    );
    ids.push(...rows.map((r) => r.id));
  }
  return ids.sort();
}

/** The entries of one field: record id to the text of the field's column. */
async function entriesOf(
  tenantId: string,
  type: RecordTypeDef,
  key: string,
): Promise<Map<string, string>> {
  const field = fieldOf(type, key);
  const column = indexColumnOf(field) as string;
  const rows = await read<{ record_id: string; v: string; set: number }>(
    tenantId,
    `select record_id::text, ${column}::text as v,
            num_nonnulls(v_num, v_date, v_time, v_text, v_id) as set
       from ${testIndexTable()} where type_id = $1::uuid and field_id = $2::uuid`,
    [type.id, field.id],
  );
  for (const row of rows) expect(Number(row.set)).toBe(1);
  return new Map(rows.map((r) => [r.record_id, r.v]));
}

/** What `indexValueSql` reads from every live record with a value: a fresh computation. */
async function freshOf(
  tenantId: string,
  type: RecordTypeDef,
  key: string,
): Promise<Map<string, string>> {
  const field = fieldOf(type, key);
  // The record table of the tenant's layout; a typed type keeps its own table.
  const table =
    type.storage === 'json'
      ? (await recordTablesOf(getTenantDb(tenantId))).records
      : `tenant."${type.table}"`;
  const rows = await read<{ id: string; v: string }>(
    tenantId,
    `select r.id::text, (${indexValueSql(type, field)})::text as v from ${table} r
      where r.type_id = $1::uuid and r.deleted_at is null
        and (${indexValueSql(type, field)}) is not null`,
    [type.id],
  );
  return new Map(rows.map((r) => [r.id, r.v]));
}

interface State {
  field_id: string;
  ready: boolean;
  fill_after: string | null;
  ready_at: string | null;
}
async function stateOf(tenantId: string, type: RecordTypeDef): Promise<Map<string, State>> {
  const rows = await read<State>(
    tenantId,
    `select field_id::text, ready, fill_after::text, ready_at::text
       from tenant.record_index_fields where type_id = $1::uuid`,
    [type.id],
  );
  const key = (id: string) => type.fields.find((f) => f.id === id)?.key ?? id;
  return new Map(rows.map((r) => [key(r.field_id), r]));
}

describe('the fill on json storage', () => {
  let tenant: TestTenant;
  let db: TenantDb;
  const base = sampleType('json');
  const type = flaggedType(base, ['number', 'long_text', 'money']);
  const view = viewOf(type);
  let ids: string[] = [];
  let live: string[] = [];
  const dead = new Set<string>();
  const valueless = new Set<string>();

  beforeAll(async () => {
    // The record index holds the entries of the shared record table; a moved type has its own indexes.
    tenant = await createTestTenant({ placement: 'shared' });
    db = getTenantDb(tenant.tenantId);
    // 2,500 records: every 7th without a number, every 11th soft-deleted.
    ids = await insertMany(db, base, 2_500, (i) => ({
      values: {
        ...(i % 7 === 0 ? {} : { number: i + 0.5 }),
        date: `2031-01-${String((i % 28) + 1).padStart(2, '0')}`,
        choice: ['todo', 'doing', 'done'][i % 3],
      },
      deleted: i % 11 === 0,
    }));
    const rows = await read<{ id: string; deleted: boolean; n: string | null }>(
      tenant.tenantId,
      `select id::text, deleted_at is not null as deleted,
              data->>'${idOf(base, 'number')}' as n
         from ${(await recordTablesOf(db)).records} where type_id = $1::uuid`,
      [base.id],
    );
    // Every seeded record is in the table read: an empty read would make every record live.
    expect(rows).toHaveLength(ids.length);
    for (const r of rows) {
      if (r.deleted) dead.add(r.id);
      else if (r.n === null) valueless.add(r.id);
    }
    live = ids.filter((id) => !dead.has(id));
  }, 120_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('pass 1 adds a state row for each flagged supported field, and writes only when one is missing', async () => {
    const audit = () =>
      read<{ n: string }>(
        tenant.tenantId,
        `select count(*)::text as n from tenant.audit_log where action = 'record_index.fields'`,
      );
    const added = await ensureRecordIndexFields(db, view);
    // `long_text` and `money` are flagged but of types the index does not keep.
    expect(added).toEqual([{ typeId: base.id, fieldId: idOf(base, 'number') }]);
    const state = await stateOf(tenant.tenantId, base);
    expect([...state.keys()]).toEqual(['number']);
    expect(state.get('number')).toMatchObject({ ready: false, fill_after: null, ready_at: null });
    expect((await audit())[0]?.n).toBe('1');
    expect(await ensureRecordIndexFields(db, view)).toEqual([]);
    expect((await audit())[0]?.n).toBe('1');
  });

  it('fills nothing under 60 seconds and says it is waiting', async () => {
    const result = await fillRecordIndex(db, view, unlimited, { now: () => new Date() });
    expect(result).toEqual({ pages: 0, records: 0, ready: [], waiting: true, done: false });
    // The default clock is the database's: the row is seconds old.
    expect((await fillRecordIndex(db, view, unlimited)).waiting).toBe(true);
    expect((await entriesOf(tenant.tenantId, base, 'number')).size).toBe(0);
  });

  it('fills 2,500 records page by page, ready only on the last call; stale entries go', async () => {
    const field = fieldOf(base, 'number');
    const middle = live.find((id, i) => i > 1_200 && !valueless.has(id)) as string;
    const deadOne = [...dead][5] as string;
    const valuelessOne = [...valueless][3] as string;
    // A record that is gone inside the range, and one after the last record.
    const gone = live.find((id, i) => i > 1_600 && !valueless.has(id)) as string;
    const after = newId();
    const stale = [
      { id: middle, v: -1 }, // a wrong value of a live record: replaced
      { id: deadOne, v: 2 }, // a soft-deleted record: removed
      { id: valuelessOne, v: 3 }, // a record without a value: removed
      { id: gone, v: 4 }, // a record that is gone: removed
      { id: after, v: 5 }, // a record after the last one, never there: removed by the empty page
    ];
    for (const s of stale) {
      await rawWrite(
        db,
        `insert into ${testIndexTable()} (tenant_id, type_id, record_id, field_id, v_num)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5)`,
        [tenant.tenantId, base.id, s.id, field.id, s.v],
      );
    }
    await rawWrite(
      db,
      `delete from ${(await recordTablesOf(db)).records} where tenant_id = $1::uuid and id = $2::uuid`,
      [tenant.tenantId, gone],
    );
    live = live.filter((id) => id !== gone);

    const calls: FillResult[] = [];
    for (let i = 0; i < 10; i++) {
      const result = await fillRecordIndex(db, view, onePage(), { now: later });
      calls.push(result);
      if (result.done) break;
      expect(result.pages).toBe(1);
      const state = (await stateOf(tenant.tenantId, base)).get('number');
      if (i < 3) {
        expect(state?.ready).toBe(false);
        expect(state?.fill_after).toBe(live[Math.min((i + 1) * 1_000, live.length) - 1]);
      }
    }
    // Live records: 2,500 less the soft-deleted ones, in pages of 1,000; then the empty page.
    expect(calls.map((c) => c.records)).toEqual([1_000, 1_000, live.length - 2_000, 0]);
    expect(calls.map((c) => c.ready.length)).toEqual([0, 0, 0, 1]);
    expect(calls.at(-1)).toMatchObject({ ready: [field.id], done: true, waiting: false });
    const state = (await stateOf(tenant.tenantId, base)).get('number');
    expect(state?.ready).toBe(true);
    expect(state?.ready_at).not.toBeNull();

    const got = await entriesOf(tenant.tenantId, base, 'number');
    expect(got).toEqual(await freshOf(tenant.tenantId, base, 'number'));
    expect(got.get(middle)).toBeDefined();
    expect(got.get(middle)).not.toBe('-1');
    for (const id of [...dead, ...valueless, gone, after]) expect(got.has(id)).toBe(false);
    expect(got.size).toBe(live.length - [...valueless].length);

    // One audit row and one outbox row per page.
    const [audit] = await read<{ n: string }>(
      tenant.tenantId,
      `select count(*)::text as n from tenant.audit_log where action = 'record_index.fill'`,
    );
    expect(audit?.n).toBe('4');
    const events = await read<{ payload: { typeId: string; fieldId: string; count: number } }>(
      tenant.tenantId,
      `select payload from tenant.outbox where topic = 'record_index.filled' order by created_at`,
    );
    expect(events.map((e) => e.payload.count)).toEqual([1_000, 1_000, live.length - 2_000, 0]);
    expect(events[0]?.payload).toMatchObject({ typeId: base.id, fieldId: field.id });

    // A ready field is left alone.
    expect(await fillRecordIndex(db, view, unlimited, { now: later })).toEqual({
      pages: 0,
      records: 0,
      ready: [],
      waiting: false,
      done: true,
    });
  }, 60_000);

  it('the entries equal what maintainIndex writes', async () => {
    const filled = await entriesOf(tenant.tenantId, base, 'number');
    // Rewrite every entry of the type through the write path and compare.
    await rawWrite(db, `delete from ${testIndexTable()} where type_id = $1::uuid`, [base.id]);
    await commitChange(db, {
      actor: ACTOR,
      action: 'test.index_fill',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        for (const id of ids) await maintainIndex(tx, type, id);
      },
      audit: () => ({}),
      events: () => [{ topic: 'test.index_fill', payload: {} }],
    });
    expect(await entriesOf(tenant.tenantId, base, 'number')).toEqual(filled);
  }, 60_000);

  it('two not-ready fields keep their own cursors', async () => {
    const two = flaggedType(base, ['number', 'date', 'choice']);
    const added = await ensureRecordIndexFields(db, viewOf(two));
    expect(added.map((a) => a.fieldId).sort()).toEqual(
      [idOf(base, 'date'), idOf(base, 'choice')].sort(),
    );
    // Same `created_at`: the field id decides, and `date` (…0105) comes before `choice` (…0108).
    const first = await fillRecordIndex(db, viewOf(two), onePage(), { now: later });
    expect(first.pages).toBe(1);
    let state = await stateOf(tenant.tenantId, base);
    expect(state.get('date')?.fill_after).toBe(live[999]);
    expect(state.get('choice')?.fill_after).toBeNull();
    // `date` goes on until it is ready, then `choice` starts from the beginning.
    for (let i = 0; i < 3; i++) await fillRecordIndex(db, viewOf(two), onePage(), { now: later });
    state = await stateOf(tenant.tenantId, base);
    expect(state.get('date')?.ready).toBe(true);
    expect(state.get('choice')?.fill_after).toBeNull();
    await fillRecordIndex(db, viewOf(two), onePage(), { now: later });
    state = await stateOf(tenant.tenantId, base);
    expect(state.get('choice')?.fill_after).toBe(live[999]);
    const rest = await fillRecordIndex(db, viewOf(two), unlimited, { now: later });
    expect(rest).toMatchObject({ ready: [idOf(base, 'choice')], done: true });
    for (const key of ['date', 'choice']) {
      expect(await entriesOf(tenant.tenantId, base, key)).toEqual(
        await freshOf(tenant.tenantId, base, key),
      );
    }
  }, 60_000);

  it('deletes a not-ready state row whose field is not in the view, never a ready one', async () => {
    const reference = fieldOf(base, 'reference');
    const added = await ensureRecordIndexFields(db, viewOf(flaggedType(base, ['reference'])));
    expect(added).toEqual([{ typeId: base.id, fieldId: reference.id }]);
    // A view without `reference` nor `number` (which is ready).
    const without = viewOf({
      ...type,
      fields: type.fields.filter((f) => f.key !== 'reference' && f.key !== 'number'),
    });
    // Under 60 seconds the row is left as it is: the view may be older than the field.
    expect(await fillRecordIndex(db, without, unlimited, { now: () => new Date() })).toMatchObject({
      pages: 0,
      done: true,
      waiting: false,
    });
    expect((await stateOf(tenant.tenantId, base)).has('reference')).toBe(true);
    const result = await fillRecordIndex(db, without, unlimited, { now: later });
    expect(result).toEqual({ pages: 0, records: 0, ready: [], waiting: false, done: true });
    const state = await stateOf(tenant.tenantId, base);
    expect(state.has('reference')).toBe(false);
    expect(state.get('number')?.ready).toBe(true);
    // A field whose type the index no longer keeps cannot be filled either.
    await ensureRecordIndexFields(db, viewOf(flaggedType(base, ['user'])));
    const retyped = viewOf({
      ...base,
      fields: base.fields.map((f) => (f.key === 'user' ? { ...f, type: 'longText' as const } : f)),
    });
    expect(await fillRecordIndex(db, retyped, unlimited, { now: later })).toMatchObject({
      pages: 0,
      done: true,
    });
    expect((await stateOf(tenant.tenantId, base)).has('user')).toBe(false);
  });
});

describe.each(STORAGES)('the fill on %s storage, with writes at the same time', (storage) => {
  let tenant: TestTenant;
  let db: TenantDb;
  const base = sampleType(storage);
  const type = flaggedType(base, ['number']);
  const view = viewOf(type);

  beforeAll(async () => {
    tenant = await createTestTenant({ placement: 'shared' });
    db = getTenantDb(tenant.tenantId);
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('no write fails, and the entries then equal a fresh computation', async () => {
    const ids = await insertMany(db, base, 2_400, (i) => ({
      values: i % 5 === 0 ? {} : { number: i },
    }));
    await ensureRecordIndexFields(db, view);
    const store = createRecordStore({ db, schema: view, policy: systemPolicy(), actor: ACTOR });

    let filling = true;
    const fills: FillResult[] = [];
    const fill = async () => {
      try {
        for (let i = 0; i < 50; i++) {
          const result = await fillRecordIndex(db, view, onePage(), { now: later });
          fills.push(result);
          if (result.done) return;
        }
      } finally {
        filling = false;
      }
    };
    // Writes spread over the whole id range, before and after the cursor, until the fill ends.
    const writes = async (worker: number) => {
      let n = 0;
      const made: { id: string; version: number }[] = [];
      while (filling || n < 30) {
        // Each worker has its own records (index modulo 3), so no write meets a stale version.
        const pick = ids[worker + 3 * ((n * 131) % Math.floor(ids.length / 3))] as string;
        const step = n % 4;
        if (step === 0) {
          const row = await store.create(base.id, { values: byId(base, { number: 9_000 + n }) });
          made.push({ id: row.id, version: row.version });
        } else if (step === 1) {
          const row = await store.get(base.id, pick);
          if (row) {
            await store.update(base.id, pick, {
              expectedVersion: row.version,
              values: byId(base, { number: n % 3 === 0 ? null : -n }),
            });
          }
        } else if (step === 2) {
          const row = await store.get(base.id, pick);
          if (row && worker === 0)
            await store.remove(base.id, pick, { expectedVersion: row.version });
        } else {
          const mine = made.shift();
          if (mine) {
            const saved = await store.update(base.id, mine.id, {
              expectedVersion: mine.version,
              values: byId(base, { number: 7 }),
            });
            made.push({ id: saved.id, version: saved.version });
          }
        }
        n++;
      }
    };
    await Promise.all([fill(), writes(0), writes(1), writes(2)]);
    expect(fills.at(-1)?.done).toBe(true);
    expect(fills.flatMap((f) => f.ready)).toEqual([idOf(base, 'number')]);
    expect((await stateOf(tenant.tenantId, base)).get('number')?.ready).toBe(true);
    expect(await entriesOf(tenant.tenantId, base, 'number')).toEqual(
      await freshOf(tenant.tenantId, base, 'number'),
    );
  }, 120_000);
});

// Step T02BS12 (design part-02 2.18): text, email, phone and URL fields need nothing new in the
// fill. A text field flagged before the index kept its type has no state row; pass 1 gives it one
// and pass 2 fills it, each entry the first 200 characters of the value.
describe.each(STORAGES)('the fill of text fields on %s storage', (storage) => {
  let tenant: TestTenant;
  let db: TenantDb;
  const base = sampleType(storage);
  const TEXT_KEYS = ['text', 'email', 'phone', 'url'];
  const view = viewOf(flaggedType(base, TEXT_KEYS));
  const prefix = 'p'.repeat(200);

  beforeAll(async () => {
    tenant = await createTestTenant({ placement: 'shared' });
    db = getTenantDb(tenant.tenantId);
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('pass 1 gives each its state row, pass 2 fills it with the first 200 characters', async () => {
    const ids = await insertMany(db, base, 120, (i) => ({
      values: {
        ...(i % 6 === 0 ? {} : { text: i % 3 === 0 ? `${prefix}${i}` : `word ${i % 9}` }),
        ...(i % 4 === 0
          ? {}
          : { email: `${'e'.repeat(i % 2 === 0 ? 230 : 3)}${i % 5}@example.test` }),
        ...(i % 5 === 0 ? {} : { phone: `+4930${1000 + (i % 11)}` }),
        ...(i % 7 === 0 ? {} : { url: `https://example.test/${'u'.repeat(240)}/${i % 4}` }),
      },
      deleted: i % 13 === 0,
    }));
    expect(ids).toHaveLength(120);
    const added = await ensureRecordIndexFields(db, view);
    expect(added.map((a) => a.fieldId).sort()).toEqual(TEXT_KEYS.map((k) => idOf(base, k)).sort());
    const result = await fillRecordIndex(db, view, unlimited, { now: later });
    expect(result).toMatchObject({ done: true, waiting: false });
    expect([...result.ready].sort()).toEqual(TEXT_KEYS.map((k) => idOf(base, k)).sort());
    const state = await stateOf(tenant.tenantId, base);
    for (const key of TEXT_KEYS) {
      expect(state.get(key)?.ready, key).toBe(true);
      const got = await entriesOf(tenant.tenantId, base, key);
      expect(got.size, key).toBeGreaterThan(50);
      expect(got, key).toEqual(await freshOf(tenant.tenantId, base, key));
      for (const v of got.values()) expect(v.length, key).toBeLessThanOrEqual(200);
    }
    const texts = [...(await entriesOf(tenant.tenantId, base, 'text')).values()];
    expect(texts.filter((v) => v === prefix).length).toBeGreaterThan(5);
    const urls = [...(await entriesOf(tenant.tenantId, base, 'url')).values()];
    expect(new Set(urls).size).toBe(1);
  });
});
