// Rules (step T07DS07; docs/design/part-07.md 2.24, 4.7; records.md §6.8, §6.9). Every create and
// update checks the rules of its type on the row as it is written (after the `save` fields were
// computed; on update the merged row), whoever saves: what a rule reads of other records, and a
// field hidden for the saver, is read as the system on the write's own transaction. A refusal is
// one `ValidationError` whose issues are `{ path, code: 'rule_failed' | 'rule_error', ruleId }`
// and nothing else, and nothing is written. On both storage settings (the sample `json` type and
// the `table` type on `rt_sample`); `pnpm test:legacy` runs the legacy layout. Each case has a
// tenant and a schema of its own.
import {
  commitChange,
  getTenantDb,
  type TenantDb,
  type TestTenant,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { plansOf } from '../../src/formula/server.ts';
import {
  type AccessPolicy,
  createRecordStore,
  type FieldDef,
  type RecordTypeDef,
  type SchemaView,
  type TypePolicy,
  type Values,
} from '../../src/index.ts';
import { systemReader } from '../../src/store/computed.ts';
import { jsonRecordTable } from '../../src/store/get.ts';
import { systemPolicy } from '../../src/system.ts';
import { recordTablesOf, sampleSchema } from '../../src/testing.ts';

const STORAGES = ['json', 'table'] as const;
type Storage = (typeof STORAGES)[number];

interface RuleSpec {
  check: string;
  /** The key of the field the rule is shown at. */
  at?: string;
}

interface World {
  tenant: TestTenant;
  db: TenantDb;
  schema: SchemaView;
  /** The sample type of the storage setting, with the fields and rules of the case. */
  type: RecordTypeDef;
  /** `rule_customer`: a `country` text; `customer` of `type` points at it. */
  customer: RecordTypeDef;
  /** `rule_line`: an `amount` number, a `price` money and `parent`, a reference to `type`. */
  line: RecordTypeDef;
  /** The rule ids, in the order of the specs. */
  ruleIds: string[];
}

/**
 * The sample schema with two more `json` types and, on the sample type of `storage`, the fields
 * `qty`, `limit`, `secret` (numbers), `double` (`save`: `qty * 2`) and `customer`, and the rules
 * `rules`.
 */
function schemaWith(storage: Storage, rules: RuleSpec[]) {
  const customerId = newId();
  const lineId = newId();
  const sample = sampleSchema().types;
  const mainId = (sample.find((t) => t.storage === storage) as RecordTypeDef).id;
  const country = newId();
  const customer: RecordTypeDef = {
    id: customerId,
    key: 'rule_customer',
    storage: 'json',
    labelFieldId: country,
    fields: [{ id: country, key: 'country', type: 'text' }],
  };
  const amount = newId();
  const line: RecordTypeDef = {
    id: lineId,
    key: 'rule_line',
    storage: 'json',
    labelFieldId: amount,
    fields: [
      { id: amount, key: 'amount', type: 'number' },
      { id: newId(), key: 'price', type: 'money' },
      { id: newId(), key: 'parent', type: 'reference', targetTypeId: mainId },
    ],
  };
  const ruleIds = rules.map(() => newId());
  const types = sample.map((t): RecordTypeDef => {
    if (t.id !== mainId) return t;
    const added: FieldDef[] = [
      { id: newId(), key: 'qty', type: 'number' },
      { id: newId(), key: 'limit', type: 'number' },
      { id: newId(), key: 'secret', type: 'number' },
      { id: newId(), key: 'double', type: 'number', computed: { formula: 'qty * 2' } },
      { id: newId(), key: 'customer', type: 'reference', targetTypeId: customerId },
    ];
    const fields = [...t.fields, ...added];
    const idOf = (key: string) => (fields.find((f) => f.key === key) as FieldDef).id;
    return {
      ...t,
      fields,
      rules: rules.map((r, i) => ({
        id: ruleIds[i] as string,
        check: r.check,
        message: { en: `Rule ${i}` },
        ...(r.at === undefined ? {} : { fieldId: idOf(r.at) }),
      })),
    };
  });
  const schema: SchemaView = { types: [...types, customer, line] };
  return {
    schema,
    type: types.find((t) => t.id === mainId) as RecordTypeDef,
    customer,
    line,
    ruleIds,
  };
}

const fieldOf = (t: RecordTypeDef, key: string): string =>
  (t.fields.find((f) => f.key === key) as FieldDef).id;
/** `values` keyed by field key, as field ids of `t`. */
const byKey = (t: RecordTypeDef, values: Record<string, unknown>): Values =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [fieldOf(t, k), v])) as Values;

const actor = { userId: newId(), staffId: null, requestId: 'test.rules' };
const storeOf = (db: TenantDb, schema: SchemaView, policy: AccessPolicy = systemPolicy()) =>
  createRecordStore({ db, schema, policy, actor });

/** A role policy that may do everything on every type, with `over` on the types of `typeIds`. */
function rolePolicy(
  schema: SchemaView,
  over: Record<string, Partial<TypePolicy>> = {},
): AccessPolicy {
  const all: TypePolicy = {
    read: { allow: true },
    create: { allow: true },
    update: { allow: true },
    delete: { allow: true },
    hidden: [],
    readonly: [],
  };
  const types: Record<string, TypePolicy> = {};
  for (const t of schema.types) types[t.id] = { ...all, ...(over[t.id] ?? {}) };
  return { types };
}

const asOwner = <T>(tenant: TestTenant, sql: string, params: unknown[] = []): Promise<T[]> =>
  withConn('admin', tenant.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
    const rows = await c.query<T & Record<string, unknown>>(sql, params);
    await c.query('commit');
    return rows as T[];
  });

/** The error a promise rejects with. */
async function errorOf(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error('expected a refusal');
}

/** The issues of a `ValidationError`, as they are (every member). */
function issuesOf(e: unknown): unknown {
  if (!(e instanceof ValidationError)) throw e;
  return e.issues;
}

describe.each(STORAGES)('rules of a record type on %s storage', (storage) => {
  const tenants: TestTenant[] = [];
  afterEach(async () => {
    for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
  });
  const world = async (rules: RuleSpec[]): Promise<World> => {
    const tenant = await createTestTenant();
    tenants.push(tenant);
    const built = schemaWith(storage, rules);
    // Every rule of the case plans: a rule that did not would be checked by nothing.
    expect(
      plansOf(built.schema)
        .types.get(built.type.id)
        ?.rules.map((r) => r.id),
    ).toEqual(built.ruleIds);
    return { tenant, db: getTenantDb(tenant.tenantId), ...built };
  };
  const failed = (path: string, ruleId: string | undefined, code = 'rule_failed') => ({
    path,
    code,
    ruleId,
  });

  it('a rule over own fields refuses and passes; one with fieldId names it, one without has path ""', async () => {
    const { db, schema, type, ruleIds } = await world([
      { check: 'qty <= 10', at: 'qty' },
      { check: 'number >= 0' },
    ]);
    const store = storeOf(db, schema);
    const created = await store.create(type.id, { values: byKey(type, { qty: 10, number: 0 }) });
    expect(created.values[fieldOf(type, 'qty')]).toBe(10);
    const over = await errorOf(
      store.create(type.id, { values: byKey(type, { qty: 11, number: 0 }) }),
    );
    expect(issuesOf(over)).toEqual([failed(fieldOf(type, 'qty'), ruleIds[0])]);
    const negative = await errorOf(
      store.create(type.id, { values: byKey(type, { qty: 1, number: -1 }) }),
    );
    expect(issuesOf(negative)).toEqual([failed('', ruleIds[1])]);
    // An update is checked the same way, and passes when the rules hold.
    const refused = await errorOf(
      store.update(type.id, created.id, { expectedVersion: 1, values: byKey(type, { qty: 12 }) }),
    );
    expect(issuesOf(refused)).toEqual([failed(fieldOf(type, 'qty'), ruleIds[0])]);
    const updated = await store.update(type.id, created.id, {
      expectedVersion: 1,
      values: byKey(type, { qty: 3 }),
    });
    expect(updated.version).toBe(2);
  });

  it('two failing rules give two issues in one error, with no value and no message', async () => {
    const { db, schema, type, ruleIds } = await world([
      { check: 'qty <= 10', at: 'qty' },
      { check: 'number >= 0' },
      { check: 'ISBLANK(limit) OR qty <= limit', at: 'limit' },
    ]);
    const e = await errorOf(
      storeOf(db, schema).create(type.id, {
        values: byKey(type, { qty: 31, number: -7, limit: 50 }),
      }),
    );
    expect(issuesOf(e)).toEqual([failed(fieldOf(type, 'qty'), ruleIds[0]), failed('', ruleIds[1])]);
    for (const issue of (e as ValidationError).issues) {
      expect(Object.keys(issue).sort()).toEqual(['code', 'path', 'ruleId']);
    }
    expect((e as Error).message).toBe('validation failed');
  });

  it('a rule reads the save fields computed for this write', async () => {
    const { db, schema, type, ruleIds } = await world([{ check: 'double <= 10', at: 'qty' }]);
    const store = storeOf(db, schema);
    const created = await store.create(type.id, { values: byKey(type, { qty: 5 }) });
    expect(created.values[fieldOf(type, 'double')]).toBe(10);
    const e = await errorOf(store.create(type.id, { values: byKey(type, { qty: 6 }) }));
    expect(issuesOf(e)).toEqual([failed(fieldOf(type, 'qty'), ruleIds[0])]);
  });

  it('a rule reading a field hidden for the saver still holds, and the refusal shows nothing of it', async () => {
    const { db, schema, type, ruleIds } = await world([{ check: 'secret < 100' }]);
    const secret = fieldOf(type, 'secret');
    const system = storeOf(db, schema);
    const role = storeOf(db, schema, rolePolicy(schema, { [type.id]: { hidden: [secret] } }));
    const low = await system.create(type.id, { values: byKey(type, { secret: 42, qty: 1 }) });
    // A record saved before the rule existed: the same type without its rules.
    const before: SchemaView = { types: schema.types.map((t) => ({ ...t, rules: [] })) };
    const high = await storeOf(db, before).create(type.id, {
      values: byKey(type, { secret: 4242, qty: 1 }),
    });
    // The saver may not see `secret`; the rule reads it anyway.
    const passed = await role.update(type.id, low.id, {
      expectedVersion: 1,
      values: byKey(type, { qty: 2 }),
    });
    expect(Object.keys(passed.values)).not.toContain(secret);
    const e = await errorOf(
      role.update(type.id, high.id, { expectedVersion: 1, values: byKey(type, { qty: 2 }) }),
    );
    expect(issuesOf(e)).toEqual([failed('', ruleIds[0])]);
    expect(Object.keys((e as ValidationError).issues[0] ?? {}).sort()).toEqual([
      'code',
      'path',
      'ruleId',
    ]);
    expect((e as Error).message).toBe('validation failed');
    // A create by the saver, who cannot give `secret`, is judged on the row as stored: empty.
    const blank = await errorOf(role.create(type.id, { values: byKey(type, { qty: 1 }) }));
    expect(issuesOf(blank)).toEqual([failed('', ruleIds[0])]);
  });

  it('a rule shown at a field hidden from the saver refuses with path "", one at a visible field names it', async () => {
    const { db, schema, type, ruleIds } = await world([
      { check: 'number <= 10', at: 'secret' },
      { check: 'number <= 20', at: 'double' },
      { check: 'number <= 30', at: 'limit' },
    ]);
    const secret = fieldOf(type, 'secret');
    const double = fieldOf(type, 'double');
    const limit = fieldOf(type, 'limit');
    // `secret` is hidden; `double` (`qty * 2`) through `effectivePolicy`, as it reads `qty`.
    const role = storeOf(
      db,
      schema,
      rolePolicy(schema, { [type.id]: { hidden: [secret, fieldOf(type, 'qty')] } }),
    );
    const e = await errorOf(role.create(type.id, { values: byKey(type, { number: 40 }) }));
    expect(issuesOf(e)).toEqual([
      failed('', ruleIds[0]),
      failed('', ruleIds[1]),
      failed(limit, ruleIds[2]),
    ]);
    expect(JSON.stringify(issuesOf(e))).not.toContain(secret);
    expect(JSON.stringify(issuesOf(e))).not.toContain(double);
    // Control: whoever sees the fields gets them named.
    const all = await errorOf(
      storeOf(db, schema).create(type.id, { values: byKey(type, { number: 40 }) }),
    );
    expect(issuesOf(all)).toEqual([
      failed(secret, ruleIds[0]),
      failed(double, ruleIds[1]),
      failed(limit, ruleIds[2]),
    ]);
  });

  it('an evaluation error refuses with rule_error, never passes', async () => {
    const { db, schema, type, ruleIds } = await world([
      { check: '10 / qty >= 1', at: 'qty' },
      { check: 'VALUE(text) >= 0' },
    ]);
    const store = storeOf(db, schema);
    const e = await errorOf(
      store.create(type.id, { values: byKey(type, { qty: 0, text: 'not a number' }) }),
    );
    expect(issuesOf(e)).toEqual([
      failed(fieldOf(type, 'qty'), ruleIds[0], 'rule_error'),
      failed('', ruleIds[1], 'rule_error'),
    ]);
    const ok = await store.create(type.id, { values: byKey(type, { qty: 2, text: '7' }) });
    expect(ok.version).toBe(1);
  });

  it('a rule over a relation reads the target as the system', async () => {
    const { db, schema, type, customer, ruleIds } = await world([
      { check: 'customer.country = "SE"', at: 'customer' },
    ]);
    const system = storeOf(db, schema);
    const se = await system.create(customer.id, { values: byKey(customer, { country: 'SE' }) });
    const dk = await system.create(customer.id, { values: byKey(customer, { country: 'DK' }) });
    // The saver may not see the customer's country; the rule reads it anyway.
    const role = storeOf(
      db,
      schema,
      rolePolicy(schema, { [customer.id]: { hidden: [fieldOf(customer, 'country')] } }),
    );
    for (const store of [system, role]) {
      const ok = await store.create(type.id, { values: byKey(type, { customer: se.id }) });
      expect(ok.values[fieldOf(type, 'customer')]).toBe(se.id);
      const e = await errorOf(store.create(type.id, { values: byKey(type, { customer: dk.id }) }));
      expect(issuesOf(e)).toEqual([failed(fieldOf(type, 'customer'), ruleIds[0])]);
      expect(JSON.stringify(e)).not.toContain('DK');
      const none = await errorOf(store.create(type.id, { values: byKey(type, { qty: 1 }) }));
      expect(issuesOf(none)).toEqual([failed(fieldOf(type, 'customer'), ruleIds[0])]);
    }
  });

  it('a rollup over the records pointing at the record, read as the system', async () => {
    const { db, schema, type, line, ruleIds } = await world([
      { check: 'SUM(rule_line.amount) <= 100' },
      { check: 'ISBLANK(MAX(rule_line.amount)) OR MAX(rule_line.amount) <= 55', at: 'limit' },
      { check: 'COUNT(rule_line) <= 2' },
    ]);
    const system = storeOf(db, schema);
    const parent = fieldOf(line, 'parent');
    const created = await system.create(type.id, { values: byKey(type, { qty: 1 }) });
    const a = await system.create(line.id, {
      values: { ...byKey(line, { amount: 60 }), [parent]: created.id },
    });
    await system.create(line.id, {
      values: { ...byKey(line, { amount: 50 }), [parent]: created.id },
    });
    // The lines of another record do not count.
    const other = await system.create(type.id, { values: byKey(type, { qty: 1 }) });
    await system.create(line.id, {
      values: { ...byKey(line, { amount: 500 }), [parent]: other.id },
    });
    // A saver who may not read the lines at all is refused just the same.
    const role = storeOf(db, schema, rolePolicy(schema, { [line.id]: { read: { allow: false } } }));
    for (const store of [system, role]) {
      const e = await errorOf(
        store.update(type.id, created.id, { expectedVersion: 1, values: byKey(type, { qty: 2 }) }),
      );
      expect(issuesOf(e)).toEqual([
        failed('', ruleIds[0]),
        failed(fieldOf(type, 'limit'), ruleIds[1]),
      ]);
    }
    await system.update(line.id, a.id, { expectedVersion: 1, values: byKey(line, { amount: 30 }) });
    const updated = await role.update(type.id, created.id, {
      expectedVersion: 1,
      values: byKey(type, { qty: 2 }),
    });
    expect(updated.version).toBe(2);
    await system.create(line.id, {
      values: { ...byKey(line, { amount: 1 }), [parent]: created.id },
    });
    const third = await errorOf(
      role.update(type.id, created.id, { expectedVersion: 2, values: byKey(type, { qty: 3 }) }),
    );
    expect(issuesOf(third)).toEqual([failed('', ruleIds[2])]);
  });

  it('the merged row of an update decides: a stored value the update did not send counts', async () => {
    const { db, schema, type, ruleIds } = await world([
      { check: 'qty + number <= 10', at: 'number' },
    ]);
    const store = storeOf(db, schema);
    const created = await store.create(type.id, { values: byKey(type, { qty: 5, number: 5 }) });
    const e = await errorOf(
      store.update(type.id, created.id, { expectedVersion: 1, values: byKey(type, { number: 6 }) }),
    );
    expect(issuesOf(e)).toEqual([failed(fieldOf(type, 'number'), ruleIds[0])]);
    const v2 = await store.update(type.id, created.id, {
      expectedVersion: 1,
      values: byKey(type, { number: 4 }),
    });
    expect(v2.version).toBe(2);
    // A merge (an older expectedVersion, other fields): the merged row, with qty 5 from version 1
    // raised to 6 by this save and number 4 from version 2, still holds (10) ...
    const merged = await store.update(type.id, created.id, {
      expectedVersion: 1,
      values: byKey(type, { qty: 6 }),
    });
    expect(merged.version).toBe(3);
    // ... and a merge that would break it is refused on the merged row (7 + 4).
    await store.update(type.id, created.id, {
      expectedVersion: 3,
      values: byKey(type, { limit: 1 }),
    });
    const mergedOver = await errorOf(
      store.update(type.id, created.id, { expectedVersion: 3, values: byKey(type, { qty: 7 }) }),
    );
    expect(issuesOf(mergedOver)).toEqual([failed(fieldOf(type, 'number'), ruleIds[0])]);
  });

  it('a refused save writes nothing: no row, audit entry, event or history row', async () => {
    const { tenant, db, schema, type } = await world([{ check: 'qty <= 10', at: 'qty' }]);
    const store = storeOf(db, schema);
    const table =
      type.storage === 'table' ? 'tenant.rt_sample' : (await recordTablesOf(db)).records;
    const counts = async () => {
      const [row] = await asOwner<{
        rows: number;
        audits: number;
        events: number;
        versions: number;
      }>(
        tenant,
        `select (select count(*)::int from ${table} where type_id = $1::uuid) as rows,
                (select count(*)::int from tenant.audit_log where action like 'record.%') as audits,
                (select count(*)::int from tenant.outbox where topic like 'record.%') as events,
                (select count(*)::int from tenant.record_versions where type_id = $1::uuid) as versions`,
        [type.id],
      );
      return row;
    };
    const id = newId();
    await errorOf(store.create(type.id, { id, values: byKey(type, { qty: 11 }) }));
    expect(await counts()).toEqual({ rows: 0, audits: 0, events: 0, versions: 0 });
    expect(await store.get(type.id, id)).toBeNull();
    const created = await store.create(type.id, { values: byKey(type, { qty: 1 }) });
    const before = await counts();
    expect(before).toEqual({ rows: 1, audits: 1, events: 1, versions: 1 });
    await errorOf(
      store.update(type.id, created.id, { expectedVersion: 1, values: byKey(type, { qty: 11 }) }),
    );
    expect(await counts()).toEqual(before);
    const after = await store.get(type.id, created.id);
    expect(after?.version).toBe(1);
    expect(after?.values[fieldOf(type, 'qty')]).toBe(1);
  });
});

describe('systemReader: the reads of a rule, inside the write', () => {
  const tenants: TestTenant[] = [];
  afterEach(async () => {
    for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
  });

  it("reads on the write's own transaction, as the system, and leaves its settings as they were", async () => {
    const tenant = await createTestTenant();
    tenants.push(tenant);
    const db = getTenantDb(tenant.tenantId);
    const { schema, customer } = schemaWith('json', []);
    const country = fieldOf(customer, 'country');
    // The reader of a saver who may not see the country at all.
    const policy = rolePolicy(schema, { [customer.id]: { hidden: [country] } });
    const ctx = { db, schema, policy, actor, now: () => new Date() };
    const id = newId();
    const seen = await commitChange(db, {
      actor,
      action: 'test.rules_reader',
      object: { kind: 'test', id },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        // A row this transaction wrote and has not committed.
        await tx.query(
          `insert into ${jsonRecordTable()} (tenant_id, id, type_id, owner_id, created_at,
             created_by, updated_at, updated_by, version, data)
           values ($1::uuid, $2::uuid, $3::uuid, null, now(), null, now(), null, 1, $4::jsonb)`,
          [tx.tenantId, id, customer.id, JSON.stringify({ [country]: 'SE' })],
        );
        const setting = async () =>
          (await tx.query<{ s: string }>(`select current_setting('enable_sort') as s`))[0]?.s;
        const sortBefore = await setting();
        const reader = systemReader(ctx, tx);
        const [rows, totals] = await Promise.all([
          reader.getMany(customer.id, [id]),
          // A grouped total turns sorting off for its own read (`readSettings`).
          reader.totals({
            typeId: customer.id,
            groupBy: { field: country },
            measures: [{ fn: 'count' }],
            exactCount: true,
          }),
        ]);
        // A refused read leaves the transaction usable.
        const refused = await reader
          .list({ typeId: customer.id, sort: [{ field: newId(), dir: 'asc' }] })
          .then(
            () => null,
            (e: unknown) => e,
          );
        return { rows, totals, refused, sortBefore, sortAfter: await setting() };
      },
      audit: () => ({}),
      events: () => [{ topic: 'test.rules_reader', payload: {} }],
    });
    expect(seen.rows.map((r) => r.values[country])).toEqual(['SE']);
    expect(seen.totals.groups).toEqual([{ key: 'SE', values: [1] }]);
    expect(seen.refused).toBeInstanceOf(ValidationError);
    expect(seen.sortAfter).toBe(seen.sortBefore);
  });
});

describe('a rule whose input cannot be read in full', () => {
  const tenants: TestTenant[] = [];
  afterEach(async () => {
    for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
  });

  // Review of T07DS07: a money `MAX` rollup reads at most 2,000 records; past them the loader
  // gives an empty, `partial` value. A rule must not pass on that empty value.
  it('refuses with rule_error, never passes on an empty partial rollup', async () => {
    const tenant = await createTestTenant();
    tenants.push(tenant);
    const db = getTenantDb(tenant.tenantId);
    const { schema, type, line, ruleIds } = schemaWith('json', [
      { check: 'ISBLANK(MAX(rule_line.price))', at: 'qty' },
    ]);
    const store = storeOf(db, schema);
    const parent = await store.create(type.id, { values: byKey(type, { qty: 1 }) });
    // 2,001 lines with a price, written in one statement (the store would take minutes).
    const ids = Array.from({ length: 2001 }, () => newId());
    const data = JSON.stringify({
      [fieldOf(line, 'price')]: { amount: 500, currency: 'EUR' },
      [fieldOf(line, 'parent')]: parent.id,
    });
    const { records } = await recordTablesOf(db, line.id);
    await asOwner(
      tenant,
      `insert into ${records} (tenant_id, id, type_id, owner_id, created_at, created_by,
         updated_at, updated_by, version, data)
       select $1::uuid, i, $2::uuid, null, now(), null, now(), null, 1, $3::jsonb
         from unnest($4::uuid[]) as i`,
      [tenant.tenantId, line.id, data, ids],
    );
    const e = await errorOf(
      store.update(type.id, parent.id, { expectedVersion: 1, values: byKey(type, { qty: 2 }) }),
    );
    expect(issuesOf(e)).toEqual([
      { path: fieldOf(type, 'qty'), code: 'rule_error', ruleId: ruleIds[0] },
    ]);
    expect((await store.get(type.id, parent.id))?.version).toBe(1);
  }, 120_000);
});
