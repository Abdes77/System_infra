// Number patterns (step T07DS11; docs/design/part-07.md 2.27, 3.3, 4.6, 4.7). A `text` field with
// `autoNumber.pattern` is numbered by `nextPatternNumber` inside the save: the counter of the
// field and scope `<period>|<per>` in `tenant.record_counter_scopes`, the year or month of the
// record's `dateFieldId` value (or creation day) and the option id or record id of `perFieldId`.
// A refused save (rule or validation) takes no number; two saves at once never share one; a field
// without a pattern keeps T03's counter. On both storage settings (the sample `json` type and the
// `table` type on `rt_sample`); `pnpm test:legacy` runs the legacy layout. Each case has a tenant
// of its own.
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
import {
  createRecordStore,
  type FieldDef,
  fillNumbers,
  nextPatternNumber,
  parsePattern,
  type RecordStore,
  type RecordTypeDef,
  type SchemaView,
} from '../../src/index.ts';
import { schemaIssues } from '../../src/model/index.ts';
import { systemPolicy } from '../../src/system.ts';
import { sampleSchema } from '../../src/testing.ts';

const STORAGES = ['json', 'table'] as const;
type Storage = (typeof STORAGES)[number];
type AutoNumber = NonNullable<FieldDef['autoNumber']>;

interface Spec {
  /** The `autoNumber` of `inv`, with `dateFieldId` and `perFieldId` given as field keys. */
  inv?: Omit<AutoNumber, 'dateFieldId' | 'perFieldId'> & { date?: string; per?: string };
  /** The `autoNumber` of `serial` (T03's counter). */
  serial?: AutoNumber;
  /** Rule checks of the type. */
  rules?: string[];
}

/**
 * The sample schema whose type of `storage` has `inv` and `serial`, two `text` fields without a
 * column (so in `extra` on table storage), numbered as `spec` says.
 */
function schemaWith(storage: Storage, spec: Spec, ids = { inv: newId(), serial: newId() }) {
  const types = sampleSchema().types.map((t): RecordTypeDef => {
    if (t.storage !== storage) return t;
    const idOf = (key: string) => (t.fields.find((f) => f.key === key) as FieldDef).id;
    const inv: FieldDef = { id: ids.inv, key: 'inv', type: 'text' };
    if (spec.inv) {
      const { date, per, ...rest } = spec.inv;
      inv.autoNumber = {
        ...rest,
        ...(date ? { dateFieldId: idOf(date) } : {}),
        ...(per ? { perFieldId: idOf(per) } : {}),
      };
    }
    const serial: FieldDef = {
      id: ids.serial,
      key: 'serial',
      type: 'text',
      ...(spec.serial ? { autoNumber: spec.serial } : {}),
    };
    return {
      ...t,
      fields: [...t.fields, inv, serial],
      ...(spec.rules
        ? { rules: spec.rules.map((check) => ({ id: newId(), check, message: { en: 'No' } })) }
        : {}),
    };
  });
  const schema: SchemaView = { types };
  const type = types.find((t) => t.storage === storage) as RecordTypeDef;
  return { schema, type, ids };
}

const fieldOf = (t: RecordTypeDef, key: string): string =>
  (t.fields.find((f) => f.key === key) as FieldDef).id;

const actor = { userId: newId(), staffId: null, requestId: 'test.numbers' };
const storeOf = (db: TenantDb, schema: SchemaView): RecordStore =>
  createRecordStore({ db, schema, policy: systemPolicy(), actor });

const asOwner = <T>(tenant: TestTenant, sql: string, params: unknown[] = []): Promise<T[]> =>
  withConn('admin', tenant.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
    const rows = await c.query<T & Record<string, unknown>>(sql, params);
    await c.query('commit');
    return rows as T[];
  });

/** The scope counters of `tenant`: scope to next value, for field `fieldId`. */
const scopes = async (tenant: TestTenant, fieldId: string) =>
  Object.fromEntries(
    (
      await asOwner<{ scope: string; next_value: string }>(
        tenant,
        `select scope, next_value::text as next_value from tenant.record_counter_scopes
          where field_id = $1::uuid`,
        [fieldId],
      )
    ).map((r) => [r.scope, Number(r.next_value)]),
  );

/** Waits until a backend of `tenant`'s database waits for a lock that backend `pid` holds (10 s at most). */
async function waitUntilBlocked(tenant: TestTenant, pid: number): Promise<void> {
  const until = Date.now() + 10_000;
  while (Date.now() < until) {
    const [row] = await asOwner<{ n: number }>(
      tenant,
      'select count(*)::int as n from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))',
      [pid],
    );
    if ((row?.n ?? 0) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('the create never waited for the holder');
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

describe('parsePattern', () => {
  it.each([
    ['INV-{YYYY}-{seq:5}', 'year'],
    ['{YY}{MM}-{seq:3}', 'month'],
    ['{seq}', 'none'],
    ['A/b_c.d e-{seq:12}', 'none'],
    ['{MM}{seq:1}', 'month'],
    [`${'X'.repeat(55)}{seq}`, 'none'],
  ])('takes %j (period %s)', (text, period) => {
    expect(parsePattern(text)?.period).toBe(period);
  });

  it('gives the parts in order, 5 digits for a bare {seq}', () => {
    expect(parsePattern('INV-{YYYY}-{seq}')?.parts).toEqual([
      { kind: 'text', text: 'INV-' },
      { kind: 'YYYY' },
      { kind: 'text', text: '-' },
      { kind: 'seq', digits: 5 },
    ]);
  });

  it.each([
    '',
    'INV-{YYYY}',
    '{seq}{seq}',
    '{seq:0}',
    '{seq:13}',
    '{seq:05}',
    '{seq:}',
    '{SEQ}',
    '{DD}-{seq}',
    '{yyyy}-{seq}',
    'INV#{seq}',
    'INV-{seq',
    '{ seq }',
    'Ä-{seq}',
    `${'X'.repeat(56)}{seq}`,
  ])('refuses %j', (text) => {
    expect(parsePattern(text)).toBeNull();
  });

  it('refuses what is not text', () => {
    expect(parsePattern(5)).toBeNull();
    expect(parsePattern(null)).toBeNull();
    expect(parsePattern(undefined)).toBeNull();
  });
});

describe.each(STORAGES)('the invalid_setting cases of patterns on %s storage', (storage) => {
  const issuesOf = (spec: Spec) => {
    const { schema, type, ids } = schemaWith(storage, spec);
    return { issues: schemaIssues(schema), path: `types.${type.id}.fields.${ids.inv}.autoNumber` };
  };

  it('a sound pattern, date field and per field (choice and reference) give no issue', () => {
    for (const per of ['choice', 'reference']) {
      expect(
        issuesOf({ inv: { pattern: 'INV-{YYYY}-{seq:5}', date: 'date', per } }).issues,
      ).toEqual([]);
    }
  });

  it.each<[string, Spec['inv']]>([
    ['a pattern parsePattern refuses', { pattern: 'INV-{DD}-{seq}' }],
    ['a pattern that is not text', { pattern: 7 as unknown as string }],
    ['a dateFieldId of a dateTime field', { pattern: '{YYYY}-{seq}', date: 'date_time' }],
    ['a dateFieldId of a text field', { pattern: '{YYYY}-{seq}', date: 'text' }],
    ['a perFieldId of a multiChoice field', { pattern: '{seq}', per: 'multi_choice' }],
    ['a perFieldId of a user field', { pattern: '{seq}', per: 'user' }],
    ['pattern with prefix', { pattern: '{seq}', prefix: 'A-' }],
    ['pattern with digits', { pattern: '{seq}', digits: 3 }],
  ])('refuses %s at the autoNumber path', (_, inv) => {
    const { issues, path } = issuesOf({ inv });
    expect(issues).toEqual([{ path, code: 'invalid_setting' }]);
  });

  it('refuses a dateFieldId or perFieldId that is no field of the type', () => {
    const { schema, type, ids } = schemaWith(storage, { inv: { pattern: '{YYYY}-{seq}' } });
    const path = `types.${type.id}.fields.${ids.inv}.autoNumber`;
    const other = schema.types.find((t) => t.id !== type.id) as RecordTypeDef;
    for (const member of ['dateFieldId', 'perFieldId'] as const) {
      for (const id of [newId(), fieldOf(other, member === 'dateFieldId' ? 'date' : 'choice')]) {
        const broken: SchemaView = {
          types: schema.types.map((t) =>
            t.id !== type.id
              ? t
              : {
                  ...t,
                  fields: t.fields.map((f) =>
                    f.id === ids.inv ? { ...f, autoNumber: { ...f.autoNumber, [member]: id } } : f,
                  ),
                },
          ),
        };
        expect(schemaIssues(broken)).toEqual([{ path, code: 'invalid_setting' }]);
      }
    }
  });

  it("T03's options without a pattern are checked as before", () => {
    expect(issuesOf({ inv: { prefix: 'INV-', digits: 4 } }).issues).toEqual([]);
  });
});

describe.each(STORAGES)('number patterns on %s storage', (storage) => {
  const tenants: TestTenant[] = [];
  const world = async () => {
    const tenant = await createTestTenant();
    tenants.push(tenant);
    const db = getTenantDb(tenant.tenantId);
    // The first write of a tenant adds its row in `hosting.tenants`, and until it commits every
    // other write of the tenant waits for it: made here, so a create below waits for the counter.
    await commitChange(db, {
      actor,
      action: 'test.numbers',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: async () => {},
      audit: () => ({}),
      events: () => [{ topic: 'test.numbers', payload: {} }],
    });
    return { tenant, db };
  };
  afterEach(async () => {
    for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
  });

  it('INV-{YYYY}-{seq:5} counts per year of the date field', async () => {
    const { tenant, db } = await world();
    const { schema, type, ids } = schemaWith(storage, {
      inv: { pattern: 'INV-{YYYY}-{seq:5}', date: 'date' },
    });
    const date = fieldOf(type, 'date');
    const store = storeOf(db, schema);
    const make = async (day: string) =>
      (await store.create(type.id, { values: { [date]: day } })).values[ids.inv];
    const first = await store.create(type.id, { values: { [date]: '2026-03-01' } });
    expect(first.values[ids.inv]).toBe('INV-2026-00001');
    expect(await make('2026-12-31')).toBe('INV-2026-00002');
    expect(await make('2027-01-02')).toBe('INV-2027-00001');
    expect(await make('2026-06-15')).toBe('INV-2026-00003');
    expect(await scopes(tenant, ids.inv)).toEqual({ '2026|': 4, '2027|': 2 });
    // The number is stored: a read gives it back.
    expect((await store.get(type.id, first.id))?.values[ids.inv]).toBe('INV-2026-00001');
  });

  it('without a date value the number is dated by the creation day in UTC', async () => {
    const { tenant, db } = await world();
    const { schema, type, ids } = schemaWith(storage, {
      inv: { pattern: '{YYYY}/{MM}-{seq:2}', date: 'date' },
    });
    const row = await storeOf(db, schema).create(type.id, { values: {} });
    const month = row.createdAt.slice(0, 7);
    expect(row.values[ids.inv]).toBe(`${month.replace('-', '/')}-01`);
    expect(await scopes(tenant, ids.inv)).toEqual({ [`${month}|`]: 2 });
  });

  it('{YY}{MM}-{seq:3} restarts each month', async () => {
    const { tenant, db } = await world();
    const { schema, type, ids } = schemaWith(storage, {
      inv: { pattern: '{YY}{MM}-{seq:3}', date: 'date' },
    });
    const date = fieldOf(type, 'date');
    const store = storeOf(db, schema);
    const make = async (day: string) =>
      (await store.create(type.id, { values: { [date]: day } })).values[ids.inv];
    expect(await make('2026-01-05')).toBe('2601-001');
    expect(await make('2026-01-31')).toBe('2601-002');
    expect(await make('2026-02-01')).toBe('2602-001');
    expect(await make('2027-01-01')).toBe('2701-001');
    expect(await make('2026-02-10')).toBe('2602-002');
    expect(await scopes(tenant, ids.inv)).toEqual({
      '2026-01|': 3,
      '2026-02|': 3,
      '2027-01|': 2,
    });
  });

  it('perFieldId on a choice counts per option; no option counts on its own', async () => {
    const { tenant, db } = await world();
    const { schema, type, ids } = schemaWith(storage, {
      inv: { pattern: 'P{YYYY}-{seq:3}', date: 'date', per: 'choice' },
    });
    const date = fieldOf(type, 'date');
    const choice = fieldOf(type, 'choice');
    const store = storeOf(db, schema);
    const make = async (option: string | null) =>
      (
        await store.create(type.id, {
          values: { [date]: '2026-05-05', ...(option ? { [choice]: option } : {}) },
        })
      ).values[ids.inv];
    expect(await make('todo')).toBe('P2026-001');
    expect(await make('done')).toBe('P2026-001');
    expect(await make('todo')).toBe('P2026-002');
    expect(await make(null)).toBe('P2026-001');
    expect(await scopes(tenant, ids.inv)).toEqual({
      '2026|todo': 3,
      '2026|done': 2,
      '2026|': 2,
    });
  });

  it('perFieldId on a reference counts per record pointed at', async () => {
    const { tenant, db } = await world();
    const { schema, type, ids } = schemaWith(storage, {
      inv: { pattern: 'C-{seq:2}', per: 'reference' },
    });
    const reference = fieldOf(type, 'reference');
    const store = storeOf(db, schema);
    // The sample reference points at the `json` sample type.
    const target = schema.types.find((t) => t.storage === 'json') as RecordTypeDef;
    const a = (await store.create(target.id, { values: {} })).id;
    const b = (await store.create(target.id, { values: {} })).id;
    const make = async (to: string) =>
      (await store.create(type.id, { values: { [reference]: to } })).values[ids.inv];
    expect(await make(a)).toBe('C-01');
    expect(await make(b)).toBe('C-01');
    expect(await make(a)).toBe('C-02');
    expect(await make(a)).toBe('C-03');
    // No period in the pattern: the scope is `|<record id>`. On json storage the two targets
    // are of the numbered type too: they point at nothing and count in `|`.
    expect(await scopes(tenant, ids.inv)).toEqual({
      [`|${a}`]: 4,
      [`|${b}`]: 2,
      ...(storage === 'json' ? { '|': 3 } : {}),
    });
  });

  it('two creates at once (two transactions) get two numbers; the second waits for the first', async () => {
    const { tenant, db } = await world();
    const { schema, type, ids } = schemaWith(storage, {
      inv: { pattern: 'INV-{YYYY}-{seq:5}', date: 'date' },
    });
    const date = fieldOf(type, 'date');
    const field = type.fields.find((f) => f.id === ids.inv) as FieldDef;
    const store = storeOf(db, schema);
    let release: (fail: boolean) => void = () => {};
    const gate = new Promise<boolean>((r) => {
      release = r;
    });
    let took: (pid: number) => void = () => {};
    const taken = new Promise<number>((r) => {
      took = r;
    });
    // A save that takes a number and holds its transaction open until released.
    const holding = () =>
      commitChange(db, {
        actor,
        action: 'test.numbers',
        object: { kind: 'test', id: newId() },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          const n = await nextPatternNumber(tx, field, {
            typeId: type.id,
            values: { [date]: '2026-04-01' },
          });
          const [me] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
          took(Number(me?.pid));
          if (await gate) throw new Error(`refused after taking ${n}`);
          return n;
        },
        audit: () => ({}),
        events: () => [{ topic: 'test.numbers', payload: {} }],
      });

    // First: the holder commits, the waiting create gets the next number.
    const first = holding();
    const holder = await taken;
    let settled = false;
    const second = store.create(type.id, { values: { [date]: '2026-09-09' } }).then((r) => {
      settled = true;
      return r;
    });
    // The create is seen waiting for the holder's lock, not given a moment to finish.
    await waitUntilBlocked(tenant, holder);
    expect(settled).toBe(false);
    release(false);
    expect(await first).toBe('INV-2026-00001');
    expect((await second).values[ids.inv]).toBe('INV-2026-00002');

    // Then many at once: no duplicate, no gap.
    const many = await Promise.all(
      Array.from({ length: 6 }, () => store.create(type.id, { values: { [date]: '2026-10-10' } })),
    );
    expect(many.map((r) => r.values[ids.inv]).sort()).toEqual(
      [3, 4, 5, 6, 7, 8].map((n) => `INV-2026-0000${n}`),
    );
  });

  it('a holder that is rolled back gives its number to the create that waited', async () => {
    const { tenant, db } = await world();
    const { schema, type, ids } = schemaWith(storage, {
      inv: { pattern: 'INV-{YYYY}-{seq:5}', date: 'date' },
    });
    const date = fieldOf(type, 'date');
    const field = type.fields.find((f) => f.id === ids.inv) as FieldDef;
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    let took: () => void = () => {};
    const taken = new Promise<void>((r) => {
      took = r;
    });
    const refused = commitChange(db, {
      actor,
      action: 'test.numbers',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        await nextPatternNumber(tx, field, { typeId: type.id, values: { [date]: '2026-04-01' } });
        took();
        await gate;
        throw new Error('refused');
      },
      audit: () => ({}),
      events: () => [{ topic: 'test.numbers', payload: {} }],
    });
    const failed = errorOf(refused);
    await taken;
    const waiting = storeOf(db, schema).create(type.id, { values: { [date]: '2026-04-02' } });
    release();
    expect(String(await failed)).toContain('refused');
    expect((await waiting).values[ids.inv]).toBe('INV-2026-00001');
    expect(await scopes(tenant, ids.inv)).toEqual({ '2026|': 2 });
  });

  it('a create refused by a rule or by validation takes no number', async () => {
    const { tenant, db } = await world();
    const { schema, type, ids } = schemaWith(storage, {
      inv: { pattern: 'INV-{YYYY}-{seq:5}', date: 'date' },
      rules: ['number <= 10'],
    });
    const date = fieldOf(type, 'date');
    const number = fieldOf(type, 'number');
    const store = storeOf(db, schema);
    const create = (values: Record<string, unknown>) =>
      store.create(type.id, { values: { [date]: '2026-07-07', ...values } as never });
    expect((await create({ [number]: 1 })).values[ids.inv]).toBe('INV-2026-00001');
    const ruled = await errorOf(create({ [number]: 11 }));
    expect(ruled).toBeInstanceOf(ValidationError);
    expect((ruled as ValidationError).issues.map((i) => i.code)).toEqual(['rule_failed']);
    const invalid = await errorOf(create({ [number]: 'many' }));
    expect(invalid).toBeInstanceOf(ValidationError);
    expect((invalid as ValidationError).issues.map((i) => i.code)).not.toContain('rule_failed');
    expect(await scopes(tenant, ids.inv)).toEqual({ '2026|': 2 });
    expect((await create({ [number]: 2 })).values[ids.inv]).toBe('INV-2026-00002');
    const { rows } = await store.list({ typeId: type.id });
    expect(rows.map((r) => r.values[ids.inv]).sort()).toEqual(['INV-2026-00001', 'INV-2026-00002']);
  });

  it("a field without a pattern keeps T03's counter beside a field with one", async () => {
    const { tenant, db } = await world();
    const { schema, type, ids } = schemaWith(storage, {
      inv: { pattern: 'INV-{YYYY}-{seq:5}', date: 'date' },
      serial: { prefix: 'S-', digits: 3 },
    });
    const date = fieldOf(type, 'date');
    const store = storeOf(db, schema);
    const a = await store.create(type.id, { values: { [date]: '2026-01-01' } });
    const b = await store.create(type.id, { values: { [date]: '2027-01-01' } });
    expect([a.values[ids.inv], a.values[ids.serial]]).toEqual(['INV-2026-00001', 'S-001']);
    expect([b.values[ids.inv], b.values[ids.serial]]).toEqual(['INV-2027-00001', 'S-002']);
    const t03 = await asOwner<{ field_id: string; next_value: string }>(
      tenant,
      `select field_id::text as field_id, next_value::text as next_value
         from tenant.record_counters`,
    );
    expect(t03.map((r) => [r.field_id, Number(r.next_value)])).toEqual([[ids.serial, 3]]);
    expect(Object.keys(await scopes(tenant, ids.serial))).toEqual([]);
  });

  it('the fill numbers records without a value by the pattern; numbered records keep theirs', async () => {
    const { tenant, db } = await world();
    const fieldIds = { inv: newId(), serial: newId() };
    const plain = schemaWith(storage, {}, fieldIds);
    const numbered = schemaWith(
      storage,
      { inv: { pattern: 'F{YY}-{seq:2}', date: 'date', per: 'choice' } },
      fieldIds,
    );
    const { type } = plain;
    const date = fieldOf(type, 'date');
    const choice = fieldOf(type, 'choice');
    const old = storeOf(db, plain.schema);
    const seeded: string[] = [];
    for (const [day, option, given] of [
      ['2025-11-01', 'todo', null],
      ['2026-02-01', 'todo', null],
      ['2025-12-01', 'todo', 'KEEP-1'],
      ['2025-12-24', 'done', null],
      ['2025-12-31', 'todo', null],
    ] as const) {
      const values = { [date]: day, [choice]: option, ...(given ? { [fieldIds.inv]: given } : {}) };
      seeded.push((await old.create(type.id, { values })).id);
    }
    expect(
      await fillNumbers({ db, schema: numbered.schema }, { fieldId: fieldIds.inv, limit: 2 }),
    ).toEqual({ handled: 2, more: true });
    expect(
      await fillNumbers({ db, schema: numbered.schema }, { fieldId: fieldIds.inv, limit: 10 }),
    ).toEqual({ handled: 2, more: false });
    const store = storeOf(db, numbered.schema);
    const values = await Promise.all(
      seeded.map(async (id) => (await store.get(type.id, id))?.values[fieldIds.inv]),
    );
    // Oldest first: the 2025 `todo` records count 1, 2; `done` has its own counter; the record
    // that had a number keeps it.
    expect(values).toEqual(['F25-01', 'F26-01', 'KEEP-1', 'F25-01', 'F25-02']);
    expect(await scopes(tenant, fieldIds.inv)).toEqual({
      '2025|todo': 3,
      '2025|done': 2,
      '2026|todo': 2,
    });
    // A new record continues the counters of the fill.
    const next = await store.create(type.id, {
      values: { [date]: '2025-06-06', [choice]: 'todo' },
    });
    expect(next.values[fieldIds.inv]).toBe('F25-03');
  });
});
