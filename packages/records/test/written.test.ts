// `writtenBy` (docs/design/part-40-core.md C3; autobuild/SPEC.md Q40.116; step TIMPS1S09b): what a
// list of writes became, by command id, from the history of the records alone. Every case runs in a
// workspace of each record layout and on both kinds of storage; the records are written by the store.
import { type Actor, getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createRecordStore, type RecordStore, WRITTEN_BY_MAX, writtenBy } from '../src/index.ts';
import { systemPolicy } from '../src/system.ts';
import { byId, ruleSchema, STORAGES, typeIn } from './links/delete-rules-fixture.ts';

const ACTOR: Actor = { userId: newId(), staffId: null, requestId: 'test.written-by' };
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
/** The command log forgets everything, as it does after 14 days. */
const forget = (tenantId: string) =>
  asMigrator(tenantId, 'delete from tenant.command_log where tenant_id = $1::uuid');

const CASES = LAYOUTS.flatMap((layout) => STORAGES.map((storage) => ({ layout, storage })));

describe.each(CASES)('writtenBy: $layout layout, $storage storage', ({ layout, storage }) => {
  const type = typeIn(schema, storage);
  const otherType = typeIn(schema, storage === 'json' ? 'table' : 'json');
  const text = (value: string) => byId(type, { text: value });

  it('gives version and action of each write, and nothing for one that was not made', async () => {
    const { db, store, tenantId } = spaces[layout];
    const [create, second, third, elsewhere] = [newId(), newId(), newId(), newId()];
    const { id } = await store.create(type.id, { values: text('one'), commandId: create });
    await store.update(type.id, id, { expectedVersion: 1, values: text('two'), commandId: second });
    await store.update(type.id, id, { expectedVersion: 2, values: text('three') });
    await store.update(type.id, id, { expectedVersion: 3, values: text('four'), commandId: third });
    const other = await store.create(type.id, { values: text('other'), commandId: elsewhere });
    const asked = [
      { recordId: id, commandId: third },
      { recordId: newId(), commandId: newId() },
      { recordId: id, commandId: create },
      { recordId: id, commandId: newId() },
      { recordId: other.id, commandId: elsewhere },
      { recordId: id, commandId: second },
    ];
    const answer = new Map([
      [create, { version: 1, action: 'create' }],
      [second, { version: 2, action: 'update' }],
      [third, { version: 4, action: 'update' }],
      [elsewhere, { version: 1, action: 'create' }],
    ]);
    expect(await writtenBy(db, type.id, asked)).toEqual(answer);
    await forget(tenantId);
    expect(await writtenBy(db, type.id, asked), 'the log forgot the ids').toEqual(answer);
  });

  it('an id that stands at another record, at another type or in another workspace is not in the answer', async () => {
    const { db, store } = spaces[layout];
    const commandId = newId();
    const { id } = await store.create(type.id, { values: text('mine'), commandId });
    const { id: other } = await store.create(type.id, { values: text('other') });
    expect((await writtenBy(db, type.id, [{ recordId: id, commandId }])).size).toBe(1);
    expect(await writtenBy(db, type.id, [{ recordId: other, commandId }])).toEqual(new Map());
    expect(await writtenBy(db, otherType.id, [{ recordId: id, commandId }])).toEqual(new Map());
    const elsewhere = spaces[layout === 'legacy' ? 'split' : 'legacy'].db;
    expect(await writtenBy(elsewhere, type.id, [{ recordId: id, commandId }])).toEqual(new Map());
  });

  it('leaves a removal out, and still knows the writes of a removed record', async () => {
    const { db, store } = spaces[layout];
    const [create, remove] = [newId(), newId()];
    const { id } = await store.create(type.id, { values: text('gone'), commandId: create });
    await store.remove(type.id, id, { expectedVersion: 1, commandId: remove });
    const asked = [create, remove].map((commandId) => ({ recordId: id, commandId }));
    expect(await writtenBy(db, type.id, asked)).toEqual(
      new Map([[create, { version: 1, action: 'create' }]]),
    );
  });

  it('gives the first version of an id used again on the same record once the log forgot it', async () => {
    const { db, store, tenantId } = spaces[layout];
    const commandId = newId();
    const { id } = await store.create(type.id, { values: text('first'), commandId });
    await forget(tenantId);
    await store.update(type.id, id, { expectedVersion: 1, values: text('again'), commandId });
    expect(await writtenBy(db, type.id, [{ recordId: id, commandId }])).toEqual(
      new Map([[commandId, { version: 1, action: 'create' }]]),
    );
  });
});

describe('writtenBy: what it is asked', () => {
  const type = typeIn(schema, 'json');

  it('malformed ids are in no answer, no writes ask nothing, more than 1,000 are refused', async () => {
    const { db, store } = spaces.legacy;
    const commandId = newId();
    const { id: recordId } = await store.create(type.id, {
      values: byId(type, { text: 'x' }),
      commandId,
    });
    const good = { recordId, commandId };
    const bad = [
      { recordId: 'x', commandId: newId() },
      { recordId, commandId: '' },
    ];
    expect([...(await writtenBy(db, type.id, [...bad, good])).keys()]).toEqual([commandId]);
    expect(await writtenBy(db, 'x', [good])).toEqual(new Map());
    expect(await writtenBy(db, type.id, [])).toEqual(new Map());
    const many = Array.from({ length: WRITTEN_BY_MAX }, (_, i) =>
      i === 0 ? good : { recordId: newId(), commandId: newId() },
    );
    expect(WRITTEN_BY_MAX).toBe(1000);
    expect((await writtenBy(db, type.id, many)).size).toBe(1);
    await expect(writtenBy(db, type.id, [...many, good])).rejects.toThrow(TypeError);
  });

  it('looks each record up in the index of the history, never the whole of it', async () => {
    const { db, tenantId } = spaces.split;
    await asMigrator(
      tenantId,
      `insert into tenant.record_versions
         (tenant_id, type_id, record_id, version, action, command_id)
       select $1::uuid, $2::uuid, gen_random_uuid(), 1, 'create', gen_random_uuid()
         from generate_series(1, 20000)`,
      [type.id],
    );
    await withConn('migrator', 'tenant', (c) => c.query('analyze tenant.record_versions'));
    const sent: { text: string; params: readonly unknown[] }[] = [];
    const noting: TenantDb = {
      tenantId,
      read: (fn) =>
        db.read((tx) =>
          fn({
            tenantId: tx.tenantId,
            storage: tx.storage,
            query: (text, params = []) => {
              sent.push({ text, params });
              return tx.query(text, params);
            },
          }),
        ),
    };
    const writes = Array.from({ length: 1000 }, () => ({ recordId: newId(), commandId: newId() }));
    await writtenBy(noting, type.id, writes);
    expect(sent).toHaveLength(1);
    const plan = await db.read((tx) =>
      tx.query(`explain ${sent[0]?.text}`, [...(sent[0]?.params ?? [])]),
    );
    const lines = JSON.stringify(plan);
    expect(lines).toContain('record_versions_pkey');
    expect(lines).toMatch(/Index Cond: [^"]*record_id = w\.record_id/);
    expect(lines).not.toContain('Seq Scan');
  });
});
