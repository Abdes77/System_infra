// A typed table registered `history: false` (step T16CS01a; records.md §1.5, §6.13): its rows are
// written once and never changed. No write adds a history row, `history` returns no entry, and no
// background write (stored formulas, delete rules, index fill) locks or changes a row: the app
// roles hold no `UPDATE` on such a table, so even a lock would be refused. The registry is frozen
// and read at load, so its sample entry is replaced for this file alone: `rt_sample` is that table
// here, the `json` type beside it and the invoice tables are as ever.
import type { Change, TenantDb, TenantWriteTx, TestTenant } from '@erp/db';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TypedTableDef } from '../../src/model/typed-tables.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

vi.mock('../../src/model/typed-tables/sample.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/model/typed-tables/sample.ts')>();
  return {
    SAMPLE_TABLES: real.SAMPLE_TABLES.map((t): TypedTableDef => ({ ...t, history: false })),
  };
});

/** The text of every statement a change sent on its transaction. */
const sent = vi.hoisted(() => [] as string[]);
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const recording = (tx: TenantWriteTx): TenantWriteTx => ({
    tenantId: tx.tenantId,
    storage: tx.storage,
    query: ((text: string, params?: unknown[]) => {
      sent.push(text);
      return tx.query(text, params as never);
    }) as TenantWriteTx['query'],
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

import { commitChange } from '@erp/db';
import {
  type AccessPolicy,
  commandIdOf,
  createRecordStore,
  ensureRecordIndexFields,
  type FieldDef,
  fillRecordIndex,
  NotFoundError,
  type RecordTypeDef,
  recalcComputed,
  reconcileComputed,
  type SchemaView,
  typesWrittenByOthers,
  versionActorOf,
  writeComputed,
} from '../../src/index.ts';
import { schemaIssues, TYPED_TABLES, typedTable } from '../../src/model/index.ts';
import { afterSaveMany } from '../../src/store/after-write.ts';
import { systemPolicy } from '../../src/system.ts';
import { sampleSchema, testIndexTable, testRecordTable } from '../../src/testing.ts';
import {
  asOwner,
  byId,
  drainRules,
  fieldOf,
  ruleSchema,
  STORAGES,
  storedRow,
  typeIn,
} from '../links/delete-rules-fixture.ts';
import { eq, errorOf, NONE, rule } from '../via/support.ts';
import { byId as documentValues, documentWorld } from './support.ts';

const [ME, OTHER] = [newId(), newId()];
const tenants: TestTenant[] = [];
let tenant: TestTenant;
let db: TenantDb;
beforeEach(async () => {
  tenant = await createTestTenant();
  tenants.push(tenant);
  db = getTenantDb(tenant.tenantId);
  sent.length = 0;
});
afterEach(async () => {
  for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
});

const storeOf = (
  schema: SchemaView,
  policy: AccessPolicy = systemPolicy(),
  userId: string | null = ME,
) =>
  createRecordStore({
    db,
    schema,
    policy,
    actor: { userId, staffId: null, requestId: 'test.no-history' },
  });
const versionsOf = (id: string) =>
  asOwner<{ action: string }>(
    tenant,
    'select action from tenant.record_versions where record_id = $1::uuid order by version',
    [id],
  );
/** The whole row of a record of the table type. */
const rowOf = async (id: string) =>
  (
    await asOwner<{ row: Record<string, unknown> }>(
      tenant,
      'select to_jsonb(r) as row from tenant.rt_sample r where id = $1::uuid',
      [id],
    )
  )[0]?.row;
/** The statements since `sent` was emptied that lock rows of `table` or change one. */
const touching = (table: string) =>
  sent.filter(
    (text) =>
      (text.includes(table) && /\bfor (no key )?(update|share)\b/.test(text)) ||
      text.trimStart().startsWith(`update ${table}`),
  );
const ENTRIES = 'tenant."rt_sample"';

describe('the registry', () => {
  it('no history: only the replaced entry and the stock ledger say so, and two entries name keys', () => {
    expect(typedTable('rt_sample')?.history).toBe(false);
    const keys: Record<string, TypedTableDef['keys']> = {
      rt_stock_entry: [],
      rt_stock_balance: [['warehouse_id', 'product_id']],
    };
    for (const t of TYPED_TABLES) {
      const none = ['rt_sample', 'rt_stock_entry'].includes(t.table);
      expect(t.history, t.table).toBe(none ? false : undefined);
      expect(t.keys, t.table).toEqual(keys[t.table]);
    }
  });
});

describe('writes and reads of the store', () => {
  it('no history: create and remove leave no history row; a json type beside it keeps its rows', async () => {
    const schema = ruleSchema();
    const store = storeOf(schema);
    const kept = { json: ['create', 'delete'], table: [] };
    for (const storage of STORAGES) {
      const type = typeIn(schema, storage);
      const { id } = await store.create(type.id, { values: byId(type, { text: 'One' }) });
      expect((await versionsOf(id)).map((v) => v.action)).toEqual(kept[storage].slice(0, 1));
      const { entries, nextCursor } = await store.history(type.id, id);
      expect(entries.map((e) => e.action)).toEqual(kept[storage].slice(0, 1));
      expect(nextCursor).toBeUndefined();
      // The readers of one version find what the history holds, nothing here.
      const actor = await versionActorOf(db, type.id, id, 1);
      expect(actor).toEqual(storage === 'json' ? { userId: ME, staffId: null } : null);
      expect(await commandIdOf(db, type.id, id, 1)).toBeNull();

      await store.remove(type.id, id, { expectedVersion: 1 });
      expect((await versionsOf(id)).map((v) => v.action)).toEqual(kept[storage]);
      expect(await storedRow(tenant, type, id)).toMatchObject({ deleted: true, version: 2 });
      expect(await errorOf(() => store.history(type.id, id))).toBeInstanceOf(NotFoundError);
    }
    // The audit log keeps both writes of both records: it is no part of the history.
    const [audit] = await asOwner<{ n: number }>(
      tenant,
      `select count(*)::int as n from (
         select action, object_kind from tenant.audit_log union all
         select action, object_kind from tenant.audit_log_v2) a
        where object_kind = 'record' and action in ('record.create', 'record.delete')`,
    );
    expect(audit?.n).toBe(4);
  });

  it('no history: the empty answer is for a readable record only, and checks its options', async () => {
    const schema = ruleSchema();
    const type = typeIn(schema, 'table');
    const make = async (text: string) =>
      (await storeOf(schema).create(type.id, { values: byId(type, { text }) })).id;
    const [open, closed] = [await make('open'), await make('closed')];
    const text = fieldOf(type, 'text');
    const reader = storeOf(schema, {
      types: { [type.id]: rule({ read: { allow: true, when: eq(text, 'open') } }) },
    });
    // One row of a time before the table was registered so is no entry either.
    await asOwner(
      tenant,
      `insert into tenant.record_versions (tenant_id, type_id, record_id, version, action, changes)
       values ($1::uuid, $2::uuid, $3::uuid, 1, 'create', '{}')`,
      [tenant.tenantId, type.id, open],
    );
    expect(await reader.history(type.id, open)).toEqual({ entries: [] });
    const nobody = storeOf(schema, { types: { [type.id]: rule({ read: NONE }) } });
    for (const refused of [
      () => reader.history(type.id, closed),
      () => reader.history(type.id, newId()),
      () => reader.history(newId(), open),
      () => nobody.history(type.id, open),
    ]) {
      expect(await errorOf(refused)).toBeInstanceOf(NotFoundError);
    }
    expect(await errorOf(() => reader.history(type.id, open, { limit: 0 }))).toMatchObject({
      issues: [{ path: 'limit', code: 'out_of_range' }],
    });
    expect(await errorOf(() => reader.history(type.id, open, { cursor: 'x' }))).toMatchObject({
      issues: [{ path: 'cursor', code: 'invalid_cursor' }],
    });
  });

  it('no history: the steps after a write of several rows leave none; a json type gets a row each', async () => {
    const schema = ruleSchema();
    const kept = { json: ['create', 'update'], table: [] };
    for (const storage of STORAGES) {
      const type = typeIn(schema, storage);
      const values = byId(type, { text: 'One' });
      const ids: string[] = [];
      for (let i = 0; i < 2; i += 1) {
        ids.push((await storeOf(schema).create(type.id, { values })).id);
      }
      await commitChange(db, {
        actor: { userId: null, staffId: null, requestId: 'test.no-history' },
        action: 'test.several',
        object: { kind: 'test', id: newId() },
        authorize: async () => {},
        validate: async () => {},
        apply: (tx) =>
          afterSaveMany(
            tx,
            type,
            ids.map((id) => ({
              id,
              raw: { vals: values },
              changes: {},
              version: { typeId: type.id, recordId: id, version: 2, action: 'update', changes: {} },
            })),
          ),
        audit: () => ({}),
        events: () => [{ topic: 'test.several', payload: {} }],
      });
      for (const id of ids) {
        expect((await versionsOf(id)).map((v) => v.action)).toEqual(kept[storage]);
      }
    }
  });

  it('no history: an invoice, whose table says nothing, keeps its history', async () => {
    const w = await documentWorld(tenants);
    const draft = await w.draft();
    await w.addLine(draft);
    expect((await w.everything(w.invoice, draft)).history).toMatchObject([{ action: 'create' }]);
    expect((await w.store.history(w.invoice.id, draft)).entries).toHaveLength(1);
  });
});

describe('no background write locks or changes a row', () => {
  const DOUBLE = { json: newId(), table: newId() };
  /** `ruleSchema` with a formula over the record's own values on both types. */
  const doubled = (): SchemaView => ({
    types: ruleSchema().types.map((t) => {
      const computed = { formula: 'number * 2' };
      const field: FieldDef = { id: DOUBLE[t.storage], key: 'double', type: 'number', computed };
      return { ...t, fields: [...t.fields, field] };
    }),
  });

  it('no history: a stored formula over other records is refused; computed when read it is sound', () => {
    const made = (storage: 'json' | 'table', stored: boolean) => {
      const schema = sampleSchema();
      const type = typeIn(schema, storage);
      for (const f of type.fields) if (f.key === 'reference') f.indexed = true;
      const computed = { formula: 'reference.text', ...(stored ? { stored } : {}) };
      type.fields.push({ id: DOUBLE[storage], key: 'theirs', type: 'text', computed });
      return schemaIssues(schema).map((i) => `${i.path} ${i.code}`);
    };
    const at = `types.${typeIn(sampleSchema(), 'table').id}.fields.${DOUBLE.table}`;
    expect(made('table', true)).toEqual([`${at}.computed invalid_setting`]);
    expect(made('table', false)).toEqual([]);
    expect(made('json', true)).toEqual([]);
  });

  it('no history: a formula published later becomes ready and leaves the rows as they were made', async () => {
    const before = ruleSchema();
    const after = doubled();
    const ids = { json: '', table: '' };
    for (const storage of STORAGES) {
      const type = typeIn(before, storage);
      ids[storage] = (
        await storeOf(before).create(type.id, { values: byId(type, { number: 4 }) })
      ).id;
    }
    const row = await rowOf(ids.table);
    await reconcileComputed({ db, schema: after });
    sent.length = 0;
    for (const storage of STORAGES) {
      const typeId = typeIn(after, storage).id;
      let slices = 0;
      while ((await recalcComputed({ db, schema: after }, { typeId, limit: 1 })).more) {
        slices += 1;
        expect(slices).toBeLessThan(5);
      }
    }
    const states = await asOwner<{ field_id: string; state: string }>(
      tenant,
      'select field_id::text as field_id, state from tenant.computed_fields',
    );
    expect(new Map(states.map((s) => [s.field_id, s.state]))).toEqual(
      new Map([
        [DOUBLE.json, 'ready'],
        [DOUBLE.table, 'ready'],
      ]),
    );
    expect(await rowOf(ids.table)).toEqual(row);
    expect(touching(ENTRIES)).toEqual([]);
    // The json type beside it is locked and written as ever.
    expect(touching(testRecordTable()).length).toBeGreaterThan(0);
    const json = await storeOf(after).get(typeIn(after, 'json').id, ids.json);
    expect(json?.values[DOUBLE.json]).toBe(8);

    // A row made from now on has its value from the start.
    const type = typeIn(after, 'table');
    const made = await storeOf(after).create(type.id, { values: byId(type, { number: 5 }) });
    expect(made.values[DOUBLE.table]).toBe(10);
    // A direct call writes nothing either, and sends nothing.
    sent.length = 0;
    const written = await commitChange(db, {
      actor: { userId: null, staffId: null, requestId: 'test.no-history' },
      action: 'test.computed',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => writeComputed(tx, type, [{ id: made.id, values: { [DOUBLE.table]: 99 } }]),
      audit: () => ({}),
      events: () => [{ topic: 'test.computed', payload: {} }],
    });
    expect(written).toEqual([]);
    expect(sent).toEqual([]);
  });

  it('no history: the delete rules leave the rows that name the deleted record', async () => {
    const schema = ruleSchema();
    const store = storeOf(schema);
    const [json, table] = [typeIn(schema, 'json'), typeIn(schema, 'table')];
    const gone = (await store.create(json.id, { values: {} })).id;
    const naming = (type: RecordTypeDef, key: string) =>
      store.create(type.id, { values: byId(type, { [key]: gone }) }).then((r) => r.id);
    const kept = [await naming(table, 'reference'), await naming(table, 'owner')];
    const [cleared, deleted] = [await naming(json, 'reference'), await naming(json, 'owner')];
    const rows = await Promise.all(kept.map(rowOf));
    await store.remove(json.id, gone, { expectedVersion: 1 });
    sent.length = 0;
    const done = await drainRules(db, schema, { typeId: json.id, id: gone }, { limit: 1 });
    // Only the two json records are handled: the others never fill a page.
    expect(done).toMatchObject({ handled: 2, deleted: [deleted] });
    expect(await Promise.all(kept.map(rowOf))).toEqual(rows);
    expect(touching(ENTRIES)).toEqual([]);
    expect(await storedRow(tenant, json, cleared)).toMatchObject({ deleted: false, version: 2 });
    for (const id of kept) expect(await versionsOf(id)).toEqual([]);
  });

  it('no history: the index fill reads the rows without a lock', async () => {
    const plain = ruleSchema();
    const indexed: SchemaView = {
      types: plain.types.map((t) => ({
        ...t,
        fields: t.fields.map((f) => (f.key === 'number' ? { ...f, indexed: true } : f)),
      })),
    };
    for (const storage of STORAGES) {
      const type = typeIn(plain, storage);
      await storeOf(plain).create(type.id, { values: byId(type, { number: 7 }) });
    }
    await ensureRecordIndexFields(db, indexed);
    sent.length = 0;
    const unlimited = { remainingMs: () => Number.POSITIVE_INFINITY, expired: () => false };
    const later = () => new Date(Date.now() + 61_000);
    expect(await fillRecordIndex(db, indexed, unlimited, { now: later })).toMatchObject({
      done: true,
    });
    expect(touching(ENTRIES)).toEqual([]);
    expect(touching(testRecordTable()).length).toBeGreaterThan(0);
    const type = typeIn(plain, 'table');
    const entries = await asOwner<{ n: string }>(
      tenant,
      `select v_num::text as n from ${testIndexTable()}
        where type_id = $1::uuid and field_id = $2::uuid`,
      [type.id, fieldOf(type, 'number')],
    );
    expect(entries.map((e) => Number(e.n))).toEqual([7]);
  });
});

describe('typesWrittenByOthers', () => {
  const asked = (of: TenantDb, types: RecordTypeDef[], userId: string) =>
    of.read((tx) =>
      typesWrittenByOthers(
        tx,
        types.map((t) => t.id),
        userId,
      ),
    );

  it('no history: names the type when somebody else made a row, not when only the user did', async () => {
    const schema = ruleSchema();
    const table = typeIn(schema, 'table');
    // A second type on the table, without a row until the end.
    const second: RecordTypeDef = { id: newId(), key: 'second', storage: 'table', fields: [] };
    second.table = table.table as string;
    const both: SchemaView = { types: [...schema.types, second] };
    const named = (userId: string) => asked(db, [table, second], userId);
    const make = (userId: string | null, type = table) =>
      storeOf(both, systemPolicy(), userId).create(type.id, { values: {} });
    expect(await named(ME)).toEqual([]);
    await make(ME);
    expect(await named(ME)).toEqual([]);
    expect(await named(OTHER)).toEqual([table.id]);

    // Another tenant's row does not count.
    const elsewhere = await createTestTenant();
    tenants.push(elsewhere);
    expect(await asked(getTenantDb(elsewhere.tenantId), [table], OTHER)).toEqual([]);

    // A row of somebody else counts, a deleted one too.
    const theirs = await make(OTHER);
    await storeOf(both).remove(table.id, theirs.id, { expectedVersion: 1 });
    expect(await named(ME)).toEqual([table.id]);
    // So does one that nobody made.
    await make(null, second);
    expect(await named(ME)).toEqual([table.id, second.id].sort());
    expect(await asked(db, [], ME)).toEqual([]);
  });

  it('no history: a type on another table is judged by its history as ever', async () => {
    const w = await documentWorld(tenants);
    const draft = await w.draft();
    const maker = (await w.store.get(w.invoice.id, draft))?.createdBy as string;
    const types = [w.company, w.invoice, w.line];
    expect(await asked(w.db, types, maker)).toEqual([]);
    expect(await asked(w.db, types, OTHER)).toEqual([w.company.id, w.invoice.id].sort());
    // Somebody else changes the user's invoice: its creator is no answer for this table.
    await createRecordStore({
      db: w.db,
      schema: w.schema,
      policy: systemPolicy(),
      actor: { userId: OTHER, staffId: null, requestId: 'test.no-history' },
    }).update(w.invoice.id, draft, {
      expectedVersion: 1,
      values: documentValues(w.invoice, { note: 'Changed' }),
    });
    expect(await asked(w.db, types, maker)).toEqual([w.invoice.id]);
  });
});
