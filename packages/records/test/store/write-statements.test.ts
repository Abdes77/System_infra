// A recording of every statement the record store writes with (step TS10BS05). The write paths
// are brought together in TS10BS06, which must send the same text and parameters: what they send
// today is kept in `write-statements.json`. Every case runs for the sample `json` type in the
// `split` and in the `legacy` layout and for the sample `table` type, each on a tenant of its own
// whose layout `setRecordStorage` sets, so `RECORDS_TEST_LAYOUT` changes nothing. Recorded are
// the statements of the write transaction (`authorize`, `validate`, `apply` of `commitChange`),
// never the audit and outbox rows of `commitChange` itself, nor the reads before a write.
//
// `RECORD_STATEMENTS=write` writes the file; otherwise it is only read and a missing entry fails.
// Ids become `<id n>` in order of appearance (per case), times `<time>` (the fixed dateTime
// values of this file stay), hashes stay, white space of the text is folded.
import { readFileSync, writeFileSync } from 'node:fs';
import type { Change, TenantDb, TenantWriteTx, TestTenant } from '@erp/db';
import { commitChange, getTenantDb } from '@erp/db';
import { setRecordStorage } from '@erp/db/storage';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { formulaHash, plansOf } from '../../src/formula/plans.ts';
import {
  applyDeleteRules,
  createRecordStore,
  type FieldDef,
  fillNumbers,
  type RecordTypeDef,
  recalcComputed,
  type SchemaView,
  setRecordOwner,
  type Values,
  writeComputed,
} from '../../src/index.ts';
import { systemPolicy } from '../../src/system.ts';
import { sampleSchema } from '../../src/testing.ts';

interface Statement {
  text: string;
  params: unknown;
}

const rec = vi.hoisted(() => ({
  /** True while statements are recorded. */
  on: false,
  statements: [] as { text: string; params: unknown[] }[],
}));

vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const recording = <T extends TenantWriteTx>(tx: T): T => ({
    ...tx,
    tenantId: tx.tenantId,
    storage: tx.storage,
    query: ((text: string, params?: unknown[]) => {
      // A copy: what is kept is what was sent, whatever the caller does with the array later.
      if (rec.on) rec.statements.push({ text, params: structuredClone(params ?? []) });
      return tx.query(text, params as never);
    }) as T['query'],
  });
  return {
    ...real,
    commitChange: <T>(db: TenantDb, change: Change<T>) =>
      real.commitChange(db, {
        ...change,
        authorize: (tx: TenantWriteTx) => change.authorize(recording(tx)),
        validate: (tx: TenantWriteTx) => change.validate(recording(tx)),
        apply: (tx: TenantWriteTx) => change.apply(recording(tx)),
      }),
  };
});

// ---------- The schemas, with fixed ids ----------

const fixed = (n: number) => `0190a5e1-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const USER = fixed(0xaaaa);
const DATE_TIMES = ['2026-01-02T03:04:05.000Z', '2026-05-06T07:08:09.000Z'] as const;

type Storage = 'json' | 'table';
interface Variant {
  name: string;
  storage: Storage;
  layout: 'split' | 'legacy';
}
const VARIANTS: readonly Variant[] = [
  { name: 'json split', storage: 'json', layout: 'split' },
  { name: 'json legacy', storage: 'json', layout: 'legacy' },
  { name: 'table', storage: 'table', layout: 'split' },
];

const typeIn = (schema: SchemaView, storage: Storage): RecordTypeDef =>
  schema.types.find((t) => t.storage === storage) as RecordTypeDef;
const fieldOf = (t: RecordTypeDef, key: string): string => {
  const field = t.fields.find((f) => f.key === key);
  if (!field) throw new Error(`no field ${key}`);
  return field.id;
};
const byKey = (t: RecordTypeDef, values: Record<string, unknown>): Values =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [fieldOf(t, k), v])) as Values;

/** A schema over the two sample types: `change` maps a field, `added` are fields after them. */
function schemaOf(
  change: (f: FieldDef) => FieldDef,
  added: (storage: Storage, id: (n: number) => string) => FieldDef[],
): SchemaView {
  return {
    types: sampleSchema().types.map((t): RecordTypeDef => {
      const base = t.storage === 'json' ? 0x1000 : 0x2000;
      // `indexed` is set here and not by `SAMPLE_FORCE_INDEXED`: the recording never changes.
      const fields = t.fields.map(({ indexed: _indexed, ...f }) => change(f));
      return { ...t, fields: [...fields, ...added(t.storage, (n) => fixed(base + n))] };
    }),
  };
}

const JSON_TYPE = typeIn(sampleSchema(), 'json').id;

/**
 * The sample types with every field indexed, `email` unique and the link fields of the delete
 * rules: `many` (`multiReference`, `clear`) and `owner` (`reference`, `cascade`).
 */
const plain = schemaOf(
  (f) => ({ ...f, indexed: true, ...(f.key === 'email' ? { unique: true } : {}) }),
  (_storage, id) => [
    { id: id(1), key: 'many', type: 'multiReference', targetTypeId: JSON_TYPE, indexed: true },
    {
      id: id(2),
      key: 'owner',
      type: 'reference',
      targetTypeId: JSON_TYPE,
      onDelete: 'cascade',
    },
  ],
);

/** `serial` without and with an automatic number. */
const serialSchema = (numbered: boolean): SchemaView =>
  schemaOf(
    (f) => f,
    (_storage, id) => [
      {
        id: id(3),
        key: 'serial',
        type: 'text',
        ...(numbered ? { autoNumber: { prefix: 'S' } } : {}),
      },
    ],
  );

/**
 * A `save` formula of each result type, on the column-backed sample fields (columns of the table
 * type) and, for text and number, on fields in `data` or `extra`; with `formulas` false the same
 * fields are plain.
 */
function computedSchema(formulas: boolean): SchemaView {
  const c = (formula: string) => (formulas ? { computed: { formula } } : {});
  const byField: Record<string, string> = {
    text: 'IF(ISBLANK(in_number), "none", "N" & in_number)',
    number: 'in_number * 2',
    money: 'in_price + in_fee',
    date: 'in_date',
    date_time: 'in_time',
    boolean: 'in_number > 1',
  };
  return schemaOf(
    (f) => ({ ...f, ...(byField[f.key] ? c(byField[f.key] as string) : {}) }),
    (_storage, id) => [
      { id: id(0x10), key: 'in_number', type: 'number' },
      { id: id(0x11), key: 'in_price', type: 'money' },
      { id: id(0x12), key: 'in_fee', type: 'money' },
      { id: id(0x13), key: 'in_date', type: 'date' },
      { id: id(0x14), key: 'in_time', type: 'dateTime' },
      { id: id(0x15), key: 'extra_text', type: 'text', ...c('"E" & in_number') },
      { id: id(0x16), key: 'extra_number', type: 'number', ...c('in_number + 1') },
    ],
  );
}

/**
 * What the system writes set in typed columns of the table type: `text` as a numbered field (with
 * `numbered`), `reference`, and `multi_choice` as a `multiReference`; and beside them the `save`
 * formulas that read those, in a column (`number`, `boolean`) and in `data` or `extra`.
 */
const typedSchema = (numbered: boolean): SchemaView =>
  schemaOf(
    (f): FieldDef => {
      if (f.key === 'text') return { ...f, ...(numbered ? { autoNumber: { prefix: 'T' } } : {}) };
      if (f.key === 'multi_choice') {
        const { options: _options, ...rest } = f;
        return { ...rest, type: 'multiReference', targetTypeId: JSON_TYPE };
      }
      if (f.key === 'number') return { ...f, computed: { formula: 'IF(ISBLANK(text), 0, 1)' } };
      if (f.key === 'boolean') return { ...f, computed: { formula: 'ISBLANK(reference)' } };
      return f;
    },
    (_storage, id) => [
      {
        id: id(0x20),
        key: 'extra_text',
        type: 'text',
        computed: { formula: 'IF(ISBLANK(reference), "free", "linked") & text' },
      },
    ],
  );

/**
 * `save` formulas that read who owns the record: a text and a money in typed columns of the table
 * type, and a text in `data` or `extra`.
 */
function ownerSchema(): SchemaView {
  const mine = 'owner = created_by';
  return schemaOf(
    (f): FieldDef => {
      if (f.key === 'text') return { ...f, computed: { formula: `IF(${mine}, "mine", "given")` } };
      if (f.key === 'money')
        return { ...f, computed: { formula: `IF(${mine}, in_price, in_fee)` } };
      return f;
    },
    (_storage, id) => [
      { id: id(0x30), key: 'in_price', type: 'money' },
      { id: id(0x31), key: 'in_fee', type: 'money' },
      {
        id: id(0x32),
        key: 'extra_text',
        type: 'text',
        computed: { formula: `IF(${mine}, "kept", "handed over")` },
      },
    ],
  );
}

const eur = (amount: number) => ({ amount, currency: 'EUR' });

/** A value of every sample field; `n` picks one of two different sets. */
const everyValue = (n: 0 | 1, reference: string): Record<string, unknown> => ({
  text: ['Alpha', 'Beta'][n],
  long_text: ['A long text', 'Another long text'][n],
  number: [12.5, -3][n],
  money: [eur(1234), { amount: 99, currency: 'USD' }][n],
  date: ['2026-01-02', '2026-05-06'][n],
  date_time: DATE_TIMES[n],
  boolean: n === 0,
  choice: ['todo', 'done'][n],
  multi_choice: [['red', 'blue'], ['green']][n],
  reference,
  user: n === 0 ? USER : fixed(0xbbbb),
  email: ['alpha@example.com', 'beta@example.com'][n],
  phone: ['+4930123456', '+4930654321'][n],
  url: ['https://example.com/a', 'https://example.com/b'][n],
});

const computedInputs = (n: number): Record<string, unknown> => ({
  in_number: n,
  in_price: eur(100 * n),
  in_fee: eur(n),
  in_date: '2026-03-04',
  in_time: DATE_TIMES[0],
});

// ---------- One case ----------

const tenants: string[] = [];
afterAll(async () => {
  for (const id of tenants) await purgeTenant(id);
}, 300_000);

interface World {
  tenant: TestTenant;
  db: TenantDb;
  storage: Storage;
}

const depsOf = (db: TenantDb, schema: SchemaView) => ({
  db,
  schema,
  policy: systemPolicy(),
  actor: { userId: USER, staffId: null, requestId: 'test.write-statements' },
});
const storeOf = (db: TenantDb, schema: SchemaView) => createRecordStore(depsOf(db, schema));

/** Records the statements of the write transactions of `fn`. */
async function record<T>(fn: () => Promise<T>): Promise<T> {
  rec.on = true;
  try {
    return await fn();
  } finally {
    rec.on = false;
  }
}

/** A record of the `json` sample type to point at. */
const target = async (w: World) =>
  (await storeOf(w.db, plain).create(JSON_TYPE, { values: {} })).id;

/** A record with a value in every field, not recorded. */
async function full(w: World): Promise<{ type: RecordTypeDef; id: string }> {
  const type = typeIn(plain, w.storage);
  const values = byKey(type, everyValue(0, await target(w)));
  const row = await storeOf(w.db, plain).create(type.id, { values });
  return { type, id: row.id };
}

/** An update of a full record with the values `patch` (by field key), recorded. */
async function updateFull(w: World, patch: Record<string, unknown>): Promise<void> {
  const { type, id } = await full(w);
  await record(() =>
    storeOf(w.db, plain).update(type.id, id, { expectedVersion: 1, values: byKey(type, patch) }),
  );
}

/** A pointing record of the values `point` gives, then the delete rules after its target's end. */
async function deleteRule(
  w: World,
  point: (target: string, other: string) => Record<string, unknown>,
  schema: SchemaView = plain,
): Promise<void> {
  const type = typeIn(schema, w.storage);
  const store = storeOf(w.db, schema);
  const gone = await target(w);
  const other = await target(w);
  await store.create(type.id, { values: byKey(type, point(gone, other)) });
  await store.remove(JSON_TYPE, gone, { expectedVersion: 1 });
  const done = await record(() =>
    applyDeleteRules({ db: w.db, schema }, { typeId: JSON_TYPE, recordId: gone, limit: 10 }),
  );
  expect(done).toMatchObject({ handled: 1 });
}

async function markFilling(w: World, schema: SchemaView, type: RecordTypeDef): Promise<void> {
  const plans = plansOf(schema);
  await withConn('admin', w.tenant.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [w.tenant.tenantId]);
    for (const fieldId of plans.types.get(type.id)?.order ?? []) {
      await c.query(
        `insert into tenant.computed_fields (tenant_id, field_id, type_id, formula_hash, state)
         values ($1::uuid, $2::uuid, $3::uuid, $4, 'filling')`,
        [w.tenant.tenantId, fieldId, type.id, formulaHash(plans, fieldId)],
      );
    }
    await c.query('commit');
  });
}

const CASES: Record<string, (w: World) => Promise<unknown>> = {
  'create with a value in every field': async (w) => {
    const type = typeIn(plain, w.storage);
    const values = byKey(type, everyValue(0, await target(w)));
    await record(() => storeOf(w.db, plain).create(type.id, { values }));
  },
  'create with no value': async (w) => {
    const type = typeIn(plain, w.storage);
    await record(() => storeOf(w.db, plain).create(type.id, { values: {} }));
  },
  'update that sets every field': async (w) => {
    await updateFull(w, everyValue(1, await target(w)));
  },
  'update that clears every field': async (w) => {
    const keys = Object.keys(everyValue(0, ''));
    await updateFull(w, Object.fromEntries(keys.map((k) => [k, null])));
  },
  'update that clears only the long text': (w) => updateFull(w, { long_text: null }),
  'update that sets only the long text': (w) => updateFull(w, { long_text: 'A new long text' }),
  'update of money alone': (w) => updateFull(w, { money: eur(4321) }),
  'merged update': async (w) => {
    const { type, id } = await full(w);
    const store = storeOf(w.db, plain);
    await store.update(type.id, id, {
      expectedVersion: 1,
      values: byKey(type, { text: 'Changed first' }),
    });
    const row = await record(() =>
      store.update(type.id, id, { expectedVersion: 1, values: byKey(type, { number: 7 }) }),
    );
    expect(row.version).toBe(3);
  },
  remove: async (w) => {
    const { type, id } = await full(w);
    await record(() => storeOf(w.db, plain).remove(type.id, id, { expectedVersion: 1 }));
  },
  'delete rule that empties a reference and a multiReference': (w) =>
    deleteRule(w, (gone, other) => ({ reference: gone, many: [gone, other] })),
  'delete rule that deletes the pointing record': (w) => deleteRule(w, (gone) => ({ owner: gone })),
  'number fill of a record without a number': async (w) => {
    const before = serialSchema(false);
    const type = typeIn(before, w.storage);
    await storeOf(w.db, before).create(type.id, { values: {} });
    const done = await record(() =>
      fillNumbers(
        { db: w.db, schema: serialSchema(true) },
        { fieldId: fieldOf(type, 'serial'), limit: 10 },
      ),
    );
    expect(done).toEqual({ handled: 1, more: false });
  },
  'save with a save formula of each result type': async (w) => {
    const schema = computedSchema(true);
    const type = typeIn(schema, w.storage);
    const store = storeOf(w.db, schema);
    const row = await record(async () => {
      const made = await store.create(type.id, { values: byKey(type, computedInputs(2)) });
      return store.update(type.id, made.id, {
        expectedVersion: 1,
        values: byKey(type, { ...computedInputs(3), in_date: '2026-07-08' }),
      });
    });
    expect(row.values).toMatchObject(
      byKey(type, {
        text: 'N3',
        number: 6,
        money: eur(303),
        date: '2026-07-08',
        date_time: DATE_TIMES[0],
        boolean: true,
        extra_text: 'E3',
        extra_number: 4,
      }),
    );
  },
  'writeComputed for three records at once': async (w) => {
    const schema = computedSchema(true);
    const type = typeIn(schema, w.storage);
    const store = storeOf(w.db, schema);
    const ids: string[] = [];
    for (const n of [1, 2, 3]) {
      ids.push((await store.create(type.id, { values: byKey(type, computedInputs(n)) })).id);
    }
    const [a, b, c] = ids as [string, string, string];
    const changed = await record(() =>
      commitChange(w.db, {
        actor: { userId: null, staffId: null, requestId: 'test.write-statements' },
        action: 'formula.recomputed',
        object: { kind: 'type', id: type.id },
        authorize: async () => {},
        validate: async () => {},
        apply: (tx) =>
          writeComputed(tx, type, [
            { id: a, values: byKey(type, { number: 100, extra_number: 5 }) },
            { id: b, values: byKey(type, { money: eur(7), text: 'Written' }) },
            { id: c, values: byKey(type, { text: null }) },
          ] as never),
        audit: () => ({ typeId: type.id }),
        events: () => [{ topic: 'formula.values.changed', payload: { typeId: type.id } }],
      }),
    );
    expect(changed).toEqual(ids);
  },
  'recalcComputed for one page': async (w) => {
    const before = computedSchema(false);
    const schema = computedSchema(true);
    const type = typeIn(schema, w.storage);
    for (const n of [1, 2]) {
      await storeOf(w.db, before).create(type.id, { values: byKey(type, computedInputs(n)) });
    }
    await markFilling(w, schema, type);
    const done = await record(() =>
      recalcComputed({ db: w.db, schema }, { typeId: type.id, limit: 10 }),
    );
    expect(done).toEqual({ more: false });
  },
  // The system writes with every value in a typed column, and computed values after them.
  'delete rule on typed columns with save formulas': (w) =>
    deleteRule(
      w,
      (gone, other) => ({ reference: gone, multi_choice: [gone, other] }),
      typedSchema(false),
    ),
  'number fill of a typed column with save formulas': async (w) => {
    const before = typedSchema(false);
    const type = typeIn(before, w.storage);
    await storeOf(w.db, before).create(type.id, { values: {} });
    const done = await record(() =>
      fillNumbers(
        { db: w.db, schema: typedSchema(true) },
        { fieldId: fieldOf(type, 'text'), limit: 10 },
      ),
    );
    expect(done).toEqual({ handled: 1, more: false });
  },
  // `setRecordOwner` (TIMPCO, `owner.ts`): no method of the store, a write of its own.
  'new owner, with save formulas that read the owner': async (w) => {
    const schema = ownerSchema();
    const type = typeIn(schema, w.storage);
    const values = byKey(type, { in_price: eur(500), in_fee: eur(30) });
    const { id } = await storeOf(w.db, schema).create(type.id, { values });
    const row = await record(() =>
      setRecordOwner(depsOf(w.db, schema), type.id, id, {
        expectedVersion: 1,
        ownerId: fixed(0xbbbb),
      }),
    );
    expect(row.values).toMatchObject(
      byKey(type, { text: 'given', money: eur(30), extra_text: 'handed over' }),
    );
  },
};

// ---------- The recording ----------

const FILE = new URL('./write-statements.json', import.meta.url);
const WRITE = process.env.RECORD_STATEMENTS === 'write';
/** Variant, then case, then the statements in order. */
type Recording = Record<string, Record<string, Statement[]>>;
const load = (): Recording => JSON.parse(readFileSync(FILE, 'utf8')) as Recording;
const written: Recording = {};

const UUIDS = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
const TIMES = /\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d(?::?\d\d)?)?/g;

/** The statements as they are kept: ids numbered in order of appearance, times replaced. */
function normalize(statements: readonly { text: string; params: unknown[] }[]): Statement[] {
  const ids = new Map<string, string>();
  const plainText = (s: string): string =>
    s
      .replace(UUIDS, (id) => {
        const name = ids.get(id) ?? `<id ${ids.size + 1}>`;
        ids.set(id, name);
        return name;
      })
      .replace(TIMES, (t) => ((DATE_TIMES as readonly string[]).includes(t) ? t : '<time>'));
  const value = (v: unknown): unknown => {
    if (v === undefined) return '<undefined>';
    if (typeof v === 'bigint') return `${v}n`;
    if (typeof v === 'string') return plainText(v);
    if (v instanceof Date) return '<time>';
    if (Array.isArray(v)) return v.map(value);
    if (v !== null && typeof v === 'object') {
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [plainText(k), value(x)]));
    }
    return v;
  };
  return statements.map((s) => ({
    text: plainText(s.text.replace(/\s+/g, ' ').trim()),
    params: value(s.params),
  }));
}

describe('write statements', () => {
  it.each(VARIANTS)(
    'the statements of every write path are the same as recorded ($name)',
    async (variant) => {
      const actual: Record<string, Statement[]> = {};
      for (const [name, run] of Object.entries(CASES)) {
        // The statements were recorded on the shared record table.
        const tenant = await createTestTenant({ placement: 'shared' });
        tenants.push(tenant.tenantId);
        await setRecordStorage(tenant.tenantId, variant.layout);
        rec.statements = [];
        await run({ tenant, db: getTenantDb(tenant.tenantId), storage: variant.storage });
        actual[name] = normalize(rec.statements);
        expect(actual[name].length, name).toBeGreaterThan(0);
      }
      if (WRITE) {
        written[variant.name] = actual;
        writeFileSync(FILE, `${JSON.stringify(written, null, 2)}\n`);
        return;
      }
      const recorded = load()[variant.name] ?? {};
      for (const [name, statements] of Object.entries(actual)) {
        expect(recorded[name], `no recording of "${variant.name}: ${name}"`).toBeDefined();
        expect(statements, `${variant.name}: ${name}`).toEqual(recorded[name]);
      }
    },
    600_000,
  );

  it('the recording holds every write path', () => {
    const recording = load();
    expect(Object.keys(recording)).toEqual(VARIANTS.map((v) => v.name));
    for (const variant of VARIANTS) {
      const cases = recording[variant.name] as Record<string, Statement[]>;
      expect(Object.keys(cases), variant.name).toEqual(Object.keys(CASES));
      const table =
        variant.storage === 'table'
          ? 'tenant."rt_sample"'
          : variant.layout === 'split'
            ? 'tenant.records_v2'
            : 'tenant.records';
      const texts = Object.values(cases).flatMap((s) => s.map((x) => x.text));
      for (const verb of ['insert into', 'update']) {
        expect(
          texts.some((t) => t.startsWith(`${verb} ${table} as r `)),
          `${variant.name}: ${verb} ${table}`,
        ).toBe(true);
      }
    }
  });
});
