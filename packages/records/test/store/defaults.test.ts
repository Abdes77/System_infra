// Defaults on create (step T07DS06; docs/design/part-07.md 4.4 purpose `default`, 4.7;
// records.md §6.8; permissions.md §4.1, §4.2). A new record gets the default of each field that
// has one and was not sent, a field its creator may not write included; a sent value or a sent
// `null` wins; an evaluation error gives no default; an update never applies defaults. On both
// storage settings (`pnpm test:legacy` runs the legacy layout). Each case has a tenant of its own.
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
import { formulaHash, plansOf } from '../../src/formula/server.ts';
import {
  type AccessPolicy,
  createRecordStore,
  type Expr,
  type FieldDef,
  type RecordTypeDef,
  type SchemaView,
  type TypePolicy,
  type Values,
} from '../../src/index.ts';
import { applyDefaults } from '../../src/store/computed.ts';
import { systemPolicy } from '../../src/system.ts';
import { recordTablesOf, sampleSchema } from '../../src/testing.ts';

const STORAGES = ['json', 'table'] as const;
type Storage = (typeof STORAGES)[number];
const KEYS = ['qty', 'double', 'ratio', 'locked', 'plus'] as const;
type Key = (typeof KEYS)[number];
type Ids = Record<Storage, Record<Key, string>>;

const freshIds = (): Ids =>
  Object.fromEntries(
    STORAGES.map((s) => [s, Object.fromEntries(KEYS.map((k) => [k, newId()]))]),
  ) as Ids;

/** The defaults of the sample fields, by key. */
const SAMPLE_DEFAULTS: Record<string, string> = {
  text: '"hello"',
  number: '42',
  money: 'ROUND(MONEY(12.5, "EUR"), 2)',
  date: 'TODAY()',
  choice: '"doing"',
  user: 'CURRENT_USER()',
};

/**
 * The sample schema with the defaults of `SAMPLE_DEFAULTS` and the added fields `qty` (no
 * default), `double` (`qty * 2`), `ratio` (`10 / qty`), `locked` (`"from config"`) and the `save`
 * field `plus` (`number + 1`). `badChoice` makes the default of `choice` an option it does not have.
 */
function schemaWith(ids: Ids, opts: { badChoice?: boolean } = {}): SchemaView {
  return {
    types: sampleSchema().types.map((t): RecordTypeDef => {
      const id = ids[t.storage];
      const d = (formula: string) => ({ defaultValue: { formula } });
      const fields = t.fields.map((f): FieldDef => {
        if (f.key === 'choice' && opts.badChoice === true) return { ...f, ...d('"nope"') };
        const formula = SAMPLE_DEFAULTS[f.key];
        return formula === undefined ? f : { ...f, ...d(formula) };
      });
      const added: FieldDef[] = [
        { id: id.qty, key: 'qty', type: 'number' },
        { id: id.double, key: 'double', type: 'number', ...d('qty * 2') },
        { id: id.ratio, key: 'ratio', type: 'number', ...d('10 / qty') },
        { id: id.locked, key: 'locked', type: 'text', ...d('"from config"') },
        { id: id.plus, key: 'plus', type: 'number', computed: { formula: 'number + 1' } },
      ];
      return { ...t, fields: [...fields, ...added] };
    }),
  };
}

const typeIn = (schema: SchemaView, storage: Storage): RecordTypeDef =>
  schema.types.find((t) => t.storage === storage) as RecordTypeDef;
const fieldOf = (t: RecordTypeDef, key: string): string =>
  (t.fields.find((f) => f.key === key) as FieldDef).id;
const byKey = (t: RecordTypeDef, values: Record<string, unknown>): Values =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [fieldOf(t, k), v])) as Values;
const pick = (t: RecordTypeDef, values: Values, keys: string[]): Record<string, unknown> =>
  Object.fromEntries(keys.map((k) => [k, values[fieldOf(t, k)] ?? null]));

const NOW = new Date('2026-03-04T10:30:00Z');
const actor = { userId: newId(), staffId: null, requestId: 'test.defaults' };
const storeOf = (db: TenantDb, schema: SchemaView, policy: AccessPolicy = systemPolicy()) =>
  createRecordStore({ db, schema, policy, actor, now: () => NOW });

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

const DEFAULTED = ['text', 'number', 'money', 'date', 'choice', 'user', 'locked'];

describe('applyDefaults', () => {
  const ctx = (schema: SchemaView) => ({ schema, now: () => NOW, actor: { userId: actor.userId } });

  it('plans a default for every field that has one', () => {
    const schema = schemaWith(freshIds());
    for (const type of schema.types) {
      expect(plansOf(schema).types.get(type.id)?.defaults.size).toBe(9);
    }
  });

  it('adds the defaults of the fields without a key; a sent value and a sent null win', () => {
    const schema = schemaWith(freshIds());
    const type = typeIn(schema, 'json');
    const out = applyDefaults(ctx(schema), type, byKey(type, { qty: 4, text: null, number: 7 }));
    expect(pick(type, out, ['text', 'number', 'money', 'date', 'choice', 'user'])).toEqual({
      text: null,
      number: 7,
      money: { amount: 1250, currency: 'EUR' },
      date: '2026-03-04',
      choice: 'doing',
      user: actor.userId,
    });
    expect(Object.hasOwn(out, fieldOf(type, 'text'))).toBe(true);
    expect(pick(type, out, ['double', 'ratio', 'locked', 'plus'])).toEqual({
      double: 8,
      ratio: 2.5,
      locked: 'from config',
      plus: null,
    });
  });

  it('gives no default on an evaluation error, and leaves a type without defaults as it was', () => {
    const schema = schemaWith(freshIds());
    const type = typeIn(schema, 'table');
    const out = applyDefaults(ctx(schema), type, byKey(type, { qty: 0 }));
    expect(pick(type, out, ['double', 'ratio'])).toEqual({ double: 0, ratio: null });
    expect(Object.hasOwn(out, fieldOf(type, 'ratio'))).toBe(false);
    const plain = sampleSchema();
    const sent = { a: 1 };
    expect(applyDefaults(ctx(plain), plain.types[0] as RecordTypeDef, sent)).toBe(sent);
  });

  it('gives no default without a signed-in user for CURRENT_USER()', () => {
    const schema = schemaWith(freshIds());
    const type = typeIn(schema, 'json');
    const out = applyDefaults({ schema, now: () => NOW, actor: { userId: null } }, type, {});
    expect(Object.hasOwn(out, fieldOf(type, 'user'))).toBe(false);
    expect(pick(type, out, ['text'])).toEqual({ text: 'hello' });
  });
});

describe.each(STORAGES)('defaults on create on %s storage', (storage) => {
  const tenants: TestTenant[] = [];
  afterEach(async () => {
    for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
  });
  const world = async (opts: { badChoice?: boolean } = {}) => {
    const tenant = await createTestTenant();
    tenants.push(tenant);
    const schema = schemaWith(freshIds(), opts);
    const type = typeIn(schema, storage);
    return { tenant, db: getTenantDb(tenant.tenantId), schema, type };
  };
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

  it('fills text, number, money, date, choice and user defaults and one from a sent field', async () => {
    const { tenant, db, schema, type } = await world();
    await markReady(tenant, schema);
    const store = storeOf(db, schema);
    const created = await store.create(type.id, { values: byKey(type, { qty: 3 }) });
    const expected = {
      text: 'hello',
      number: 42,
      money: { amount: 1250, currency: 'EUR' },
      date: '2026-03-04',
      choice: 'doing',
      user: actor.userId,
      qty: 3,
      double: 6,
      // A number is stored with 15 significant digits.
      ratio: 3.33333333333333,
      locked: 'from config',
    };
    expect(pick(type, created.values, Object.keys(expected))).toEqual(expected);
    expect(await storedOf(db, schema, type, created.id)).toEqual(created.values);
  });

  it('a sent value and a sent null win over the default', async () => {
    const { db, schema, type } = await world();
    const created = await storeOf(db, schema).create(type.id, {
      values: byKey(type, { text: 'mine', number: null, choice: 'done', qty: 2, double: null }),
    });
    expect(pick(type, created.values, ['text', 'number', 'choice', 'double', 'ratio'])).toEqual({
      text: 'mine',
      number: null,
      choice: 'done',
      double: null,
      ratio: 5,
    });
  });

  it('an evaluation error (div_zero) gives no default and the create succeeds', async () => {
    const { db, schema, type } = await world();
    const created = await storeOf(db, schema).create(type.id, { values: byKey(type, { qty: 0 }) });
    expect(pick(type, created.values, ['qty', 'double', 'ratio'])).toEqual({
      qty: 0,
      double: 0,
      ratio: null,
    });
    // `qty` not sent: `qty * 2` is empty and `10 / qty` divides by zero; neither gives a value.
    const bare = await storeOf(db, schema).create(type.id, { values: {} });
    expect(pick(type, bare.values, ['double', 'ratio'])).toEqual({ double: null, ratio: null });
  });

  it('a default of the wrong shape is a ValidationError of its field, nothing written', async () => {
    const { tenant, db, schema, type } = await world({ badChoice: true });
    const refused = await errorOf(storeOf(db, schema).create(type.id, { values: {} }));
    expect(refused).toBeInstanceOf(ValidationError);
    expect((issuesOf(refused) as { path: string }[]).map((i) => i.path)).toEqual([
      fieldOf(type, 'choice'),
    ]);
    expect(await countOf(tenant, db, type)).toBe(0);
  });

  it('a field locked for the creator gets its default; a sent value for it is dropped', async () => {
    const { tenant, db, schema, type } = await world();
    const locked = fieldOf(type, 'locked');
    const store = storeOf(db, schema, rolePolicy(schema, type.id, { readonly: [locked] }));
    const created = await store.create(type.id, {
      values: byKey(type, { locked: 'from caller', qty: 1 }),
    });
    expect(pick(type, created.values, ['locked'])).toEqual({ locked: 'from config' });
    // A sent null for a locked field is dropped too: the default still fills it.
    const nulled = await store.create(type.id, { values: byKey(type, { locked: null }) });
    expect(pick(type, nulled.values, ['locked'])).toEqual({ locked: 'from config' });
    // The default is in the audit `changes` and the history row of the create.
    const audits = await asOwner<{ detail: { changes: Record<string, unknown> } }>(
      tenant,
      `select detail from tenant.audit_log where object_id = $1`,
      [created.id],
    );
    expect(audits).toHaveLength(1);
    expect(audits[0]?.detail.changes).toMatchObject(
      byKey(type, { locked: [null, 'from config'], text: [null, 'hello'], qty: [null, 1] }),
    );
    const history = await storeOf(db, schema).history(type.id, created.id);
    expect(history.entries.at(-1)?.changes).toMatchObject(
      byKey(type, { locked: [null, 'from config'], number: [null, 42] }),
    );
  });

  it('a sent value for a locked field cannot steer a default that reads it', async () => {
    const { db, schema, type } = await world();
    const qty = fieldOf(type, 'qty');
    const store = storeOf(db, schema, rolePolicy(schema, type.id, { readonly: [qty] }));
    // `double` is `qty * 2` and `ratio` is `10 / qty`: the sent `qty` is dropped before the
    // defaults are evaluated, so neither default sees the caller's 5.
    const created = await store.create(type.id, { values: byKey(type, { qty: 5 }) });
    expect(pick(type, created.values, ['qty', 'double', 'ratio'])).toEqual({
      qty: null,
      double: null,
      ratio: null,
    });
  });

  it('a field hidden from the creator gets its default, not returned to the creator', async () => {
    const { db, schema, type } = await world();
    const locked = fieldOf(type, 'locked');
    const store = storeOf(db, schema, rolePolicy(schema, type.id, { hidden: [locked] }));
    const created = await store.create(type.id, {
      values: byKey(type, { locked: 'from caller' }),
    });
    expect(Object.hasOwn(created.values, locked)).toBe(false);
    expect(pick(type, await storedOf(db, schema, type, created.id), ['locked'])).toEqual({
      locked: 'from config',
    });
  });

  it('an update never applies defaults', async () => {
    const { db, schema, type } = await world();
    const store = storeOf(db, schema);
    const created = await store.create(type.id, {
      values: byKey(type, { text: null, number: null, locked: null, qty: 1 }),
    });
    expect(pick(type, created.values, ['text', 'number', 'locked'])).toEqual({
      text: null,
      number: null,
      locked: null,
    });
    const updated = await store.update(type.id, created.id, {
      expectedVersion: 1,
      values: byKey(type, { qty: 5 }),
    });
    expect(pick(type, updated.values, ['text', 'number', 'locked', 'double', 'qty'])).toEqual({
      text: null,
      number: null,
      locked: null,
      double: 2,
      qty: 5,
    });
    const cleared = await store.update(type.id, created.id, {
      expectedVersion: 2,
      values: byKey(type, { choice: null, double: null }),
    });
    expect(pick(type, cleared.values, ['choice', 'double'])).toEqual({
      choice: null,
      double: null,
    });
  });

  it('a save field computed from a defaulted field reads the default', async () => {
    const { db, schema, type } = await world();
    const store = storeOf(db, schema);
    const created = await store.create(type.id, { values: {} });
    expect(pick(type, created.values, ['number', 'plus'])).toEqual({ number: 42, plus: 43 });
    const sent = await store.create(type.id, { values: byKey(type, { number: 1 }) });
    expect(pick(type, sent.values, ['number', 'plus'])).toEqual({ number: 1, plus: 2 });
  });

  it('create.when is judged on the row with its defaults', async () => {
    const { tenant, db, schema, type } = await world();
    const locked = fieldOf(type, 'locked');
    const when = (value: string): Expr => ({
      v: 1,
      root: { op: 'eq', left: { field: locked }, right: { value } },
    });
    // The creator may not write `locked`; its default decides the condition.
    const admitted = storeOf(
      db,
      schema,
      rolePolicy(schema, type.id, {
        readonly: [locked],
        create: { allow: true, when: when('from config') },
      }),
    );
    const created = await admitted.create(type.id, {
      values: byKey(type, { locked: 'anything' }),
    });
    expect(pick(type, created.values, ['locked'])).toEqual({ locked: 'from config' });
    const refusedStore = storeOf(
      db,
      schema,
      rolePolicy(schema, type.id, {
        readonly: [locked],
        create: { allow: true, when: when('from caller') },
      }),
    );
    const refused = await errorOf(
      refusedStore.create(type.id, { values: byKey(type, { locked: 'from caller' }) }),
    );
    expect(refused).toBeInstanceOf(ForbiddenError);
    expect(await countOf(tenant, db, type)).toBe(1);
  });

  it('every defaulted field is filled under a role that may write them all', async () => {
    const { db, schema, type } = await world();
    const created = await storeOf(db, schema, rolePolicy(schema, type.id)).create(type.id, {
      values: {},
    });
    for (const key of DEFAULTED) expect(created.values[fieldOf(type, key)]).toBeDefined();
  });
});
