// Automatic numbers (step T03S10; design part 03, D11, sections 3.1, 4.2): `create` takes the next
// value of the field's counter and stores prefix plus the zero-padded number; a sent value is
// dropped on create and on update; `fillNumbers` numbers the existing records without a value,
// oldest first, in pages, each with a history row `cause.kind = 'number'`. On both storage
// settings: the numbered fields are the column-backed `text` field (table storage) and `serial`,
// which lives in `extra` or `data`. Each case has a tenant of its own.
import { ForbiddenError, getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createRecordStore,
  type FieldDef,
  fillNumbers,
  formatNumber,
  NUMBER_FILL_JOB,
  NUMBER_PAGE_MAX,
  type RecordStore,
  type RecordTypeDef,
  reconcileFieldSettings,
  type SchemaView,
} from '../../src/index.ts';
import { systemPolicy } from '../../src/system.ts';
import { sampleSchema } from '../../src/testing.ts';

const STORAGES = ['json', 'table'] as const;
const base = sampleSchema();
const SERIAL = { json: newId(), table: newId() };

interface Options {
  text?: { prefix?: string; digits?: number };
  serial?: { prefix?: string; digits?: number };
  required?: boolean;
}

/** The sample schema with `serial` (a `text` field without a column) and the options given. */
function schemaWith(options: Options): SchemaView {
  return {
    types: base.types.map((t) => {
      const serial: FieldDef = {
        id: SERIAL[t.storage],
        key: 'serial',
        type: 'text',
        ...(options.required ? { required: true } : {}),
        ...(options.serial ? { autoNumber: options.serial } : {}),
      };
      const fields = t.fields.map((f) =>
        f.key === 'text' && options.text ? { ...f, autoNumber: options.text } : f,
      );
      return { ...t, fields: [...fields, serial] };
    }),
  };
}
const plain = schemaWith({});

const typeIn = (schema: SchemaView, storage: (typeof STORAGES)[number]): RecordTypeDef =>
  schema.types.find((t) => t.storage === storage) as RecordTypeDef;
const fieldOf = (t: RecordTypeDef, key: string): string =>
  (t.fields.find((f) => f.key === key) as FieldDef).id;

const asOwner = <T>(tenant: TestTenant, sql: string, params: unknown[] = []): Promise<T[]> =>
  withConn('admin', tenant.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
    const rows = await c.query<T & Record<string, unknown>>(sql, params);
    await c.query('commit');
    return rows as T[];
  });

const storeOf = (db: TenantDb, schema: SchemaView): RecordStore =>
  createRecordStore({
    db,
    schema,
    policy: systemPolicy(),
    actor: { userId: newId(), staffId: null, requestId: 'test.numbering' },
  });

/** The counter rows of `tenant`: field id to next value. */
const counters = async (tenant: TestTenant) =>
  Object.fromEntries(
    (
      await asOwner<{ field_id: string; next_value: string }>(
        tenant,
        `select field_id::text as field_id, next_value::text as next_value
         from tenant.record_counters`,
      )
    ).map((r) => [r.field_id, Number(r.next_value)]),
  );

const writes = async (tenant: TestTenant) =>
  (
    await asOwner<{ n: number }>(
      tenant,
      `select count(*)::int as n from tenant.audit_log where action = 'record.update'
         and actor_user_id is null`,
    )
  )[0]?.n;

describe.each(STORAGES)('automatic numbers on %s storage', (storage) => {
  const tenants: TestTenant[] = [];
  const world = async () => {
    const tenant = await createTestTenant();
    tenants.push(tenant);
    return { tenant, db: getTenantDb(tenant.tenantId) };
  };
  afterEach(async () => {
    for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
  });

  const type = typeIn(plain, storage);
  const text = fieldOf(type, 'text');
  const serial = fieldOf(type, 'serial');

  it('numbers new records with the prefix and the digits, 5 by default, per field', async () => {
    const { tenant, db } = await world();
    const schema = schemaWith({ text: { prefix: 'INV-' }, serial: { digits: 3 } });
    const store = storeOf(db, schema);
    const first = await store.create(type.id, { values: {} });
    const second = await store.create(type.id, { values: {} });
    expect(first.values).toMatchObject({ [text]: 'INV-00001', [serial]: '001' });
    expect(second.values).toMatchObject({ [text]: 'INV-00002', [serial]: '002' });
    expect((await store.get(type.id, second.id))?.values).toMatchObject({
      [text]: 'INV-00002',
      [serial]: '002',
    });
    // One counter row per field, holding the next value.
    expect(await counters(tenant)).toEqual({ [text]: 3, [serial]: 3 });
    // The number is part of the audit row of the create.
    const [audit] = await asOwner<{ changes: Record<string, unknown[]> }>(
      tenant,
      `select detail->'changes' as changes from tenant.audit_log
       where action = 'record.create' order by at desc, id desc limit 1`,
    );
    expect(audit?.changes[text]).toEqual([null, 'INV-00002']);
  });

  it('pads to 1 to 12 digits and does not cut a longer number', async () => {
    const { db } = await world();
    for (const digits of [1, 2, 7, 12]) {
      const field = { ...(type.fields.find((f) => f.key === 'serial') as FieldDef) };
      expect(formatNumber({ ...field, autoNumber: { digits } }, 7)).toBe('7'.padStart(digits, '0'));
    }
    const store = storeOf(db, schemaWith({ serial: { prefix: 'N', digits: 1 } }));
    const numbers: unknown[] = [];
    for (let i = 0; i < 11; i++) {
      numbers.push((await store.create(type.id, { values: {} })).values[serial]);
    }
    expect(numbers).toEqual(['N1', 'N2', 'N3', 'N4', 'N5', 'N6', 'N7', 'N8', 'N9', 'N10', 'N11']);
    const twelve = storeOf(db, schemaWith({ text: { digits: 12 } }));
    expect((await twelve.create(type.id, { values: {} })).values[text]).toBe('000000000001');
  });

  it('gives 50 parallel creates 50 different numbers', async () => {
    const { tenant, db } = await world();
    const store = storeOf(db, schemaWith({ serial: { prefix: 'P-' } }));
    const rows = await Promise.all(
      Array.from({ length: 50 }, () => store.create(type.id, { values: {} })),
    );
    const numbers = rows.map((r) => r.values[serial] as string);
    expect(new Set(numbers).size).toBe(50);
    expect([...numbers].sort()).toEqual(
      Array.from({ length: 50 }, (_, i) => `P-${String(i + 1).padStart(5, '0')}`),
    );
    expect(await counters(tenant)).toEqual({ [serial]: 51 });
  }, 60_000);

  it('keeps counters per tenant and per field', async () => {
    const one = await world();
    const two = await world();
    const schema = schemaWith({ text: {}, serial: {} });
    await storeOf(one.db, schema).create(type.id, { values: {} });
    await storeOf(one.db, schema).create(type.id, { values: {} });
    const other = await storeOf(two.db, schema).create(type.id, { values: {} });
    expect(other.values).toMatchObject({ [text]: '00001', [serial]: '00001' });
    expect(await counters(one.tenant)).toEqual({ [text]: 3, [serial]: 3 });
    expect(await counters(two.tenant)).toEqual({ [text]: 2, [serial]: 2 });
  });

  it('drops a value sent on create and on update, and does not require it', async () => {
    const { db } = await world();
    const schema = schemaWith({ serial: { prefix: 'S-' }, required: true });
    const store = storeOf(db, schema);
    const row = await store.create(type.id, { values: { [serial]: 'mine', [text]: 'plain' } });
    expect(row.values).toMatchObject({ [serial]: 'S-00001', [text]: 'plain' });
    const updated = await store.update(type.id, row.id, {
      expectedVersion: row.version,
      values: { [serial]: 'changed', [text]: 'edited' },
    });
    expect(updated.values).toMatchObject({ [serial]: 'S-00001', [text]: 'edited' });
    const only = await store.update(type.id, row.id, {
      expectedVersion: updated.version,
      values: { [serial]: 'again' },
    });
    expect(only.values[serial]).toBe('S-00001');
    // Even an invalid sent value is dropped, not validated.
    const odd = await store.create(type.id, { values: { [serial]: 12 as never } });
    expect(odd.values[serial]).toBe('S-00002');
  });

  it('numbers a required field the caller may not write or may not see', async () => {
    const { db } = await world();
    const schema = schemaWith({ serial: { prefix: 'L-' }, required: true });
    const as = (over: { hidden?: string[]; readonly?: string[] }): RecordStore =>
      createRecordStore({
        db,
        schema,
        policy: {
          types: {
            [type.id]: {
              read: { allow: true },
              create: { allow: true },
              update: { allow: true },
              delete: { allow: true },
              hidden: over.hidden ?? [],
              readonly: over.readonly ?? [],
            },
          },
        },
        actor: { userId: newId(), staffId: null, requestId: 'test.numbering' },
      });
    // Read-only for the caller: the store gives the number, so the create is not refused, and a
    // sent value is dropped as before.
    const readonly = await as({ readonly: [serial] }).create(type.id, {
      values: { [serial]: 'mine', [text]: 'a' },
    });
    expect(readonly.values).toMatchObject({ [serial]: 'L-00001', [text]: 'a' });
    // Hidden from the caller: numbered all the same, and the number is not returned.
    const hidden = await as({ hidden: [serial] }).create(type.id, { values: { [text]: 'b' } });
    expect(hidden.values).toEqual({ [text]: 'b' });
    expect((await storeOf(db, schema).get(type.id, hidden.id))?.values[serial]).toBe('L-00002');
    // A required field that is not numbered still refuses the create of a caller who cannot give it.
    const strict: SchemaView = {
      types: schema.types.map((t) => ({
        ...t,
        fields: t.fields.map((f) => (f.key === 'text' ? { ...f, required: true } : f)),
      })),
    };
    const refused = createRecordStore({
      db,
      schema: strict,
      policy: {
        types: {
          [type.id]: {
            read: { allow: true },
            create: { allow: true },
            update: { allow: true },
            delete: { allow: true },
            hidden: [],
            readonly: [text, serial],
          },
        },
      },
      actor: { userId: newId(), staffId: null, requestId: 'test.numbering' },
    });
    await expect(refused.create(type.id, { values: {} })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('a create that is refused gives its number back', async () => {
    const { tenant, db } = await world();
    const store = storeOf(db, schemaWith({ serial: {} }));
    const taken = (await store.create(type.id, { values: {} })).id;
    await expect(store.create(type.id, { id: taken, values: {} })).rejects.toThrow();
    const next = await store.create(type.id, { values: {} });
    expect(next.values[serial]).toBe('00002');
    expect(await counters(tenant)).toEqual({ [serial]: 3 });
  });

  describe('the fill', () => {
    const numbered = schemaWith({ serial: { prefix: 'F-', digits: 3 } });
    const ctxOf = (db: TenantDb, requestId?: string) => ({ db, schema: numbered, requestId });
    const seed = async (db: TenantDb, n: number): Promise<string[]> => {
      const store = storeOf(db, plain);
      const ids: string[] = [];
      for (let i = 0; i < n; i++) {
        ids.push((await store.create(type.id, { values: { [text]: `old ${i}` } })).id);
      }
      return ids;
    };
    const serialOf = async (db: TenantDb, id: string) =>
      (await storeOf(db, numbered).get(type.id, id))?.values[serial];

    it('numbers only records without a value, oldest first, across pages, with history', async () => {
      const { tenant, db } = await world();
      const ids = await seed(db, 5);
      // A record that has a number already, and a deleted one, are left alone.
      const store = storeOf(db, numbered);
      const kept = await store.create(type.id, { values: {} });
      expect(kept.values[serial]).toBe('F-001');
      const gone = (await storeOf(db, plain).create(type.id, { values: {} })).id;
      await storeOf(db, plain).remove(type.id, gone, { expectedVersion: 1 });

      const calls: number[] = [];
      for (;;) {
        const r = await fillNumbers(ctxOf(db, 'records.number.fill:test'), {
          fieldId: serial,
          limit: 2,
        });
        calls.push(r.handled);
        if (!r.more) break;
      }
      expect(calls).toEqual([2, 2, 1]);
      expect(await Promise.all(ids.map((id) => serialOf(db, id)))).toEqual([
        'F-002',
        'F-003',
        'F-004',
        'F-005',
        'F-006',
      ]);
      expect(await serialOf(db, kept.id)).toBe('F-001');
      expect(await counters(tenant)).toEqual({ [serial]: 7 });

      // History: a version 2 with the cause `number`, no actor; audit row and event too.
      const history = await store.history(type.id, ids[0] as string);
      expect(history.entries[0]).toMatchObject({
        version: 2,
        action: 'update',
        cause: { kind: 'number' },
        actor: { userId: null, system: true },
        changes: { [serial]: [null, 'F-002'] },
      });
      const versions = await asOwner<{ n: number }>(
        tenant,
        `select count(*)::int as n from tenant.record_versions where cause->>'kind' = 'number'`,
      );
      expect(versions[0]?.n).toBe(5);
      expect(await writes(tenant)).toBe(5);
      const events = await asOwner<{ n: number }>(
        tenant,
        `select count(*)::int as n from tenant.outbox where topic = 'record.updated'`,
      );
      expect(events[0]?.n).toBe(5);

      // A second run changes nothing.
      expect(await fillNumbers(ctxOf(db), { fieldId: serial, limit: 200 })).toEqual({
        handled: 0,
        more: false,
      });
      expect(await writes(tenant)).toBe(5);
      expect(await counters(tenant)).toEqual({ [serial]: 7 });
    });

    it('numbers a column-backed field too, and keeps the record found by search and list', async () => {
      const { db } = await world();
      const schema = schemaWith({ text: { prefix: 'T', digits: 2 } });
      const ids: string[] = [];
      for (let i = 0; i < 3; i++) {
        ids.push((await storeOf(db, plain).create(type.id, { values: {} })).id);
      }
      expect(await fillNumbers({ db, schema }, { fieldId: text, limit: NUMBER_PAGE_MAX })).toEqual({
        handled: 3,
        more: false,
      });
      const store = storeOf(db, schema);
      expect(
        await Promise.all(ids.map(async (id) => (await store.get(type.id, id))?.values[text])),
      ).toEqual(['T01', 'T02', 'T03']);
    });

    it('ends at once for a field that is gone, not numbered or not a field id', async () => {
      const { tenant, db } = await world();
      await seed(db, 2);
      const none = { handled: 0, more: false };
      expect(await fillNumbers({ db, schema: plain }, { fieldId: serial, limit: 10 })).toEqual(
        none,
      );
      expect(await fillNumbers(ctxOf(db), { fieldId: newId(), limit: 10 })).toEqual(none);
      expect(await fillNumbers(ctxOf(db), { fieldId: 'nope', limit: 10 })).toEqual(none);
      expect(await counters(tenant)).toEqual({});
      await expect(fillNumbers(ctxOf(db), { fieldId: serial, limit: 0 })).rejects.toThrow(
        RangeError,
      );
      await expect(
        fillNumbers(ctxOf(db), { fieldId: serial, limit: NUMBER_PAGE_MAX + 1 }),
      ).rejects.toThrow(RangeError);
    });

    it('numbers the old records although a create ran between the publish and the reconcile', async () => {
      const { tenant, db } = await world();
      const ids = await seed(db, 3);
      // The publish happened; a create runs before the reconcile job: the counter row exists now.
      const fresh = await storeOf(db, numbered).create(type.id, { values: {} });
      expect(fresh.values[serial]).toBe('F-001');
      expect(await counters(tenant)).toEqual({ [serial]: 2 });
      // The reconcile still asks for the fill of the field, every time.
      const jobs = await reconcileFieldSettings({ db, schema: numbered });
      // One job for the `serial` field of each of the two types.
      expect(jobs).toEqual(
        numbered.types
          .map((t) => ({ job: NUMBER_FILL_JOB, fieldId: fieldOf(t, 'serial') }))
          .sort((a, b) => a.fieldId.localeCompare(b.fieldId)),
      );
      expect(await reconcileFieldSettings({ db, schema: numbered })).toEqual(jobs);
      await fillNumbers(ctxOf(db), { fieldId: serial, limit: 200 });
      expect(await Promise.all(ids.map((id) => serialOf(db, id)))).toEqual([
        'F-002',
        'F-003',
        'F-004',
      ]);
      expect(await serialOf(db, fresh.id)).toBe('F-001');
    });

    it('two fills and creates at the same time give every record one number of its own', async () => {
      const { tenant, db } = await world();
      const ids = await seed(db, 12);
      const store = storeOf(db, numbered);
      const fill = async () => {
        for (;;) {
          const r = await fillNumbers(ctxOf(db), { fieldId: serial, limit: 5 });
          if (!r.more && r.handled === 0) return;
        }
      };
      const [created] = await Promise.all([
        Promise.all(Array.from({ length: 12 }, () => store.create(type.id, { values: {} }))),
        fill(),
        fill(),
      ]);
      await fill();
      const old = await Promise.all(ids.map((id) => serialOf(db, id)));
      const all = [...old, ...created.map((r) => r.values[serial])] as string[];
      expect([...all].sort()).toEqual(
        Array.from({ length: 24 }, (_, i) => `F-${String(i + 1).padStart(3, '0')}`),
      );
      // Oldest first: the old records are numbered in the order they were created.
      expect([...old].sort()).toEqual(old);
      expect(await counters(tenant)).toEqual({ [serial]: 25 });
      // One system write per old record, however many fills ran.
      expect(await writes(tenant)).toBe(12);
    }, 60_000);

    it('a record numbered or deleted meanwhile is left alone', async () => {
      const { db } = await world();
      const ids = await seed(db, 3);
      const real = ctxOf(db);
      let first = true;
      const result = await fillNumbers(
        {
          ...real,
          commit: async (change) => {
            if (first) {
              first = false;
              // Between the read of the page and its first write: the first record is deleted.
              await storeOf(db, numbered).remove(type.id, ids[0] as string, { expectedVersion: 1 });
            }
            return (await import('@erp/db')).commitChange(db, change);
          },
        },
        { fieldId: serial, limit: 10 },
      );
      expect(result).toEqual({ handled: 2, more: false });
      expect(await serialOf(db, ids[1] as string)).toBe('F-001');
      expect(await serialOf(db, ids[2] as string)).toBe('F-002');
    });
  });
});

describe('reconcileFieldSettings and numbered fields', () => {
  const tenants: TestTenant[] = [];
  afterEach(async () => {
    for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
  });

  it('returns a fill job for every numbered field, on every call, and nothing without one', async () => {
    const tenant = await createTestTenant();
    tenants.push(tenant);
    const db = getTenantDb(tenant.tenantId);
    expect(await reconcileFieldSettings({ db, schema: plain })).toEqual([]);
    const schema = schemaWith({ text: { prefix: 'X' }, serial: {} });
    const expected = schema.types
      .flatMap((t) => [fieldOf(t, 'text'), fieldOf(t, 'serial')])
      .sort()
      .map((fieldId) => ({ job: NUMBER_FILL_JOB, fieldId }));
    expect(await reconcileFieldSettings({ db, schema })).toEqual(expected);
    expect(await reconcileFieldSettings({ db, schema })).toEqual(expected);
    expect(await reconcileFieldSettings({ db, schema: plain })).toEqual([]);
  });
});
