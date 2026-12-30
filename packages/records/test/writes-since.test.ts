// `writesSince` (docs/design/part-40-core.md 5.6; autobuild/SPEC.md Q40.163; step TIMPS2S02): who
// wrote a record after a version and which fields, never a value. Every case runs in a workspace of
// each record layout and on both kinds of storage; the records are written by the store.
import { type Actor, getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AccessPolicy,
  createRecordStore,
  type FieldDef,
  fillNumbers,
  type RecordStore,
  type SchemaView,
  WRITES_SINCE_MAX,
  writesSince,
} from '../src/index.ts';
import { systemPolicy } from '../src/system.ts';
import {
  byId,
  drainRules,
  fieldOf,
  ruleSchema,
  STORAGES,
  typeIn,
} from './links/delete-rules-fixture.ts';

const ACTOR: Actor = { userId: newId(), staffId: null, requestId: 'test.writes-since' };
const schema = ruleSchema();
const LAYOUTS = ['legacy', 'split'] as const;
type Layout = (typeof LAYOUTS)[number];
const spaces = {} as Record<Layout, { tenantId: string; db: TenantDb; store: RecordStore }>;

beforeAll(async () => {
  for (const layout of LAYOUTS) {
    const { tenantId } = await createTestTenant();
    await setRecordStorage(tenantId, layout);
    const db = getTenantDb(tenantId);
    const store = createRecordStore({ db, schema, policy: systemPolicy(), actor: ACTOR });
    spaces[layout] = { tenantId, db, store };
  }
});
afterAll(async () => {
  for (const { tenantId } of Object.values(spaces)) await purgeTenant(tenantId);
});

const asMigrator = <T extends Record<string, unknown>>(
  tenantId: string,
  text: string,
  params: unknown[] = [],
): Promise<T[]> =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query<T>(text, [tenantId, ...params]);
    await c.query('commit');
    return rows as T[];
  });

const CASES = LAYOUTS.flatMap((layout) => STORAGES.map((storage) => ({ layout, storage })));

describe.each(CASES)('writesSince: $layout layout, $storage storage', ({ layout, storage }) => {
  const type = typeIn(schema, storage);
  const otherType = typeIn(schema, storage === 'json' ? 'table' : 'json');
  const elsewhere = layout === 'legacy' ? 'split' : 'legacy';
  const f = (key: string) => fieldOf(type, key);
  const ids = (...keys: string[]) => keys.map(f).sort();
  const values = (of: Record<string, unknown>) => byId(type, of);
  const asked = (id: string, version: number, typeId = type.id, at: Layout = layout) =>
    writesSince(spaces[at].db, typeId, id, version);
  /** History rows `2..last` of the record, each an update of the text; the newest row first. */
  const updates = (id: string, last: number) =>
    asMigrator(
      spaces[layout].tenantId,
      `insert into tenant.record_versions (tenant_id, type_id, record_id, version, action, changes)
       select $1::uuid, $2::uuid, $3::uuid, n, 'update',
              jsonb_build_object($4::text, jsonb_build_array('old', 'new'))
         from generate_series($5::int, 2, -1) n`,
      [type.id, id, f('text'), last],
    );

  it('a create, updates and a delete, each with the ids of its fields, after the version asked', async () => {
    const { store } = spaces[layout];
    const { id } = await store.create(type.id, { values: values({ text: 'one', number: 1 }) });
    await store.update(type.id, id, {
      expectedVersion: 1,
      values: values({ text: 'two', number: null, boolean: true }),
    });
    await store.update(type.id, id, { expectedVersion: 2, values: values({ long_text: 'long' }) });
    await store.update(type.id, id, { expectedVersion: 3, values: {} });
    await store.remove(type.id, id, { expectedVersion: 4 });
    const writes = [
      { version: 1, action: 'create', cause: null, fields: ids('text', 'number') },
      { version: 2, action: 'update', cause: null, fields: ids('text', 'number', 'boolean') },
      { version: 3, action: 'update', cause: null, fields: ids('long_text') },
      { version: 4, action: 'update', cause: null, fields: [] },
      { version: 5, action: 'delete', cause: null, fields: [] },
    ];
    for (const after of [0, 1, 2, 3, 4, 5, 6]) {
      expect(await asked(id, after), `after version ${after}`).toEqual(writes.slice(after));
    }
  });

  it('names a field the person may not see, and no value leaves the database', async () => {
    const { store, db, tenantId } = spaces[layout];
    const { id } = await store.create(type.id, { values: values({ text: 'seen-1' }) });
    const secret = values({ long_text: 'secret-1' });
    await store.update(type.id, id, { expectedVersion: 1, values: secret });
    const allow = { allow: true } as const;
    const rule = { read: allow, create: allow, update: allow, delete: allow, readonly: [] };
    const policy: AccessPolicy = { types: { [type.id]: { ...rule, hidden: [f('long_text')] } } };
    const reader = createRecordStore({ db, schema, policy, actor: ACTOR });
    // What the history shows the person does not name the write at all.
    expect((await reader.history(type.id, id)).entries.map((e) => e.version)).toEqual([1]);
    const answered: unknown[] = [];
    const noting: Pick<TenantDb, 'read'> = {
      read: (fn) =>
        db.read((tx) =>
          fn({
            tenantId,
            storage: tx.storage,
            query: async (text, params) => {
              const rows = await tx.query(text, params);
              answered.push(rows);
              return rows as never;
            },
          }),
        ),
    };
    expect(await writesSince(noting, type.id, id, 0)).toEqual([
      { version: 1, action: 'create', cause: null, fields: ids('text') },
      { version: 2, action: 'update', cause: null, fields: ids('long_text') },
    ]);
    expect(answered).toHaveLength(1);
    expect(JSON.stringify(answered)).toContain(f('long_text'));
    expect(JSON.stringify(answered)).not.toMatch(/seen-1|secret-1/);
  });

  it('a gap, as a restore leaves it, is no write', async () => {
    const { store, tenantId } = spaces[layout];
    const { id } = await store.create(type.id, { values: values({ text: 'one' }) });
    const table = storage === 'table' ? 'rt_sample' : layout === 'split' ? 'records_v2' : 'records';
    const raised = await asMigrator(
      tenantId,
      `update tenant.${table} set version = 7 where tenant_id = $1::uuid and id = $2::uuid returning 1`,
      [id],
    );
    expect(raised).toHaveLength(1);
    expect(await asked(id, 1)).toEqual([]);
    await store.update(type.id, id, { expectedVersion: 7, values: values({ number: 2 }) });
    const after = [{ version: 8, action: 'update', cause: null, fields: ids('number') }];
    expect(await asked(id, 1)).toEqual(after);
    expect(await asked(id, 7)).toEqual(after);
    expect(await asked(id, 8)).toEqual([]);
  });

  it('the cause link: a delete rule emptied a field, or deleted the record', async () => {
    const { store, db } = spaces[layout];
    const target = typeIn(schema, 'json');
    const { id: to } = await store.create(target.id, { values: byId(target, { text: 'target' }) });
    const pointer = async (of: Record<string, unknown>) =>
      (await store.create(type.id, { values: values({ text: 'pointer', ...of }) })).id;
    const cleared = await pointer({ reference: to });
    const deleted = await pointer({ owner: to });
    await store.remove(target.id, to, { expectedVersion: 1 });
    await drainRules(db, schema, { typeId: target.id, id: to });
    expect(await asked(cleared, 1)).toEqual([
      { version: 2, action: 'update', cause: 'link', fields: ids('reference') },
    ]);
    expect(await asked(deleted, 1)).toEqual([
      { version: 2, action: 'delete', cause: 'link', fields: [] },
    ]);
  });

  it('the cause number: the fill of a field that became numbered', async () => {
    const { store, db } = spaces[layout];
    const { id } = await store.create(type.id, { values: values({ text: 'one' }) });
    const serial: FieldDef = { id: newId(), key: 'serial', type: 'text', autoNumber: {} };
    const numbered: SchemaView = {
      types: schema.types.map((t) =>
        t.id === type.id ? { ...t, fields: [...t.fields, serial] } : t,
      ),
    };
    const filled = await fillNumbers({ db, schema: numbered }, { fieldId: serial.id, limit: 500 });
    expect(filled.more).toBe(false);
    expect(await asked(id, 1)).toEqual([
      { version: 2, action: 'update', cause: 'number', fields: [serial.id] },
    ]);
  });

  it('230 versions are given whole, oldest first', async () => {
    const { id } = await spaces[layout].store.create(type.id, { values: values({ text: 'one' }) });
    await updates(id, 230);
    const writes = await asked(id, 0);
    expect(writes.map((w) => w.version)).toEqual(Array.from({ length: 230 }, (_, i) => i + 1));
    expect(writes[229]).toEqual({
      version: 230,
      action: 'update',
      cause: null,
      fields: ids('text'),
    });
    expect((await asked(id, 228)).map((w) => w.version)).toEqual([229, 230]);
    // Also when the database does not walk the primary key, which has them in this order anyway.
    const unordered = await spaces[layout].db.read(async (tx) => {
      await tx.query('set local enable_indexscan = off');
      return writesSince({ read: (fn) => fn(tx) }, type.id, id, 0);
    });
    expect(unordered).toEqual(writes);
  });

  it('at most WRITES_SINCE_MAX, and they are the oldest', async () => {
    const { id } = await spaces[layout].store.create(type.id, { values: values({ text: 'one' }) });
    await updates(id, WRITES_SINCE_MAX + 5);
    expect(WRITES_SINCE_MAX).toBe(1000);
    const versions = (await asked(id, 2)).map((w) => w.version);
    expect(versions).toEqual(Array.from({ length: 1000 }, (_, i) => i + 3));
    expect(await asked(id, 6)).toHaveLength(999);
  });

  it('writes of the same id at another type or in another workspace are none of this record', async () => {
    const { store } = spaces[layout];
    const { id } = await store.create(type.id, { values: values({ text: 'mine' }) });
    const theirs = (text: string) => byId(otherType, { text });
    await store.create(otherType.id, { id, values: theirs('theirs') });
    await store.update(otherType.id, id, { expectedVersion: 1, values: theirs('changed') });
    const far = spaces[elsewhere].store;
    await far.create(type.id, { id, values: values({ text: 'far' }) });
    await far.update(type.id, id, { expectedVersion: 1, values: values({ number: 3 }) });
    expect(await asked(id, 1)).toEqual([]);
    expect((await asked(id, 0)).map((w) => w.version)).toEqual([1]);
    expect((await asked(id, 1, otherType.id)).map((w) => w.version)).toEqual([2]);
    expect((await asked(id, 1, type.id, elsewhere)).map((w) => w.fields)).toEqual([ids('number')]);
    expect(await asked(id, 0, otherType.id, elsewhere)).toEqual([]);
  });

  it('inside a transaction of the caller; a record that is not there, a malformed id: no write', async () => {
    const { store, db } = spaces[layout];
    const { id } = await store.create(type.id, { values: values({ text: 'mine' }) });
    const inside = await db.read((tx) => writesSince({ read: (fn) => fn(tx) }, type.id, id, 0));
    expect(inside.map((w) => w.version)).toEqual([1]);
    expect(await asked(newId(), 0)).toEqual([]);
    const unasked: Pick<TenantDb, 'read'> = {
      read: () => Promise.reject(new Error('no query was expected')),
    };
    expect(await writesSince(unasked, type.id, 'x', 0)).toEqual([]);
    expect(await writesSince(unasked, 'x', id, 0)).toEqual([]);
  });
});
