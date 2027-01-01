// `writtenBy` (docs/design/part-40-core.md C3; autobuild/SPEC.md Q40.116; step TIMPS1S09b): what a
// list of writes became, by command id, from the history of the records alone. Every case runs in a
// workspace of each record layout and on both kinds of storage; the records are written by the store.
// And `untouchedSince` (TIMPS1S11b): whether a record is still as a write left it, after a restore
// raised its version too. And `recordsGone` (TPREP1S09): whether records are gone and since when, with
// their rows held.
import { type Actor, commitChange, getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { createTestTenant, pollUntil, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createRecordStore,
  type RecordStore,
  recordsGone,
  recordTables,
  untouchedSince,
  WRITTEN_BY_MAX,
  writtenBy,
} from '../src/index.ts';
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

describe.each(CASES)('untouchedSince: $layout layout, $storage storage', ({ layout, storage }) => {
  const type = typeIn(schema, storage);
  const otherType = typeIn(schema, storage === 'json' ? 'table' : 'json');
  const text = (value: string) => byId(type, { text: value });
  const asked = (
    writes: { recordId: string; version: number; typeId?: string }[],
    db = spaces[layout].db,
  ) =>
    db.read((tx) =>
      untouchedSince(
        tx,
        writes.map((w) => ({ typeId: type.id, ...w })),
      ),
    );
  /** As a restore: a new version, and no row in the history. */
  const raise = async (id: string, version: number) => {
    const table = storage === 'table' ? 'rt_sample' : layout === 'split' ? 'records_v2' : 'records';
    const raised = await asMigrator(
      spaces[layout].tenantId,
      `update tenant.${table} set version = $3 where tenant_id = $1::uuid and id = $2::uuid returning 1`,
      [id, version],
    );
    expect(raised).toHaveLength(1);
  };

  it('the version the record has, raised or not, and null once somebody wrote it later', async () => {
    const { store } = spaces[layout];
    const { id } = await store.create(type.id, { values: text('one') });
    await store.update(type.id, id, { expectedVersion: 1, values: text('two') });
    const { id: still } = await store.create(type.id, { values: text('still') });
    const both = [
      { recordId: id, version: 1 },
      { recordId: id, version: 2 },
      { recordId: still, version: 1 },
    ];
    expect(await asked(both)).toEqual([null, 2, 1]);
    await raise(id, 7);
    await raise(still, 7);
    expect(await asked(both)).toEqual([null, 7, 7]);
    // A second restore, asked with the number the first one gave.
    await raise(id, 9);
    expect(await asked([{ recordId: id, version: 7 }])).toEqual([9]);
    await store.update(type.id, id, { expectedVersion: 9, values: text('after') });
    expect(await asked([...both, { recordId: id, version: 9 }])).toEqual([null, null, 7, null]);
  });

  it('a change of a record of another type with the same id is none of this record', async () => {
    const { store } = spaces[layout];
    const { id } = await store.create(type.id, { values: text('mine') });
    const theirs = (value: string) => byId(otherType, { text: value });
    await store.create(otherType.id, { id, values: theirs('theirs') });
    await store.update(otherType.id, id, { expectedVersion: 1, values: theirs('changed') });
    expect(
      await asked([
        { recordId: id, version: 1 },
        { recordId: id, version: 1, typeId: otherType.id },
      ]),
    ).toEqual([1, null]);
  });

  it('null for a record that was deleted, is not there, has another type or another workspace', async () => {
    const { store } = spaces[layout];
    const { id } = await store.create(type.id, { values: text('mine') });
    const { id: gone } = await store.create(type.id, { values: text('gone') });
    await store.remove(type.id, gone, { expectedVersion: 1 });
    const mine = { recordId: id, version: 1 };
    expect(
      await asked([
        { recordId: gone, version: 1 },
        { recordId: newId(), version: 1 },
        { ...mine, typeId: otherType.id },
        mine,
      ]),
    ).toEqual([null, null, null, 1]);
    const elsewhere = spaces[layout === 'legacy' ? 'split' : 'legacy'].db;
    expect(await asked([mine], elsewhere)).toEqual([null]);
    expect(await asked([])).toEqual([]);
  });
});

/** Asks in a write transaction, as a job does; `then` runs while the rows are held. */
const goneIn = <T>(
  db: TenantDb,
  refs: Parameters<typeof recordsGone>[1],
  then: (answer: Awaited<ReturnType<typeof recordsGone>>, pid: number) => Promise<T>,
): Promise<T> =>
  commitChange(db, {
    actor: ACTOR,
    action: 'written_test.gone',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const answer = await recordsGone(tx, refs);
      const [own] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
      return then(answer, Number(own?.pid));
    },
    audit: () => ({}),
    events: () => [{ topic: 'written_test.noise', payload: {} }],
  });

describe.each(CASES)('recordsGone: $layout layout, $storage storage', ({ layout, storage }) => {
  const type = typeIn(schema, storage);
  const otherType = typeIn(schema, storage === 'json' ? 'table' : 'json');
  const made = async (of = type) =>
    (await spaces[layout].store.create(of.id, { values: byId(of, { text: 'x' }) })).id;
  const ref = (recordId: string, of = type) => ({ typeId: of.id, recordId });
  const asked = (refs: Parameters<typeof recordsGone>[1], db = spaces[layout].db) =>
    goneIn(db, refs, async (answer) => answer);

  it('answers in the order asked: there, deleted and when, or without a row', async () => {
    const { store } = spaces[layout];
    const [here, gone, other] = [await made(), await made(), await made(otherType)];
    const before = Date.now();
    await store.remove(type.id, gone, { expectedVersion: 1 });
    const answer = await asked([
      ...[ref(gone), ref(newId()), ref(here), ref(other, otherType)],
      // The record of another type, and one asked for twice.
      ...[ref(here, otherType), ref(gone)],
    ]);
    const at = answer[0];
    expect(answer).toEqual([expect.any(Date), 'no_row', null, null, 'no_row', at]);
    // Both clocks are this machine's; a minute is far more than they differ.
    expect(Math.abs((at as Date).getTime() - before)).toBeLessThan(60_000);
    const elsewhere = spaces[layout === 'legacy' ? 'split' : 'legacy'].db;
    expect(await asked([ref(here)], elsewhere)).toEqual(['no_row']);
    expect(await asked([])).toEqual([]);
  });

  it('holds the rows, so that a deletion waits', async () => {
    const { store, db } = spaces[layout];
    const id = await made();
    let removal: Promise<void> | undefined;
    await goneIn(db, [ref(id)], async (answer, pid) => {
      expect(answer).toEqual([null]);
      removal = store.remove(type.id, id, { expectedVersion: 1 });
      removal.catch(() => {});
      await withConn('migrator', 'tenant', (c) =>
        pollUntil(async () => {
          const [row] = await c.query<{ waits: boolean }>(
            `select exists (select 1 from pg_stat_activity a
                             where $1::int = any(pg_blocking_pids(a.pid))) as waits`,
            [pid],
          );
          return row?.waits === true;
        }),
      );
    });
    await removal;
    expect(await asked([ref(id)])).toEqual([expect.any(Date)]);
  });
});

it('recordTables: the record table of the layout and every typed table there is', async () => {
  const typed = await asMigrator<{ name: string }>(
    spaces.split.tenantId,
    // A type's own generated table (design part-33) is none a record is read from yet.
    `select c.relname::text as name
       from pg_catalog.pg_class c
      where c.relnamespace = 'tenant'::regnamespace and c.relkind in ('r', 'p')
        and not c.relispartition and c.relname !~ '^rt_m_' and c.relname not like 'records%'
        and $1::uuid is not null
        and (select count(*) from pg_catalog.pg_attribute a
              where a.attrelid = c.oid and a.attname in ('id', 'type_id', 'version', 'deleted_at')) = 4
      order by 1`,
  );
  const names = typed.map(({ name }) => `tenant."${name}"`);
  expect(names).not.toEqual([]);
  for (const [layout, table] of [
    ['legacy', 'tenant.records'],
    ['split', 'tenant.records_v2'],
  ] as const) {
    expect(await spaces[layout].db.read(async () => recordTables())).toEqual([table, ...names]);
  }
});
