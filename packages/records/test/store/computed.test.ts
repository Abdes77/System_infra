// Stored at save (step T07DS05; docs/design/part-07.md 2.21, 2.23, 2.26, 4.7; records.md §6.8,
// §6.9; permissions.md §4.1, §4.2). Every create and update stores the values of the type's
// `save` fields, computed on the row being written; a sent value of a computed field is dropped;
// `currency_mix` refuses (for a field hidden from the saver it stores no value, T07D review
// repair); any other evaluation error stores no value. The store's system writes
// (`applyDeleteRules` with `clear`, `fillNumbers`) recompute too. On both storage settings, with
// column-backed computed fields (`text` and `money` of the table type) and computed fields in
// `extra` or `data`; `pnpm test:legacy` runs the legacy layout. Each case has a tenant of its own.
import {
  ForbiddenError,
  getTenantDb,
  type TenantDb,
  type TestTenant,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { formulaParses } from '../../src/formula/plans.ts';
import { formulaHash, plansOf } from '../../src/formula/server.ts';
import {
  type AccessPolicy,
  applyDeleteRules,
  createRecordStore,
  type Expr,
  type FieldDef,
  fillNumbers,
  type RecordTypeDef,
  type SchemaView,
  type TypePolicy,
  type Values,
} from '../../src/index.ts';
import { computeStored, dropComputed } from '../../src/store/computed.ts';
import { placedType } from '../../src/store/placement.ts';
import { systemPolicy } from '../../src/system.ts';
import { recordTablesOf, sampleSchema } from '../../src/testing.ts';

const STORAGES = ['json', 'table'] as const;
type Storage = (typeof STORAGES)[number];
const KEYS = [
  'qty',
  'price',
  'fee',
  'serial',
  'c',
  'b',
  'a',
  'sum',
  'ratio',
  'tag',
  'linked',
] as const;
type Key = (typeof KEYS)[number];
type Ids = Record<Storage, Record<Key, string>>;

/** Fresh field ids for each added field of each sample type (a schema of its own per case). */
const freshIds = (): Ids =>
  Object.fromEntries(
    STORAGES.map((s) => [s, Object.fromEntries(KEYS.map((k) => [k, newId()]))]),
  ) as Ids;

/**
 * The sample schema where `text` (column `c_text` on the table type) is `"N" & number` and
 * `money` (column `c_money`) is `price + fee`, with the inputs `qty`, `price`, `fee`, `serial`
 * and the `save` fields `c` (`b * 10`), `b` (`a + 1`), `a` (`number * 2`) listed in that order,
 * `sum`, `ratio`, `tag` (reads `serial`) and `linked` (reads `reference`). `numbered` gives
 * `serial` an automatic number.
 */
function schemaWith(ids: Ids, opts: { numbered?: boolean } = {}): SchemaView {
  return {
    types: sampleSchema().types.map((t): RecordTypeDef => {
      const id = ids[t.storage];
      const c = (formula: string) => ({ computed: { formula } });
      const fields = t.fields.map((f): FieldDef => {
        if (f.key === 'text') return { ...f, ...c('IF(ISBLANK(number), "none", "N" & number)') };
        if (f.key === 'money') return { ...f, ...c('price + fee') };
        return f;
      });
      const added: FieldDef[] = [
        { id: id.qty, key: 'qty', type: 'number' },
        { id: id.price, key: 'price', type: 'money' },
        { id: id.fee, key: 'fee', type: 'money' },
        {
          id: id.serial,
          key: 'serial',
          type: 'text',
          ...(opts.numbered ? { autoNumber: { prefix: 'S' } } : {}),
        },
        { id: id.c, key: 'c', type: 'number', ...c('b * 10') },
        { id: id.b, key: 'b', type: 'number', ...c('a + 1') },
        { id: id.a, key: 'a', type: 'number', ...c('number * 2') },
        { id: id.sum, key: 'sum', type: 'number', ...c('number + qty') },
        { id: id.ratio, key: 'ratio', type: 'number', ...c('10 / qty') },
        {
          id: id.tag,
          key: 'tag',
          type: 'text',
          ...c('IF(ISBLANK(serial), "none", "S-" & serial)'),
        },
        {
          id: id.linked,
          key: 'linked',
          type: 'text',
          ...c('IF(ISBLANK(reference), "free", "linked")'),
        },
      ];
      return { ...t, fields: [...fields, ...added] };
    }),
  };
}

const typeIn = (schema: SchemaView, storage: Storage): RecordTypeDef =>
  schema.types.find((t) => t.storage === storage) as RecordTypeDef;
const fieldOf = (t: RecordTypeDef, key: string): string =>
  (t.fields.find((f) => f.key === key) as FieldDef).id;
/** `values` keyed by field key, as field ids of `t`. */
const byKey = (t: RecordTypeDef, values: Record<string, unknown>): Values =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [fieldOf(t, k), v])) as Values;
/** The values of `row` of `t` keyed by field key, for the keys given. */
const pick = (t: RecordTypeDef, values: Values, keys: string[]): Record<string, unknown> =>
  Object.fromEntries(keys.map((k) => [k, values[fieldOf(t, k)] ?? null]));

const eur = (amount: number) => ({ amount, currency: 'EUR' });
const actor = { userId: newId(), staffId: null, requestId: 'test.computed' };
const storeOf = (db: TenantDb, schema: SchemaView, policy: AccessPolicy = systemPolicy()) =>
  createRecordStore({ db, schema, policy, actor });

/** A role policy that may do everything on every type, with `over` on `typeId`. */
function rolePolicy(schema: SchemaView, typeId: string, over: Partial<TypePolicy> = {}) {
  const all: TypePolicy = {
    read: { allow: true },
    create: { allow: true },
    update: { allow: true },
    delete: { allow: true },
    hidden: [],
    readonly: [],
  };
  const types: Record<string, TypePolicy> = {};
  for (const t of schema.types) types[t.id] = t.id === typeId ? { ...all, ...over } : all;
  return { types } satisfies AccessPolicy;
}

const asOwner = <T>(tenant: TestTenant, sql: string, params: unknown[] = []): Promise<T[]> =>
  withConn('admin', tenant.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
    const rows = await c.query<T & Record<string, unknown>>(sql, params);
    await c.query('commit');
    return rows as T[];
  });

/** Writes `ready` rows of `tenant.computed_fields` for every stored computed field of `schema`. */
async function markReady(tenant: TestTenant, schema: SchemaView): Promise<void> {
  const plans = plansOf(schema);
  for (const [typeId, p] of plans.types) {
    for (const fieldId of p.order) {
      await asOwner(
        tenant,
        `insert into tenant.computed_fields (tenant_id, field_id, type_id, formula_hash, state)
         values ($1::uuid, $2::uuid, $3::uuid, $4, 'ready')`,
        [tenant.tenantId, fieldId, typeId, formulaHash(plans, fieldId)],
      );
    }
  }
}

/** The error a promise rejects with. */
async function errorOf(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error('expected a refusal');
}
const issuesOf = (e: unknown) =>
  e instanceof ValidationError ? e.issues.map(({ path, code }) => ({ path, code })) : e;

describe('dropComputed', () => {
  it('removes the sent values of every computed field, of any mode, and keeps the others', () => {
    const ids = freshIds();
    const type = typeIn(schemaWith(ids), 'json');
    const withRead: RecordTypeDef = {
      ...type,
      fields: [
        ...type.fields,
        { id: newId(), key: 'stamp', type: 'dateTime', computed: { formula: 'NOW()' } },
      ],
    };
    const stamp = fieldOf(withRead, 'stamp');
    const sent = { ...byKey(type, { a: 1, money: eur(5), qty: 3, number: 2 }), [stamp]: 'x' };
    expect(dropComputed(withRead, sent)).toEqual(byKey(type, { qty: 3, number: 2 }));
    const plain = { ...type, fields: type.fields.filter((f) => f.computed === undefined) };
    const kept = byKey(type, { qty: 3 });
    expect(dropComputed(plain, kept)).toBe(kept);
  });
});

describe.each(STORAGES)('values stored at save on %s storage', (storage) => {
  const tenants: TestTenant[] = [];
  afterEach(async () => {
    for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
  });
  const world = async (opts: { numbered?: boolean } = {}) => {
    const tenant = await createTestTenant();
    tenants.push(tenant);
    const ids = freshIds();
    const schema = schemaWith(ids, opts);
    const type = typeIn(schema, storage);
    return { tenant, db: getTenantDb(tenant.tenantId), ids, schema, type };
  };
  /** The stored values of record `id` as the store's own read sees them under the system. */
  const storedOf = async (db: TenantDb, schema: SchemaView, type: RecordTypeDef, id: string) =>
    ((await storeOf(db, schema).getMany(type.id, [id]))[0]?.values ?? {}) as Values;
  const countOf = async (tenant: TestTenant, db: TenantDb, type: RecordTypeDef) => {
    const table =
      type.storage === 'table' ? 'tenant.rt_sample' : (await recordTablesOf(db)).records;
    const [row] = await asOwner<{ n: number }>(
      tenant,
      `select count(*)::int as n from ${table} where type_id = $1::uuid`,
      [type.id],
    );
    return row?.n;
  };

  it('computes a chain of three dependent save fields in their order', async () => {
    const { db, schema, type } = await world();
    // `c` reads `b`, which reads `a`: listed c, b, a, computed a, b, c.
    expect(plansOf(schema).types.get(type.id)?.order.slice(0, 3)).toEqual([
      fieldOf(type, 'text'),
      fieldOf(type, 'money'),
      fieldOf(type, 'a'),
    ]);
    const created = await storeOf(db, schema).create(type.id, {
      values: byKey(type, { number: 3 }),
    });
    expect(pick(type, created.values, ['a', 'b', 'c', 'text'])).toEqual({
      a: 6,
      b: 7,
      c: 70,
      text: 'N3',
    });
    const updated = await storeOf(db, schema).update(type.id, created.id, {
      expectedVersion: 1,
      values: byKey(type, { number: 5 }),
    });
    expect(pick(type, updated.values, ['a', 'b', 'c', 'text'])).toEqual({
      a: 10,
      b: 11,
      c: 110,
      text: 'N5',
    });
  });

  it('stores the values like any value: in the column of a column-backed field, else in extra or data', async () => {
    const { tenant, db, schema, type } = await world();
    const created = await storeOf(db, schema).create(type.id, {
      values: byKey(type, { number: 4, price: eur(1000), fee: eur(50) }),
    });
    if (storage === 'table') {
      const [raw] = await asOwner<{
        c_text: string;
        c_money: string;
        c_money_currency: string;
        extra: Record<string, unknown>;
      }>(
        tenant,
        'select c_text, c_money::text, c_money_currency, extra from tenant.rt_sample where id = $1::uuid',
        [created.id],
      );
      expect(raw).toMatchObject({ c_text: 'N4', c_money: '1050', c_money_currency: 'EUR' });
      expect(raw?.extra).toMatchObject(byKey(type, { a: 8, b: 9, c: 90 }));
      expect(Object.keys(raw?.extra ?? {})).not.toContain(fieldOf(type, 'text'));
    } else {
      // A type that moved has its own typed table: `text` and `money` stand in columns there too.
      const placed = await db.read(async () => placedType(type));
      const { records } = await recordTablesOf(db, type.id);
      const [found] = await asOwner<{ raw: Record<string, unknown> }>(
        tenant,
        `select to_jsonb(r) as raw from ${records} r where id = $1::uuid`,
        [created.id],
      );
      const raw = found?.raw ?? {};
      const json = byKey(type, { a: 8, b: 9, c: 90 });
      if (placed.storage === 'json') {
        const columned = byKey(type, { text: 'N4', money: eur(1050) });
        expect(raw.data).toMatchObject({ ...columned, ...json });
      } else {
        const column = (key: string) => placed.fields.find((x) => x.key === key)?.column ?? key;
        expect(raw).toMatchObject({
          [column('text')]: 'N4',
          [column('money')]: 1050,
          [`${column('money')}_currency`]: 'EUR',
        });
        expect(raw.extra).toMatchObject(json);
        expect(Object.keys(raw.extra as object)).not.toContain(fieldOf(type, 'text'));
      }
    }
    expect(await storedOf(db, schema, type, created.id)).toEqual(created.values);
  });

  it('drops a sent computed value on create and update, for a role and under systemPolicy()', async () => {
    const { db, schema, type } = await world();
    for (const policy of [rolePolicy(schema, type.id), systemPolicy()]) {
      const store = storeOf(db, schema, policy);
      const created = await store.create(type.id, {
        values: byKey(type, { number: 3, a: 999, text: 'sent', money: eur(1), sum: 0 }),
      });
      expect(pick(type, created.values, ['a', 'text', 'money', 'sum'])).toEqual({
        a: 6,
        text: 'N3',
        money: null,
        sum: null,
      });
      const updated = await store.update(type.id, created.id, {
        expectedVersion: 1,
        values: byKey(type, { number: 4, a: 1, b: 2, c: 3, text: 'again' }),
      });
      expect(pick(type, updated.values, ['a', 'b', 'c', 'text'])).toEqual({
        a: 8,
        b: 9,
        c: 90,
        text: 'N4',
      });
      // An update whose every key was a computed one only raises the version.
      const only = await store.update(type.id, created.id, {
        expectedVersion: 2,
        values: byKey(type, { a: 5 }),
      });
      expect(only.version).toBe(3);
      expect(pick(type, only.values, ['a'])).toEqual({ a: 8 });
    }
  });

  it('an update of an input recomputes; the audit changes and the history row hold the computed change', async () => {
    const { tenant, db, schema, type } = await world();
    const store = storeOf(db, schema);
    const created = await store.create(type.id, { values: byKey(type, { number: 1, qty: 2 }) });
    expect(pick(type, created.values, ['sum'])).toEqual({ sum: 3 });
    const updated = await store.update(type.id, created.id, {
      expectedVersion: 1,
      values: byKey(type, { qty: 5 }),
    });
    expect(pick(type, updated.values, ['sum', 'ratio'])).toEqual({ sum: 6, ratio: 2 });
    const expected = byKey(type, { qty: [2, 5], sum: [3, 6], ratio: [5, 2] });
    const audits = await asOwner<{ detail: { version: number; changes: Record<string, unknown> } }>(
      tenant,
      `select detail from tenant.audit_log where object_id = $1 order by (detail->>'version')::int`,
      [created.id],
    );
    expect(audits.map((a) => a.detail.version)).toEqual([1, 2]);
    expect(audits[1]?.detail.changes).toEqual(expected);
    // The create's changes hold the computed values too.
    expect(audits[0]?.detail.changes).toMatchObject(byKey(type, { sum: [null, 3], a: [null, 2] }));
    const history = await store.history(type.id, created.id);
    expect(history.entries[0]?.version).toBe(2);
    expect(history.entries[0]?.changes).toEqual(expected);
  });

  it('a merged stale save recomputes on the merged row', async () => {
    const { db, schema, type } = await world();
    const store = storeOf(db, schema);
    const created = await store.create(type.id, { values: byKey(type, { number: 1, qty: 1 }) });
    expect(pick(type, created.values, ['sum'])).toEqual({ sum: 2 });
    await store.update(type.id, created.id, {
      expectedVersion: 1,
      values: byKey(type, { qty: 5 }),
    });
    // Based on version 1, which knew neither qty 5 nor sum 6: no clash on `sum`, merged.
    const merged = await store.update(type.id, created.id, {
      expectedVersion: 1,
      values: byKey(type, { number: 10 }),
    });
    expect(merged.version).toBe(3);
    expect(pick(type, merged.values, ['number', 'qty', 'sum', 'a', 'text'])).toEqual({
      number: 10,
      qty: 5,
      sum: 15,
      a: 20,
      text: 'N10',
    });
    expect(await storedOf(db, schema, type, created.id)).toEqual(merged.values);
  });

  it('currency_mix refuses the save with nothing written', async () => {
    const { tenant, db, schema, type } = await world();
    const store = storeOf(db, schema);
    const money = fieldOf(type, 'money');
    const mixed = await errorOf(
      store.create(type.id, {
        values: byKey(type, { price: eur(100), fee: { amount: 100, currency: 'USD' } }),
      }),
    );
    expect(issuesOf(mixed)).toEqual([{ path: money, code: 'currency_mix' }]);
    expect(await countOf(tenant, db, type)).toBe(0);
    const created = await store.create(type.id, {
      values: byKey(type, { price: eur(100), fee: eur(5) }),
    });
    expect(created.values[money]).toEqual(eur(105));
    const refused = await errorOf(
      store.update(type.id, created.id, {
        expectedVersion: 1,
        values: byKey(type, { fee: { amount: 5, currency: 'USD' } }),
      }),
    );
    expect(issuesOf(refused)).toEqual([{ path: money, code: 'currency_mix' }]);
    const after = await storedOf(db, schema, type, created.id);
    expect(pick(type, after, ['fee', 'money'])).toEqual({ fee: eur(5), money: eur(105) });
    const audits = await asOwner<{ n: number }>(
      tenant,
      `select count(*)::int as n from tenant.audit_log where action like 'record.%'`,
    );
    expect(audits[0]?.n).toBe(1);
  });

  it('currency_mix of a save field hidden from the saver gives no value, whatever the hidden input; a visible one still refuses', async () => {
    const { db, schema, type } = await world();
    const system = storeOf(db, schema);
    const money = fieldOf(type, 'money');
    const fee = fieldOf(type, 'fee');
    const usd = (amount: number) => ({ amount, currency: 'USD' });
    // `money` is `price + fee`: hidden from a saver who may not see `fee` (effectivePolicy).
    const saver = storeOf(db, schema, rolePolicy(schema, type.id, { hidden: [fee] }));
    const inEur = await system.create(type.id, {
      values: byKey(type, { price: eur(1), fee: eur(5) }),
    });
    const inUsd = await system.create(type.id, {
      values: byKey(type, { price: usd(1), fee: usd(5) }),
    });
    // The same save on both: the answer is the same whether `fee` mixes with it or not.
    const answers = [];
    for (const row of [inEur, inUsd]) {
      const saved = await saver.update(type.id, row.id, {
        expectedVersion: 1,
        values: byKey(type, { price: usd(7) }),
      });
      expect(saved.version).toBe(2);
      expect(Object.keys(saved.values)).not.toContain(money);
      expect(Object.keys(saved.values)).not.toContain(fee);
      answers.push(pick(type, saved.values, ['price', 'money', 'fee']));
    }
    expect(answers[0]).toEqual(answers[1]);
    // Stored: no value where the currencies mix, the sum where they do not.
    expect(pick(type, await storedOf(db, schema, type, inEur.id), ['money'])).toEqual({
      money: null,
    });
    expect(pick(type, await storedOf(db, schema, type, inUsd.id), ['money'])).toEqual({
      money: usd(12),
    });
    // Control: a saver who sees `fee` (another field hidden) is refused, naming `money`.
    const seeing = storeOf(
      db,
      schema,
      rolePolicy(schema, type.id, { hidden: [fieldOf(type, 'qty')] }),
    );
    const refused = await errorOf(
      seeing.update(type.id, inUsd.id, {
        expectedVersion: 2,
        values: byKey(type, { price: eur(7) }),
      }),
    );
    expect(issuesOf(refused)).toEqual([{ path: money, code: 'currency_mix' }]);
  });

  it('on create too: currency_mix of a hidden save field over a hidden default gives no value, whatever the default; a saver who sees it is refused', async () => {
    const { tenant, db, schema, type } = await world();
    const money = fieldOf(type, 'money');
    const fee = fieldOf(type, 'fee');
    const usd = (amount: number) => ({ amount, currency: 'USD' });
    // The hidden `fee` gets its value from a default the saver cannot see (EUR or USD).
    const withFee = (currency: string): SchemaView => ({
      types: schema.types.map((t) =>
        t.id !== type.id
          ? t
          : {
              ...t,
              fields: t.fields.map((f) =>
                f.id === fee
                  ? { ...f, defaultValue: { formula: `ROUND(MONEY(5, "${currency}"), 2)` } }
                  : f,
              ),
            },
      ),
    });
    const answers = [];
    const ids: string[] = [];
    for (const currency of ['EUR', 'USD']) {
      const s = withFee(currency);
      const saver = storeOf(db, s, rolePolicy(s, type.id, { hidden: [fee] }));
      const created = await saver.create(type.id, { values: byKey(type, { price: usd(7) }) });
      expect(Object.keys(created.values)).not.toContain(money);
      expect(Object.keys(created.values)).not.toContain(fee);
      answers.push(pick(type, created.values, ['price', 'money', 'fee']));
      ids.push(created.id);
    }
    expect(answers[0]).toEqual(answers[1]);
    expect(
      pick(type, await storedOf(db, schema, type, ids[0] as string), ['money', 'fee']),
    ).toEqual({ money: null, fee: eur(500) });
    // 5.00 USD is 500 minor units: 7 + 500.
    expect(pick(type, await storedOf(db, schema, type, ids[1] as string), ['money'])).toEqual({
      money: usd(507),
    });
    // Control: a saver who sees `fee` is refused on create, naming `money`, nothing written.
    const s = withFee('EUR');
    const seeing = storeOf(db, s, rolePolicy(s, type.id, { hidden: [fieldOf(type, 'qty')] }));
    const refused = await errorOf(
      seeing.create(type.id, { values: byKey(type, { price: usd(7) }) }),
    );
    expect(issuesOf(refused)).toEqual([{ path: money, code: 'currency_mix' }]);
    expect(await countOf(tenant, db, type)).toBe(2);
  });

  it('div_zero stores no value and removes an old one', async () => {
    const { tenant, db, schema, type } = await world();
    const store = storeOf(db, schema);
    const created = await store.create(type.id, { values: byKey(type, { qty: 4 }) });
    expect(pick(type, created.values, ['ratio'])).toEqual({ ratio: 2.5 });
    const updated = await store.update(type.id, created.id, {
      expectedVersion: 1,
      values: byKey(type, { qty: 0 }),
    });
    expect(Object.keys(updated.values)).not.toContain(fieldOf(type, 'ratio'));
    const zero = await store.create(type.id, { values: byKey(type, { qty: 0 }) });
    expect(Object.keys(zero.values)).not.toContain(fieldOf(type, 'ratio'));
    // Gone from the stored row itself, not only from what a read computes.
    const { storage: placed } = await db.read(async () => placedType(type));
    const column = placed === 'table' ? 'extra' : 'data';
    const table =
      type.storage === 'table' ? 'tenant.rt_sample' : (await recordTablesOf(db)).records;
    const raw = await asOwner<{ vals: Record<string, unknown> }>(
      tenant,
      `select ${column} as vals from ${table} where id = any($1::uuid[])`,
      [[created.id, zero.id]],
    );
    for (const r of raw) expect(Object.keys(r.vals)).not.toContain(fieldOf(type, 'ratio'));
  });

  it('stores a money result in minor units', async () => {
    const { db, schema, type } = await world();
    const created = await storeOf(db, schema).create(type.id, {
      values: byKey(type, { price: eur(1050), fee: eur(225) }),
    });
    expect(pick(type, created.values, ['money'])).toEqual({
      money: { amount: 1275, currency: 'EUR' },
    });
    const yen = await storeOf(db, schema).create(type.id, {
      values: byKey(type, {
        price: { amount: 1000, currency: 'JPY' },
        fee: { amount: 5, currency: 'JPY' },
      }),
    });
    expect(pick(type, yen.values, ['money'])).toEqual({ money: { amount: 1005, currency: 'JPY' } });
  });

  it('list finds a computed text field by a filter once its row is ready', async () => {
    const { tenant, db, schema, type } = await world();
    const store = storeOf(db, schema);
    const three = await store.create(type.id, { values: byKey(type, { number: 3 }) });
    await store.create(type.id, { values: byKey(type, { number: 4 }) });
    await markReady(tenant, schema);
    const filter: Expr = {
      v: 1,
      root: { op: 'eq', left: { field: fieldOf(type, 'text') }, right: { value: 'N3' } },
    };
    const found = await storeOf(db, schema).list({ typeId: type.id, filter });
    expect(found.rows.map((r) => r.id)).toEqual([three.id]);
  });

  it('a create.when over a computed field decides on the computed value', async () => {
    const { tenant, db, schema, type } = await world();
    const when: Expr = {
      v: 1,
      root: { op: 'gt', left: { field: fieldOf(type, 'a') }, right: { value: 10 } },
    };
    const store = storeOf(
      db,
      schema,
      rolePolicy(schema, type.id, { create: { allow: true, when } }),
    );
    const ok = await store.create(type.id, { values: byKey(type, { number: 6 }) });
    expect(pick(type, ok.values, ['a'])).toEqual({ a: 12 });
    const refused = await errorOf(store.create(type.id, { values: byKey(type, { number: 2 }) }));
    expect(refused).toBeInstanceOf(ForbiddenError);
    expect(await countOf(tenant, db, type)).toBe(1);
  });

  it('a hidden computed field is stored but absent from the returned row', async () => {
    const { db, schema, type } = await world();
    const a = fieldOf(type, 'a');
    const store = storeOf(db, schema, rolePolicy(schema, type.id, { hidden: [a] }));
    const created = await store.create(type.id, { values: byKey(type, { number: 3 }) });
    // `b` and `c` read `a`, so they are hidden too (permissions.md §3.10).
    for (const key of ['a', 'b', 'c']) {
      expect(Object.keys(created.values)).not.toContain(fieldOf(type, key));
    }
    expect(pick(type, created.values, ['text'])).toEqual({ text: 'N3' });
    const stored = await storedOf(db, schema, type, created.id);
    expect(pick(type, stored, ['a', 'b', 'c'])).toEqual({ a: 6, b: 7, c: 70 });
  });

  it('a clear delete rule recomputes a save field that reads the cleared reference', async () => {
    const { db, schema, type } = await world();
    const target = typeIn(schema, 'json');
    const store = storeOf(db, schema);
    const t = await store.create(target.id, { values: {} });
    const pointer = await store.create(type.id, {
      values: byKey(type, { reference: t.id }),
    });
    expect(pick(type, pointer.values, ['linked'])).toEqual({ linked: 'linked' });
    await store.remove(target.id, t.id, { expectedVersion: 1 });
    let more = true;
    while (more) {
      ({ more } = await applyDeleteRules(
        { db, schema },
        { typeId: target.id, recordId: t.id, limit: 100 },
      ));
    }
    const after = await storedOf(db, schema, type, pointer.id);
    expect(pick(type, after, ['reference', 'linked'])).toEqual({ reference: null, linked: 'free' });
    const history = await store.history(type.id, pointer.id);
    expect(history.entries[0]?.changes).toEqual(
      byKey(type, { reference: [t.id, null], linked: ['linked', 'free'] }),
    );
  });

  it('a number fill recomputes a save field that reads the number', async () => {
    const { db, ids, schema, type } = await world();
    const created = await storeOf(db, schema).create(type.id, { values: {} });
    expect(pick(type, created.values, ['serial', 'tag'])).toEqual({ serial: null, tag: 'none' });
    const numbered = schemaWith(ids, { numbered: true });
    const serial = fieldOf(type, 'serial');
    const result = await fillNumbers({ db, schema: numbered }, { fieldId: serial, limit: 10 });
    expect(result.handled).toBeGreaterThanOrEqual(1);
    const after = await storedOf(db, numbered, type, created.id);
    expect(pick(type, after, ['serial', 'tag'])).toEqual({ serial: 'S00001', tag: 'S-S00001' });
    const history = await storeOf(db, numbered).history(type.id, created.id);
    expect(history.entries[0]?.changes).toEqual(
      byKey(type, { serial: [null, 'S00001'], tag: ['none', 'S-S00001'] }),
    );
  });

  it('a system write stores no value on currency_mix instead of failing its job', async () => {
    const { db, ids, schema, type } = await world();
    // A record saved before `money` became the formula `price + fee`, its inputs in two currencies.
    const plain: SchemaView = {
      types: schema.types.map((t) => ({
        ...t,
        fields: t.fields.map((f) =>
          f.key === 'money'
            ? (Object.fromEntries(Object.entries(f).filter(([k]) => k !== 'computed')) as FieldDef)
            : f,
        ),
      })),
    };
    const target = typeIn(schema, 'json');
    const t = await storeOf(db, plain).create(target.id, { values: {} });
    const pointer = await storeOf(db, plain).create(type.id, {
      values: byKey(type, {
        reference: t.id,
        price: eur(100),
        fee: { amount: 5, currency: 'USD' },
      }),
    });
    // A user's save of it is refused (§6.9) ...
    const refused = await errorOf(
      storeOf(db, schema).update(type.id, pointer.id, {
        expectedVersion: 1,
        values: byKey(type, { qty: 1 }),
      }),
    );
    expect(issuesOf(refused)).toEqual([{ path: fieldOf(type, 'money'), code: 'currency_mix' }]);
    // ... but the `clear` delete rule still clears the reference and recomputes the rest.
    await storeOf(db, schema).remove(target.id, t.id, { expectedVersion: 1 });
    let more = true;
    while (more) {
      ({ more } = await applyDeleteRules(
        { db, schema },
        { typeId: target.id, recordId: t.id, limit: 100 },
      ));
    }
    const cleared = await storedOf(db, schema, type, pointer.id);
    expect(pick(type, cleared, ['reference', 'linked', 'money'])).toEqual({
      reference: null,
      linked: 'free',
      money: null,
    });
    // So does the number fill.
    const numbered = schemaWith(ids, { numbered: true });
    const serial = fieldOf(type, 'serial');
    const result = await fillNumbers({ db, schema: numbered }, { fieldId: serial, limit: 10 });
    expect(result.handled).toBeGreaterThanOrEqual(1);
    const filled = await storedOf(db, numbered, type, pointer.id);
    expect(pick(type, filled, ['serial', 'tag', 'money'])).toEqual({
      serial: 'S00001',
      tag: 'S-S00001',
      money: null,
    });
  });

  it('Q7.55: 1,000 createRecordStore plus create on one schema parse each formula once', async () => {
    const { db, schema, type } = await world();
    const formulas = schema.types.flatMap((t) => t.fields.filter((f) => f.computed !== undefined));
    const before = formulaParses();
    // Ten at a time (the tenant pool's size): each of the 1,000 is still its own
    // createRecordStore plus create on the one schema, and the parse count is what is measured,
    // not the order of the saves.
    for (let i = 0; i < 1000; i += 10) {
      await Promise.all(
        Array.from({ length: 10 }, (_, j) =>
          storeOf(db, schema).create(type.id, { values: byKey(type, { number: i + j }) }),
        ),
      );
    }
    expect(formulaParses() - before).toBe(formulas.length);
  }, 180_000);
});

describe('computeStored', () => {
  it('evaluates with the store clock and ignores fields without a save plan', () => {
    const ids = freshIds();
    const schema = schemaWith(ids);
    const type = typeIn(schema, 'table');
    const row = {
      id: newId(),
      typeId: type.id,
      ownerId: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      createdBy: null,
      updatedAt: '2026-01-01T00:00:00.000Z',
      updatedBy: null,
      version: 1,
      values: byKey(type, { number: 2, qty: 0, a: 99 }),
    };
    const out = computeStored(
      { schema, now: () => new Date('2026-01-01T00:00:00Z'), actor: { userId: null } },
      type,
      row,
    );
    expect(pick(type, out as Values, ['a', 'b', 'c', 'sum', 'ratio', 'money'])).toEqual({
      a: 4,
      b: 5,
      c: 50,
      sum: 2,
      ratio: null,
      money: null,
    });
    expect(Object.keys(out).sort()).toEqual(
      [...(plansOf(schema).types.get(type.id)?.order ?? [])].sort(),
    );
  });
});
