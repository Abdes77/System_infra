// TS10BS23: a field added to a type that has moved, or flagged since, gets its column and its index while
// people save (docs/design/part-33.md 2.11). In a scratch database of `moved`, never in the shared one:
// an index is built concurrently here, and such a build and an open transaction of another test file
// wait for each other.
import type { TenantDb, TenantReadTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  ensureMoved,
  movedPlatformRow,
  type ScratchTenantDatabase,
  scratchTenantDatabase,
} from '../../../db/test/generated/support.ts';
import {
  applyDeleteRules,
  createRecordStore,
  type FieldDef,
  fieldsWithValues,
  fillNumbers,
  fillSlice,
  type MoveContext,
  type RecordStore,
  type RecordTypeDef,
  requestFields,
  type SchemaView,
  setRecordOwner,
  stripSlice,
  type Values,
  writeComputed,
} from '../../src/index.ts';
import { TYPE_MOVE_SETTLE_MS, TYPE_MOVE_UNFIT_RETRY_MS } from '../../src/move/constants.ts';
import { hasWork } from '../../src/move/decide.ts';
import { batchFor, columnRows } from '../../src/move/engine.ts';
import { readyIndexFields } from '../../src/store/index-plan.ts';
import { write } from './sql-support.ts';
import {
  asMigrator,
  cmp,
  col,
  contextOf,
  depsOf,
  dying,
  type Extra,
  expr,
  fid,
  jsonType,
  Killed,
  moveType,
  named,
  newTenant,
  placementOf,
  rawRows,
  runPhase,
  seed,
  setComputedReady,
  storeOf,
  tracesOf,
  USER,
  vals,
  wideType,
} from './support.ts';

vi.stubEnv('RECORD_INDEX', '');
let scratch: ScratchTenantDatabase;
beforeAll(async () => {
  await ensureMoved();
  scratch = await scratchTenantDatabase('erp_t10a_fields_');
  // A copy of the template says it is `main`; a transaction routed to it is refused until it does not.
  await withConn(
    'migrator',
    scratch.target,
    (c) =>
      c.query(`update hosting.settings set value = $1 where key = 'database_id'`, [scratch.id]),
    scratch.env,
  );
}, 120_000);
afterAll(async () => {
  vi.unstubAllEnvs();
  await scratch?.drop();
}, 60_000);

// ---------- a moved type with fields added since ----------

interface Moved {
  db: TenantDb;
  /** With the fields added since. */
  type: RecordTypeDef;
  schema: SchemaView;
  table: string;
  store: RecordStore;
}

const withFields = (base: RecordTypeDef, extra: Extra[]): RecordTypeDef => ({
  ...base,
  fields: [...base.fields, ...jsonType('late', extra).fields],
});

/** `base` moved, and published again with the fields `extra`; none of them has a column row. */
async function movedWith(
  base: RecordTypeDef,
  extra: Extra[],
  others: RecordTypeDef[] = [],
): Promise<Moved> {
  const db = await newTenant(scratch);
  const table = await moveType(db, base, { schema: { types: [base, ...others] } });
  const type = withFields(base, extra);
  const schema = { types: [type, ...others] };
  const computed = extra.filter(([, , more]) => more?.computed).map(([key]) => key);
  await setComputedReady(db, type, computed, schema);
  return { db, type, schema, table, store: storeOf(db, schema.types) };
}

/** The context with a clock that is `ms` ahead of the time now. */
const ahead = (m: Moved, ms = 0, over: Partial<MoveContext> = {}): MoveContext =>
  contextOf(m.db, m.type, { now: () => new Date(Date.now() + ms), ...over });
const SETTLED = TYPE_MOVE_SETTLE_MS + 1_000;

/** The generated phase, as the hourly run finds it once the type was reported. */
async function phase(m: Moved, over: Parameters<typeof runPhase>[1] = {}): Promise<string[]> {
  await movedPlatformRow(m.db.tenantId, m.type.id, 'moved');
  const { applied, failed } = await runPhase(m.db, over);
  expect(failed).toEqual([]);
  return applied;
}
async function added(m: Moved): Promise<void> {
  expect((await requestFields(ahead(m), m.schema)).wrote).toBe(true);
  await phase(m);
}
/** `added` to `filling` and nothing more: the budget ends before the first batch. */
const filling = (m: Moved) => slices(m, 1);
/** `fillSlice` with a budget that is over after it was asked `n` times. */
async function slices(m: Moved, n: number) {
  let left = n;
  const budget = { remainingMs: () => 60_000, expired: () => left-- <= 0 };
  expect(await fillSlice(ahead(m, 0, { budget }))).toEqual({ more: true });
}
async function live(m: Moved): Promise<void> {
  expect(await fillSlice(ahead(m))).toEqual({ more: false });
  expect(await fillSlice(ahead(m, SETTLED))).toEqual({ more: false });
}
const stripped = async (m: Moved): Promise<void> => {
  expect(await stripSlice(ahead(m, SETTLED))).toEqual({ more: false });
};

/** State and index state of the late fields, by key. */
async function statesOf(m: Moved, ...keys: string[]): Promise<Record<string, string>> {
  const rows = await m.db.read((tx) => columnRows(tx, m.type.id));
  return Object.fromEntries(
    keys.map((key) => {
      const row = rows.find((r) => r.fieldId === fid(m.type, key));
      return [key, row ? `${row.state} ${row.indexState}` : 'none'];
    }),
  );
}
const planOf = (m: Moved): Promise<{ fieldId: string; indexed: boolean }[]> =>
  asMigrator(m.db, async (c) => {
    const [row] = await c.query<{ columns: { fieldId: string; indexed: boolean }[] }>(
      `select plan->'columns' as columns from tenant.record_type_placements where type_id = $1::uuid`,
      [m.type.id],
    );
    return row?.columns ?? [];
  });
const rowsById = async (m: Moved) =>
  new Map((await rawRows(m.db, m.type, m.table)).map((r) => [r.id as string, r]));
const extraOf = async (m: Moved, id: string) =>
  (await rowsById(m)).get(id)?.extra as Record<string, unknown>;
/** Sets items of a row as the migrator, which no path of the store does. */
const tamper = (m: Moved, id: string, set: string, params: unknown[] = []) =>
  asMigrator(m.db, (c) =>
    c.query(
      `update tenant."${m.table}" r set ${set} where r.tenant_id = $1::uuid and r.id = $2::uuid`,
      [m.db.tenantId, id, ...params],
    ),
  );
const listed = async (m: Moved, key: string, op: string, value: unknown, store = m.store) =>
  (
    await store.list({
      typeId: m.type.id,
      filter: expr(cmp(op, fid(m.type, key), value)),
      limit: 200,
    })
  ).rows
    .map((r) => r.id)
    .sort();
const workOf = async (m: Moved, now = new Date()) => {
  const { progress } = await placementOf(m.db, m.type);
  const rows = await m.db.read((tx) => columnRows(tx, m.type.id));
  return hasWork(
    { state: 'moved', progress, movedAt: now },
    rows.map((r) => ({ ...r, updatedAt: new Date(r.updatedAt) })),
    {},
    { autoSwitch: false, quietFrom: 2, quietTo: 5 },
    now,
  );
};

const item = () => jsonType('item', [['name', 'text']]);
const eur = (amount: number) => ({ amount, currency: 'EUR' });

// ---------- the stages ----------

/** Many columns, so that a batch is small. */
const FILLERS = 300;
const LATE: Extra[] = [
  ['size', 'number', { indexed: true }],
  ['price', 'money', { indexed: true }],
  ['tag', 'text'],
  ['due', 'dateTime'],
  ['tags', 'multiChoice', { options: [{ id: 'a' }, { id: 'b' }] }],
  ['double', 'number', { computed: { formula: 'size * 2' } }],
];
interface Item {
  size: number | null;
  price: ReturnType<typeof eur> | null;
  tag: string | null;
  due: string | null;
  tags: string[] | null;
}
const itemOf = (n: number): Item => ({
  size: n + 0.5,
  price: eur(n * 100),
  tag: `tag ${n % 5}`,
  due: new Date(Date.UTC(2026, 0, 1, n)).toISOString(),
  tags: [n % 2 ? 'a' : 'b'],
});
const EMPTY: Item = { size: null, price: null, tag: null, due: null, tags: null };
const doubled = (i: Item) => ({ ...i, double: i.size === null ? null : i.size * 2 });
const present = (values: object) =>
  Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null));

/** A type of many columns with records whose late values are in `extra`, and what they must read as. */
async function manyItems(n: number): Promise<Moved & { model: Map<string, Item> }> {
  const m = await movedWith(wideType(FILLERS), LATE);
  const items = Array.from({ length: n }, (_, i) => (i % 7 === 6 ? EMPTY : itemOf(i)));
  const rows = await seed(
    m.db,
    m.type,
    items.map((i) => vals(m.type, present(doubled(i)))),
  );
  return { ...m, model: new Map(rows.map((r, i) => [r.id, items[i] as Item])) };
}

async function expectModel(m: Moved, model: Map<string, Item>, stage: string): Promise<void> {
  const all = [...model].map(([id, i]) => ({ id, ...doubled(i) }));
  const F = (key: string) => fid(m.type, key);
  const having = (test: (i: (typeof all)[number]) => boolean) =>
    all
      .filter(test)
      .map((i) => i.id)
      .sort();
  const read = await m.store.getMany(m.type.id, [...model.keys()]);
  const late = new Set(LATE.map(([key]) => F(key)));
  expect(
    new Map(
      read.map((r) => [
        r.id,
        Object.fromEntries(Object.entries(r.values).filter(([id]) => late.has(id))),
      ]),
    ),
    stage,
  ).toEqual(new Map(all.map(({ id, ...i }) => [id, vals(m.type, present(i))])));
  expect(await listed(m, 'size', 'gte', 40), stage).toEqual(
    having((i) => i.size !== null && i.size >= 40),
  );
  expect(await listed(m, 'tag', 'eq', 'tag 3'), stage).toEqual(having((i) => i.tag === 'tag 3'));
  expect(await listed(m, 'price', 'eq', eur(1_100)), stage).toEqual(
    having((i) => i.price?.amount === 1_100),
  );
  expect(await listed(m, 'double', 'lt', 30), stage).toEqual(
    having((i) => i.double !== null && i.double < 30),
  );
  const sorted = await m.store.list({
    typeId: m.type.id,
    filter: expr(cmp('gte', F('size'), 0)),
    sort: [{ field: F('size'), dir: 'desc' }],
    limit: 200,
  });
  expect(
    sorted.rows.map((r) => r.values[F('size')]),
    stage,
  ).toEqual(all.flatMap((i) => (i.size === null ? [] : [i.size])).sort((a, b) => b - a));
  const totals = await m.store.totals({
    typeId: m.type.id,
    measures: [
      { fn: 'sum', field: F('size') },
      { fn: 'sum', field: F('double') },
    ],
  });
  const sum = all.reduce((s, i) => s + (i.size ?? 0), 0);
  expect(totals.groups[0]?.values, stage).toEqual([sum, sum * 2]);
  const ids = LATE.map(([key]) => F(key));
  expect(await m.db.read((tx) => fieldsWithValues(tx, m.type, ids)), stage).toEqual(
    [...ids].sort(),
  );
}

describe('a field added after the move', () => {
  it('saves, lists and totals are the same at every stage', async () => {
    const m = await manyItems(120);
    const { model, store, type } = m;
    const ids = [...model.keys()];
    let turn = 0;
    /** Changes one record, clears one and makes one between any two stages, then looks. */
    const stage = async (name: string, indexServes = false) => {
      await expectModel(m, model, name);
      turn += 1;
      const set = async (id: string, next: Item) => {
        const row = await store.get(type.id, id);
        await store.update(type.id, id, {
          expectedVersion: row?.version as number,
          values: vals(type, next),
        });
        model.set(id, next);
      };
      // One near the start and one near the end, so that both sides of a cursor are met.
      await set(ids[turn] as string, itemOf(200 + turn));
      await set(ids[turn + 10] as string, EMPTY);
      await set(ids[119 - turn] as string, itemOf(300 + turn));
      await set(ids[109 - turn] as string, EMPTY);
      // The very same record saved at every stage: set, cleared, set, ...
      await set(ids[60] as string, turn % 2 ? EMPTY : itemOf(400 + turn));
      const made = itemOf(500 + turn);
      model.set((await store.create(type.id, { values: vals(type, made) })).id, made);
      await expectModel(m, model, `${name}, saved`);
      const size = fid(type, 'size');
      const usable = await m.db.read((tx) => readyIndexFields(tx, type, [size]));
      expect([...usable], name).toEqual(indexServes ? [size] : []);
    };
    await stage('published');
    expect((await requestFields(ahead(m), m.schema)).wrote).toBe(true);
    expect(await statesOf(m, 'size', 'tag')).toEqual({
      size: 'requested requested',
      tag: 'requested none',
    });
    await stage('requested');
    await phase(m);
    expect(await statesOf(m, 'size', 'price', 'tag', 'double')).toEqual({
      size: 'added ready',
      price: 'added ready',
      tag: 'added none',
      double: 'added none',
    });
    await stage('added');
    await filling(m);
    expect(await statesOf(m, 'size', 'tag')).toEqual({
      size: 'filling ready',
      tag: 'filling none',
    });
    await stage('filling');
    await slices(m, 2);
    const half = await placementOf(m.db, type);
    expect(half.progress.fillCursor).toEqual(expect.any(String));
    const size = col(type, 'size');
    const open = [...(await rowsById(m)).values()].filter(
      (r) => r[size] === null && fid(type, 'size') in (r.extra as object),
    );
    expect(open.length).toBeGreaterThan(20);
    await stage('half filled');
    await live(m);
    expect(await statesOf(m, 'size', 'tag')).toEqual({ size: 'live ready', tag: 'live none' });
    await stage('live', true);
    await stripped(m);
    await stage('stripped', true);
    for (const row of (await rowsById(m)).values()) expect(row.extra).toEqual({});
    const { progress, last_error } = await placementOf(m.db, type);
    expect(progress).not.toHaveProperty('strip');
    expect(progress).not.toHaveProperty('stripping');
    expect(progress).not.toHaveProperty('filled');
    expect(last_error).toBeNull();
    expect(await workOf(m)).toEqual({ work: false });
    // Nothing is missing any more: not even an audit row is written.
    const before = await tracesOf(m.db, type);
    expect((await requestFields(ahead(m), m.schema)).wrote).toBe(false);
    expect(await tracesOf(m.db, type)).toEqual(before);
  }, 180_000);

  it('writers during the backfill lose nothing', async () => {
    const m = await manyItems(200);
    const { model, store, type } = m;
    await added(m);
    const ids = [...model.keys()];
    let done = false;
    let saves = 0;
    /** One writer for each share of the records, so none waits for the version of another. */
    const writer = async (share: number) => {
      const own = ids.filter((_, i) => i % 4 === share);
      for (let n = share; !done; n += 1) {
        const id = own[(n * 7) % own.length] as string;
        const next = n % 3 === 0 ? EMPTY : itemOf(1_000 + n);
        const row = await store.get(type.id, id);
        await store.update(type.id, id, {
          expectedVersion: row?.version as number,
          values: vals(type, next),
        });
        model.set(id, next);
        if (n % 5 === 0) {
          const made = itemOf(2_000 + n);
          model.set((await store.create(type.id, { values: vals(type, made) })).id, made);
        }
        saves += 1;
      }
    };
    const writers = [0, 1, 2, 3].map(writer);
    /** Lets the writers save before the next slice. */
    const saved = async (n: number) => {
      const goal = saves + n;
      while (saves < goal) await Promise.race([new Promise((r) => setTimeout(r, 5)), ...writers]);
    };
    try {
      let more = true;
      // A fence that is not granted in time under constant saves is asked again.
      while (more) {
        let left = 2;
        const budget = { remainingMs: () => 60_000, expired: () => left-- <= 0 };
        more = (await fillSlice(ahead(m, 0, { budget }))).more;
        await saved(6);
      }
      for (const run of [fillSlice, stripSlice]) {
        while ((await run(ahead(m, SETTLED))).more) await saved(2);
        await saved(6);
      }
    } finally {
      done = true;
      await Promise.all(writers);
    }
    expect(await statesOf(m, 'size')).toEqual({ size: 'live ready' });
    await stripped(m);
    for (const [id, i] of model) {
      const row = await store.get(type.id, id);
      expect(row?.values).toEqual(vals(type, present(doubled(i))));
    }
    for (const row of (await rowsById(m)).values()) expect(row.extra).toEqual({});
  }, 180_000);

  it('a value cleared while filling stays cleared', async () => {
    const m = await movedWith(item(), [
      ['size', 'number'],
      ['price', 'money'],
      ['tags', 'multiChoice', { options: [{ id: 'a' }] }],
    ]);
    const full = vals(m.type, { size: 5, price: eur(5), tags: ['a'] });
    const [a, b] = (await seed(m.db, m.type, [full, full])).map((r) => r.id) as [string, string];
    await added(m);
    await filling(m);
    const clear = (id: string) =>
      m.store.update(m.type.id, id, {
        expectedVersion: 1,
        values: vals(m.type, { size: null, price: null, tags: null }),
      });
    const cleared = async (id: string) => {
      expect((await m.store.get(m.type.id, id))?.values).toEqual({});
      expect(await listed(m, 'size', 'eq', 5)).not.toContain(id);
      expect(await listed(m, 'price', 'eq', eur(5))).not.toContain(id);
      expect((await rowsById(m)).get(id)).toMatchObject({
        extra: {},
        [col(m.type, 'size')]: null,
        [col(m.type, 'price')]: null,
        [`${col(m.type, 'price')}_currency`]: null,
        [col(m.type, 'tags')]: null,
      });
    };
    // Before its batch, and after it.
    await clear(a);
    await cleared(a);
    await fillSlice(ahead(m));
    expect((await rowsById(m)).get(b)).toMatchObject({ [col(m.type, 'size')]: 5, extra: full });
    await clear(b);
    for (const step of [async () => {}, () => live(m), () => stripped(m)]) {
      await step();
      for (const id of [a, b]) await cleared(id);
    }
  }, 60_000);

  it('a row without the key in extra keeps the value of its column', async () => {
    const m = await movedWith(item(), [
      ['size', 'number'],
      ['tag', 'text'],
    ]);
    const rows = await seed(m.db, m.type, [
      vals(m.type, { size: 1, tag: 'x' }),
      vals(m.type, { tag: 'y' }),
    ]);
    const [, only] = rows.map((r) => r.id) as [string, string];
    await added(m);
    await filling(m);
    await tamper(m, only, `${col(m.type, 'size')} = 7`);
    const seven = async () => {
      expect((await m.store.get(m.type.id, only))?.values).toEqual(
        vals(m.type, { size: 7, tag: 'y' }),
      );
      expect(await listed(m, 'size', 'eq', 7)).toEqual([only]);
    };
    await seven();
    // The key of the other field is there, so the row itself is written.
    await live(m);
    await seven();
    await stripped(m);
    await seven();
  }, 60_000);

  it('a value cleared after live and before the strip stays cleared', async () => {
    const target = jsonType('target', [['name', 'text']]);
    const line = jsonType('line', [['amount', 'number']]);
    const base = item();
    const m = await movedWith(
      base,
      [
        ['size', 'number'],
        ['note', 'text'],
        ['link', 'reference', { targetTypeId: target.id }],
        ['double', 'number', { computed: { formula: 'size * 2' } }],
        ['no', 'text'],
      ],
      [target, line],
    );
    const { type, db, store } = m;
    const F = (key: string) => fid(type, key);
    const to = (await store.create(target.id, { values: vals(target, { name: 't' }) })).id;
    const made = async (values: Record<string, unknown>) =>
      (await store.create(type.id, { values: vals(type, values) })).id;
    const [saved, linked] = [await made({ size: 5 }), await made({ link: to })];
    // Computed values that are stale, as before a recalculation: no size, but its double.
    const [owned, job, numbered] = (
      await seed(db, type, [
        vals(type, { double: 9 }),
        vals(type, { double: 9 }),
        vals(type, { no: '' }),
      ])
    ).map((r) => r.id) as [string, string, string];
    // Only its maker, who still owns it, gives a record to somebody else.
    await tamper(m, owned, 'created_by = $3::uuid, owner_id = $3::uuid', [USER]);
    await added(m);
    await live(m);
    const left = async (id: string, key: string) => F(key) in (await extraOf(m, id));
    for (const [id, key] of [
      [saved, 'size'],
      [saved, 'double'],
      [linked, 'link'],
      [owned, 'double'],
      [job, 'double'],
      [numbered, 'no'],
    ] as const) {
      expect(await left(id, key), `${key} is still in extra`).toBe(true);
    }

    /** The five places the store writes a row, each with a field it clears. */
    const paths: [name: string, id: string, key: string, was: unknown, run: () => unknown][] = [
      [
        'update',
        saved,
        'size',
        5,
        () =>
          store.update(type.id, saved, { expectedVersion: 1, values: vals(type, { size: null }) }),
      ],
      [
        'a delete rule',
        linked,
        'link',
        to,
        async () => {
          await store.remove(target.id, to, { expectedVersion: 1 });
          await applyDeleteRules(
            { db, schema: m.schema },
            { typeId: target.id, recordId: to, limit: 10 },
          );
        },
      ],
      [
        'a new owner',
        owned,
        'double',
        9,
        () =>
          setRecordOwner(depsOf(db, m.schema.types), type.id, owned, {
            expectedVersion: 1,
            ownerId: newId(),
          }),
      ],
      [
        'the job of computed values',
        job,
        'double',
        9,
        () =>
          write(db, (tx) =>
            writeComputed(tx, type, [{ id: job, values: { [F('double')]: null } }]),
          ),
      ],
    ];
    const gone = async (name: string, id: string, key: string, was: unknown) => {
      expect((await store.get(type.id, id))?.values, name).not.toHaveProperty(F(key));
      expect(await listed(m, key, 'eq', was), name).not.toContain(id);
      expect(await left(id, key), name).toBe(false);
    };
    for (const [name, id, key, was, run] of paths) {
      expect((await store.get(type.id, id))?.values[F(key)], name).toBe(was);
      await run();
      await gone(name, id, key, was);
      const version = (await store.get(type.id, id))?.version as number;
      if (version > 1) {
        const { entries } = await store.history(type.id, id);
        expect(entries[0]?.changes, name).toMatchObject({ [F(key)]: [was, null] });
      }
      // The next save is based on the version before, so it is merged over the cleared value.
      const merged = await store.update(type.id, id, {
        expectedVersion: 1,
        values: vals(type, { note: name }),
      });
      expect(merged.version, name).toBe(version + 1);
      expect(merged.values, name).not.toHaveProperty(F(key));
      await gone(name, id, key, was);
    }
    // The fill of numbers only ever sets: the empty text it finds does not come back.
    const withNumber = {
      ...type,
      fields: type.fields.map(
        (f): FieldDef => (f.key === 'no' ? { ...f, autoNumber: { prefix: 'N-', digits: 3 } } : f),
      ),
    };
    await fillNumbers(
      { db, schema: { types: [withNumber, target, line] } },
      { fieldId: F('no'), limit: 20 },
    );
    expect(await left(numbered, 'no')).toBe(false);
    expect((await store.get(type.id, numbered))?.values[F('no')]).toMatch(/^N-/);

    await stripped(m);
    for (const [name, id, key, was] of paths) await gone(name, id, key, was);
    for (const row of (await rowsById(m)).values()) expect(row.extra).toEqual({});
  }, 60_000);

  it('a late writer that still sees filling leaves no key behind the strip', async () => {
    const m = await movedWith(item(), [['size', 'number']]);
    const { type } = m;
    const [a, b] = (await seed(m.db, type, [vals(type, { size: 1 }), vals(type, { size: 2 })])).map(
      (r) => r.id,
    ) as [string, string];
    await added(m);
    await fillSlice(ahead(m));
    // A save that has begun, and read the placement, while the column is `filling`.
    let go = () => {};
    let begun = () => {};
    const waits = new Promise<void>((r) => {
      go = r;
    });
    const started = new Promise<void>((r) => {
      begun = r;
    });
    const slow = createRecordStore({
      ...depsOf(m.db, [type]),
      beforeWrite: async () => {
        begun();
        await waits;
      },
    });
    const late = slow.update(type.id, a, { expectedVersion: 1, values: vals(type, { size: 11 }) });
    await started;
    expect(await fillSlice(ahead(m, SETTLED))).toEqual({ more: false });
    expect(await statesOf(m, 'size')).toEqual({ size: 'live none' });
    // Not before the time after which that save must have ended.
    expect(await stripSlice(ahead(m))).toEqual({ more: false });
    expect(await extraOf(m, b)).toEqual(vals(type, { size: 2 }));
    go();
    await late;
    expect(await extraOf(m, a)).toEqual(vals(type, { size: 11 }));
    expect((await m.store.get(type.id, a))?.values).toEqual(vals(type, { size: 11 }));
    await stripped(m);
    expect(await extraOf(m, a)).toEqual({});
    expect(await extraOf(m, b)).toEqual({});
    expect(await listed(m, 'size', 'eq', 11)).toEqual([a]);
  }, 60_000);

  it('live waits until older transactions have ended', async () => {
    const m = await movedWith(item(), [['size', 'number']]);
    await seed(m.db, m.type, [vals(m.type, { size: 1 })]);
    await added(m);
    expect(await workOf(m)).toEqual({ work: true });
    await fillSlice(ahead(m));
    const waits = async () => {
      const { work, waitMs = 0 } = await workOf(m);
      expect(work).toBe(true);
      expect(waitMs).toBeGreaterThan(TYPE_MOVE_SETTLE_MS - 10_000);
      expect(waitMs).toBeLessThanOrEqual(TYPE_MOVE_SETTLE_MS);
    };
    await waits();
    const before = await placementOf(m.db, m.type);
    expect(await fillSlice(ahead(m, TYPE_MOVE_SETTLE_MS - 10_000))).toEqual({ more: false });
    expect(await placementOf(m.db, m.type)).toEqual(before);
    expect(await statesOf(m, 'size')).toEqual({ size: 'filling none' });
    await fillSlice(ahead(m, SETTLED));
    expect(await statesOf(m, 'size')).toEqual({ size: 'live none' });
    // The strip waits as long again.
    await waits();
    expect(await stripSlice(ahead(m, TYPE_MOVE_SETTLE_MS - 10_000))).toEqual({ more: false });
    expect((await placementOf(m.db, m.type)).progress.strip).toEqual([fid(m.type, 'size')]);
    await stripped(m);
    expect(await workOf(m)).toEqual({ work: false });
  }, 60_000);

  it('a field that joins while others are filled or stripped is filled and stripped whole', async () => {
    const n = 130;
    const m = await movedWith(wideType(FILLERS), [['one', 'number']]);
    const two = withFields(m.type, [['two', 'number']]);
    const rows = Array.from({ length: n }, (_, i) => vals(two, { one: i, two: i }));
    await seed(m.db, two, rows);
    await added(m);
    await slices(m, 2);
    expect((await placementOf(m.db, m.type)).progress.fillCursor).toBeDefined();
    const both: Moved = {
      ...m,
      type: two,
      schema: { types: [two] },
      store: storeOf(m.db, [two]),
    };
    await added(both);
    await fillSlice(ahead(both));
    for (const row of (await rowsById(both)).values()) {
      expect(row[col(two, 'two')]).toBe((row.extra as Values)[fid(two, 'two')]);
      expect(row[col(two, 'one')]).toBe((row.extra as Values)[fid(two, 'one')]);
    }
    await live(both);
    // A pass of the strip that has begun does not count for a field that comes later.
    const three = withFields(two, [['three', 'number']]);
    const all: Moved = { ...both, type: three, schema: { types: [three] } };
    const [first] = (await seed(m.db, three, [vals(three, { three: 1 })])).map((r) => r.id);
    await added(all);
    await fillSlice(ahead(all));
    let left = 1;
    const budget = { remainingMs: () => 60_000, expired: () => left-- <= 0 };
    expect(await stripSlice(ahead(all, SETTLED, { budget }))).toEqual({ more: true });
    await fillSlice(ahead(all, SETTLED));
    const { progress } = await placementOf(m.db, three);
    expect(progress.strip).toHaveLength(3);
    expect(progress.stripping?.fields).toHaveLength(2);
    await stripped(all);
    expect(await extraOf(all, first as string)).toEqual({});
    for (const row of (await rowsById(all)).values()) expect(row.extra).toEqual({});
  }, 60_000);

  it('a field to strip without a live column keeps its keys, says so and is no work for ever', async () => {
    const m = await movedWith(item(), [
      ['size', 'number'],
      ['tag', 'text'],
      ['no', 'text'],
    ]);
    const late = { size: 4, tag: 'a', no: 'N-1' };
    const [row] = await seed(m.db, m.type, [vals(m.type, { name: 'one', ...late })]);
    await added(m);
    await live(m);
    const [size, tag, no] = (['size', 'tag', 'no'] as const).map((key) => fid(m.type, key));
    const { progress } = await placementOf(m.db, m.type);
    expect([...(progress.strip ?? [])].sort()).toEqual([size, tag, no].sort());
    // No job can do either: one column row is gone, one is back at its backfill.
    await asMigrator(m.db, async (c) => {
      const [gone] = await c.query<{ row: object }>(
        `delete from tenant.record_type_columns c where c.type_id = $1::uuid and c.field_id = any($2::uuid[])
         returning to_jsonb(c) as row`,
        [m.type.id, [size]],
      );
      await c.query(
        `delete from tenant.record_type_columns c where c.type_id = $1::uuid and c.field_id = $2::uuid`,
        [m.type.id, tag],
      );
      await c.query(
        `insert into tenant.record_type_columns
         select (jsonb_populate_record(null::tenant.record_type_columns, $1::jsonb)).*`,
        [JSON.stringify({ ...gone?.row, field_id: tag, kind: 'text', state: 'filling' })],
      );
    });
    await stripped(m);
    const after = await placementOf(m.db, m.type);
    expect(after.progress).not.toHaveProperty('strip');
    expect(after.progress).not.toHaveProperty('stripping');
    expect(after.last_error).toMatchObject({ code: 'plan_mismatch' });
    expect([size, tag]).toContain((after.last_error as { fieldId: string }).fieldId);
    // The field whose column is live was stripped, the keys of the others are still there.
    expect(await extraOf(m, row?.id as string)).toEqual({
      [size as string]: 4,
      [tag as string]: 'a',
    });
    // What is left is the backfill of the one column, by its time.
    expect((await workOf(m, new Date(Date.now() + SETTLED))).work).toBe(true);
    await live(m);
    await stripped(m);
    expect(await workOf(m, new Date(Date.now() + SETTLED))).toEqual({ work: false });
    expect((await placementOf(m.db, m.type)).last_error).toMatchObject({ code: 'plan_mismatch' });
  }, 60_000);

  it('stopped at any batch it resumes', async () => {
    const m = await manyItems(120);
    await added(m);
    const batches = Math.ceil(120 / batchFor(FILLERS + LATE.length, 2_000));
    expect(batches).toBeGreaterThan(1);
    const { commit, changes } = dying(m.db);
    let deaths = 0;
    const untilDone = async (slice: typeof fillSlice, ms: number) => {
      for (;;) {
        try {
          if (!(await slice(ahead(m, ms, { commit: commit as never }))).more) return;
        } catch (error) {
          if (!(error instanceof Killed)) throw error;
          deaths += 1;
          await expectModel(m, m.model, `after ${deaths} stops`);
        }
        if (deaths > 100) throw new Error('it does not end');
      }
    };
    await untilDone(fillSlice, 0);
    await untilDone(fillSlice, SETTLED);
    await untilDone(stripSlice, SETTLED);
    // The step behind the fence, the batches and their end, `live`, the strip and its end.
    expect(changes()).toBe(1 + batches + 1 + 1 + batches + 1);
    expect(deaths).toBeGreaterThanOrEqual(2 * changes());
    expect(await statesOf(m, 'size', 'double')).toEqual({
      size: 'live ready',
      double: 'live none',
    });
    for (const row of (await rowsById(m)).values()) expect(row.extra).toEqual({});
    await expectModel(m, m.model, 'at the end');
  }, 180_000);

  it('versions and times do not change', async () => {
    const m = await movedWith(item(), [
      ['size', 'number'],
      ['price', 'money'],
    ]);
    const rows = await seed(
      m.db,
      m.type,
      [1, 2, 3].map((n) => vals(m.type, { name: `n${n}`, size: n, price: eur(n) })),
    );
    // A deleted record is filled too: it can be restored.
    const deleted = rows[2]?.id as string;
    await m.store.remove(m.type.id, deleted, { expectedVersion: 1 });
    const system = async () =>
      (await rawRows(m.db, m.type, m.table)).map((row) =>
        Object.fromEntries(
          Object.entries(row).filter(([name]) => name !== 'extra' && !name.startsWith('f_')),
        ),
      );
    const before = await system();
    expect(before[0]).toHaveProperty('updated_at');
    expect(before[0]).toHaveProperty('version');
    await added(m);
    await live(m);
    await stripped(m);
    expect(await system()).toEqual(before);
    expect((await rowsById(m)).get(deleted)).toMatchObject({
      extra: {},
      [col(m.type, 'size')]: 3,
      [col(m.type, 'price')]: 3,
      [`${col(m.type, 'price')}_currency`]: 'EUR',
    });
  }, 60_000);
});

// ---------- values that do not fit ----------

describe('a value that does not fit its column', () => {
  const spoiled = async () => {
    const m = await movedWith(item(), [
      ['size', 'number'],
      ['day', 'date'],
      ['tag', 'text'],
    ]);
    const rows = await seed(
      m.db,
      m.type,
      [1, 2, 3].map((n) => vals(m.type, { size: n, day: `2026-01-0${n}`, tag: `t${n}` })),
    );
    const ids = rows.map((r) => r.id).sort() as [string, string, string];
    const put = (id: string, key: string, value: unknown) =>
      tamper(m, id, `extra = r.extra || $3::jsonb`, [
        JSON.stringify({ [fid(m.type, key)]: value }),
      ]);
    return { m, ids, put };
  };

  it('a value that does not fit keeps the field in extra and says so', async () => {
    const { m, ids, put } = await spoiled();
    await put(ids[1], 'size', 'many');
    // Valid for the column, but it would read back as another text.
    await put(ids[2], 'day', '2026-1-3');
    await added(m);
    await live(m);
    expect(await statesOf(m, 'size', 'day', 'tag')).toEqual({
      size: 'filling none',
      day: 'filling none',
      tag: 'live none',
    });
    const { state, progress, last_error } = await placementOf(m.db, m.type);
    expect(state).toBe('moved');
    const [size, day] = [fid(m.type, 'size'), fid(m.type, 'day')];
    expect(progress.unfit).toEqual({
      [size]: { recordId: ids[1], at: expect.any(String) },
      [day]: { recordId: ids[2], at: expect.any(String) },
    });
    const named = last_error as { code: string; fieldId: string; recordId: string };
    expect(named).toEqual({
      code: 'value_not_castable',
      fieldId: named.fieldId,
      recordId: progress.unfit?.[named.fieldId]?.recordId,
    });
    // Served as before, from `extra`; saved as before, in both places.
    await stripped(m);
    expect((await m.store.get(m.type.id, ids[1]))?.values).toEqual({
      ...vals(m.type, { day: '2026-01-02', tag: 't2' }),
      [size]: 'many',
    });
    expect((await m.store.get(m.type.id, ids[2]))?.values[day]).toBe('2026-1-3');
    await m.store.update(m.type.id, ids[0], {
      expectedVersion: 1,
      values: vals(m.type, { size: 10 }),
    });
    expect((await m.store.get(m.type.id, ids[0]))?.values[size]).toBe(10);
    expect(await extraOf(m, ids[0])).toEqual(vals(m.type, { size: 10, day: '2026-01-01' }));
    // The audit row names neither the record nor the field nor the value.
    const { audit, events } = await tracesOf(m.db, m.type);
    expect(audit.some((a) => a.detail.code === 'value_not_castable')).toBe(true);
    for (const secret of ['many', ids[1], ids[2], size, day]) {
      expect(JSON.stringify([audit, events])).not.toContain(secret);
    }
  }, 60_000);

  it('a value that does not fit is tried again once a day and goes live when it was repaired', async () => {
    const { m, ids, put } = await spoiled();
    const size = fid(m.type, 'size');
    await put(ids[1], 'size', 'many');
    await added(m);
    await live(m);
    const DAY = TYPE_MOVE_UNFIT_RETRY_MS;
    const found = await placementOf(m.db, m.type);
    const at = Date.parse(found.progress.unfit?.[size]?.at as string);
    const on = (ms: number) => ahead(m, 0, { now: () => new Date(at + ms) });
    // Not within the day, however often it is asked.
    expect(await fillSlice(on(DAY - 1_000))).toEqual({ more: false });
    expect(await placementOf(m.db, m.type)).toEqual(found);
    // After a day once, and not again before the next.
    const tries = async () =>
      (await tracesOf(m.db, m.type)).audit.filter((a) => 'retried' in a.detail).length;
    expect(await fillSlice(on(DAY))).toEqual({ more: false });
    expect(await tries()).toBe(1);
    await fillSlice(on(DAY + 60_000));
    expect(await tries()).toBe(1);
    const again = await placementOf(m.db, m.type);
    expect(again.progress.unfit?.[size]).toEqual({
      recordId: ids[1],
      at: new Date(at + DAY).toISOString(),
    });
    expect(again.last_error).toEqual(found.last_error);
    expect(await statesOf(m, 'size')).toEqual({ size: 'filling none' });

    await m.store.update(m.type.id, ids[1], {
      expectedVersion: 1,
      values: vals(m.type, { size: 22 }),
    });
    await fillSlice(on(2 * DAY));
    expect(await statesOf(m, 'size')).toEqual({ size: 'live none' });
    const { progress, last_error } = await placementOf(m.db, m.type);
    expect(progress).not.toHaveProperty('unfit');
    expect(last_error).toBeNull();
    await stripped(m);
    expect((await rowsById(m)).get(ids[1])).toMatchObject({ [col(m.type, 'size')]: 22, extra: {} });
    expect((await rowsById(m)).get(ids[2])).toMatchObject({ [col(m.type, 'size')]: 3, extra: {} });
  }, 60_000);
});

// ---------- the plan and the indexes ----------

interface PlanNode {
  'Index Name'?: string;
  'Index Cond'?: string;
  Plans?: PlanNode[];
}
const nodesOf = (node: PlanNode): PlanNode[] => [node, ...(node.Plans ?? []).flatMap(nodesOf)];

/** The index scans of a list as the role of the app runs it, and the ids it answers. */
async function scansOf(m: Moved, key: string, value: unknown) {
  const scans: PlanNode[] = [];
  const watched = {
    ...m.db,
    read: (fn: (tx: TenantReadTx) => Promise<unknown>) =>
      m.db.read((tx) =>
        fn({
          ...tx,
          query: async (text: string, params: unknown[] = []) => {
            if (/ limit \$\d+/.test(text)) {
              const [who] = await tx.query('select current_user::text as role');
              expect(who).toEqual({ role: 'erp_client' });
              const [row] = await tx.query<{ 'QUERY PLAN': { Plan: PlanNode }[] }>(
                `explain (format json) ${text}`,
                params,
              );
              const plan = row?.['QUERY PLAN'][0]?.Plan;
              if (plan) scans.push(...nodesOf(plan).filter((n) => n['Index Cond']));
            }
            return tx.query(text, params);
          },
        } as TenantReadTx),
      ),
  } as TenantDb;
  const ids = await listed(m, key, 'eq', value, storeOf(watched, m.schema.types));
  return { ids, scans };
}

describe('the plan of a moved type', () => {
  it('a field flagged later gets its index and is used', async () => {
    const base = jsonType('item', [
      ['name', 'text'],
      ['code', 'text'],
      ['size', 'number'],
    ]);
    const m = await movedWith(base, []);
    const ids = (
      await seed(
        m.db,
        base,
        Array.from({ length: 3_000 }, (_, n) =>
          vals(base, { name: `name ${n}`, code: `code ${n}`, size: n }),
        ),
      )
    ).map((r) => r.id);
    const type = {
      ...base,
      fields: base.fields.map((f) => (f.key === 'code' ? { ...f, indexed: true } : f)),
    };
    const flagged: Moved = { ...m, type, schema: { types: [type] }, store: storeOf(m.db, [type]) };
    const code = fid(type, 'code');
    const usable = async () => [...(await m.db.read((tx) => readyIndexFields(tx, type, [code])))];
    const outcome = await requestFields(ahead(flagged), flagged.schema);
    expect(outcome.wrote).toBe(true);
    expect(await statesOf(flagged, 'code', 'size')).toEqual({
      code: 'live requested',
      size: 'live none',
    });
    expect((await planOf(flagged)).map((c) => c.indexed)).toEqual([false, true, false]);
    // Stopped after the first of its two indexes: it does not count as ready.
    const stop = new AbortController();
    const first = await phase(flagged, {
      signal: stop.signal,
      log: (line) => {
        if (/generated applied .*_index_/.test(line)) stop.abort();
      },
    });
    expect(first).toHaveLength(1);
    expect(await statesOf(flagged, 'code')).toEqual({ code: 'live requested' });
    expect(await usable()).toEqual([]);
    expect(await listed(flagged, 'code', 'eq', 'code 7')).toEqual([ids[7]]);
    expect(await phase(flagged)).toHaveLength(1);
    expect(await statesOf(flagged, 'code')).toEqual({ code: 'live ready' });
    expect(await usable()).toEqual([code]);
    await asMigrator(m.db, (c) => c.query(`analyze tenant."${m.table}"`));
    const { ids: found, scans } = await scansOf(flagged, 'code', 'code 7');
    expect(found).toEqual([ids[7]]);
    const own = scans.filter((s) => s['Index Name'] === `${m.table}_i2u`);
    expect(own.length).toBeGreaterThan(0);
    for (const scan of own) {
      expect(scan['Index Cond']).toMatch(new RegExp(`${col(type, 'code')}\\W.*= `));
    }
    // No longer flagged: the index stays, and nothing is asked.
    expect((await requestFields(ahead(m), m.schema)).wrote).toBe(false);
    expect(await statesOf(flagged, 'code')).toEqual({ code: 'live ready' });
  }, 120_000);

  it.each([
    ['', {}, 'none'],
    [', with its index', { indexed: true }, 'ready'],
  ])(
    'a formula over another type gets its column%s',
    async (_, more, index) => {
      const base = item();
      const line = jsonType('line', [
        ['parent', 'reference', { targetTypeId: base.id, indexed: true }],
        ['amount', 'number'],
      ]);
      const m = await movedWith(
        base,
        [['total', 'number', { ...more, computed: { formula: 'SUM(line.amount)', stored: true } }]],
        [line],
      );
      const { id } = await m.store.create(m.type.id, { values: vals(m.type, { name: 'a' }) });
      const add = (amount: number) =>
        m.store.create(line.id, { values: vals(line, { parent: id, amount }) });
      await add(2);
      await m.store.recompute(m.type.id, [id]);
      expect(await extraOf(m, id)).toEqual(vals(m.type, { total: 2 }));
      // A schema without the type is refused; the whole one plans the formula.
      expect(() => requestFields(ahead(m), { types: [line] })).toThrow('does not have the type');
      await added(m);
      expect(await statesOf(m, 'total')).toEqual({ total: `added ${index}` });
      await filling(m);
      await add(3);
      await m.store.recompute(m.type.id, [id]);
      expect((await rowsById(m)).get(id)).toMatchObject({
        [col(m.type, 'total')]: 5,
        extra: vals(m.type, { total: 5 }),
      });
      await live(m);
      await add(4);
      await m.store.recompute(m.type.id, [id]);
      expect((await rowsById(m)).get(id)).toMatchObject({ [col(m.type, 'total')]: 9, extra: {} });
      await stripped(m);
      expect(await listed(m, 'total', 'eq', 9)).toEqual([id]);
      expect((await m.store.get(m.type.id, id))?.version).toBe(1);
    },
    60_000,
  );

  it('the plan keeps the order of the old fields', async () => {
    const base = jsonType('item', [
      ['a', 'text', { indexed: true }],
      ['b', 'number'],
      ['c', 'date', { indexed: true }],
    ]);
    const m = await movedWith(base, [['d', 'number', { indexed: true }]]);
    // Published in another order, without one of the old fields and with one flagged.
    const [a, b, c, d] = m.type.fields as [FieldDef, FieldDef, FieldDef, FieldDef];
    const type = { ...m.type, fields: [d, c, { ...b, indexed: true }], labelFieldId: d.id };
    const now: Moved = { ...m, type, schema: { types: [type] } };
    await added(now);
    expect((await planOf(now)).map((x) => [x.fieldId, x.indexed])).toEqual([
      [a.id, true],
      [b.id, true],
      [c.id, true],
      [d.id, true],
    ]);
    const names = await asMigrator(m.db, (q) =>
      q.query<{ name: string; def: string }>(
        `select indexname as name, indexdef as def from pg_indexes
          where schemaname = 'tenant' and tablename = $1`,
        [m.table],
      ),
    );
    for (const [i, field] of [a, b, c, d].entries()) {
      const own = names.find((n) => n.name === `${m.table}_i${i + 1}`);
      expect(own?.def, field.key).toContain(`f_${field.id.replaceAll('-', '')}`);
    }
    expect(await statesOf({ ...now, type: m.type }, 'a', 'b', 'c', 'd')).toEqual({
      a: 'live ready',
      b: 'live ready',
      c: 'live ready',
      d: 'added ready',
    });
  }, 60_000);

  it('beyond 400 columns a field stays in extra', async () => {
    const m = await movedWith(wideType(399), [
      ['last', 'number'],
      ['over', 'number'],
    ]);
    const [row] = await seed(m.db, m.type, [
      ...named(m.type, 1).map((v) => ({ ...v, ...vals(m.type, { last: 1, over: 2 }) })),
    ]);
    const id = row?.id as string;
    await added(m);
    expect(await planOf(m)).toHaveLength(400);
    expect(await statesOf(m, 'last', 'over')).toEqual({ last: 'added none', over: 'none' });
    await live(m);
    await stripped(m);
    expect(await extraOf(m, id)).toEqual(vals(m.type, { over: 2 }));
    expect((await m.store.get(m.type.id, id))?.values).toMatchObject(
      vals(m.type, { last: 1, over: 2 }),
    );
    expect((await requestFields(ahead(m), m.schema)).wrote).toBe(false);
  }, 60_000);
});

// ---------- a field that takes another type ----------

/** `m` published again with other types for some fields, under the same ids. */
function retyped(m: Moved, types: Record<string, Partial<FieldDef> & Pick<FieldDef, 'type'>>) {
  const type: RecordTypeDef = {
    ...m.type,
    fields: m.type.fields.map((f): FieldDef => {
      const next = types[f.key];
      return next ? { id: f.id, key: f.key, ...next } : f;
    }),
  };
  return { ...m, type, schema: { types: [type] }, store: storeOf(m.db, [type]) };
}

describe('a field that takes another type under the same id', () => {
  const OPTIONS = { options: [{ id: 'a' }, { id: 'b' }] };
  const REF = newId();
  const TIME = '2026-03-01T10:11:12.345Z';
  /** Every kind of column, with the type its field takes, a value of each, and one more of the new. */
  const CASES: [string, FieldDef['type'], unknown, FieldDef['type'], unknown, unknown][] = [
    ['number_text', 'number', 1.5, 'text', '7', 'b'],
    ['text_number', 'text', 'old', 'number', 2.5, 3],
    ['text_date', 'text', 'old', 'date', '2026-02-28', '2026-03-01'],
    ['text_money', 'text', 'old', 'money', eur(5), eur(7)],
    ['money_number', 'money', eur(1), 'number', 4, 5],
    ['money_text', 'money', eur(1), 'text', '4', '5'],
    ['date_text', 'date', '2026-01-01', 'text', '2026-02-02', 'c'],
    ['date_time', 'date', '2026-01-01', 'dateTime', TIME, '2027-03-01T10:11:12.345Z'],
    ['time_date', 'dateTime', TIME, 'date', '2026-02-28', '2026-03-01'],
    ['bool_text', 'boolean', true, 'text', 'true', 'x'],
    ['tags_text', 'multiChoice', ['a'], 'text', 'a', 'b'],
    ['tags_number', 'multiChoice', ['a'], 'number', 1, 2],
    ['link_text', 'reference', REF, 'text', REF, 'x'],
    ['text_bool', 'text', 'old', 'boolean', false, true],
  ];
  const extras = CASES.map(
    ([key, type]): Extra => [key, type, type === 'multiChoice' ? OPTIONS : { indexed: true }],
  );
  const NEXT = Object.fromEntries(
    CASES.map(([key, , , type]) => [
      key,
      { type, ...(type === 'choice' ? OPTIONS : {}), indexed: true },
    ]),
  );
  const valuesOf = (m: Moved, at: 2 | 4 | 5) =>
    vals(m.type, Object.fromEntries(CASES.map((c) => [c[0], c[at]])));
  const none = (m: Moved) => vals(m.type, Object.fromEntries(CASES.map(([key]) => [key, null])));
  const save = async (m: Moved, id: string, values: Values) => {
    const row = await m.store.get(m.type.id, id);
    return m.store.update(m.type.id, id, { expectedVersion: row?.version as number, values });
  };
  const ids = (m: Moved) => CASES.map(([key]) => fid(m.type, key));
  const held = (m: Moved) => m.db.read((tx) => fieldsWithValues(tx, m.type, ids(m)));

  /** Saves, reads, filters, sorts and clears every field under its new type. */
  async function works(m: Moved, id: string, stage: string): Promise<void> {
    for (const at of [4, 5] as const) {
      const saved = await save(m, id, valuesOf(m, at) as Values);
      expect(saved.values, stage).toEqual(valuesOf(m, at));
      expect((await m.store.get(m.type.id, id))?.values, stage).toEqual(valuesOf(m, at));
      for (const c of CASES) {
        const what = `${stage}: ${c[0]}`;
        expect(await listed(m, c[0], 'eq', c[at]), what).toEqual([id]);
        const { rows } = await m.store.list({
          typeId: m.type.id,
          sort: [{ field: fid(m.type, c[0]), dir: 'asc' }],
        });
        expect(rows[0]?.id, what).toBe(id);
      }
    }
    const made = await m.store.create(m.type.id, { values: valuesOf(m, 4) as Values });
    expect(made.values, stage).toEqual(valuesOf(m, 4));
    // A deleted record holds its values too, so it is emptied first.
    await save(m, made.id, none(m));
    await m.store.remove(m.type.id, made.id, { expectedVersion: 2 });
    // Not claimed by the guard either: such a field has no index.
    const usable = await m.db.read((tx) => readyIndexFields(tx, m.type, ids(m)));
    expect([...usable], stage).toEqual([]);
  }

  it('is saved, read, filtered and sorted on a live column of the old kind', async () => {
    const m = await movedWith(jsonType('item', [['name', 'text'], ...extras]), []);
    const { id } = await m.store.create(m.type.id, { values: valuesOf(m, 2) as Values });
    await save(m, id, none(m));
    const now = retyped(m, NEXT);
    // What allows the new types: no record holds a value.
    expect(await held(now)).toEqual([]);
    expect((await requestFields(ahead(now), now.schema)).wrote).toBe(false);
    await works(now, id, 'live');
  }, 60_000);

  it('at every stage of its column, and with a run that was given the type before', async () => {
    const m = await movedWith(item(), extras);
    const { id } = await m.store.create(m.type.id, { values: valuesOf(m, 2) as Values });
    const now = retyped(m, NEXT);
    await added(m);
    await save(m, id, none(m));
    expect(await held(now)).toEqual([]);
    await works(now, id, 'added');
    await filling(now);
    await works(now, id, 'filling');
    // Its pass ends without a look at a value: none of them belongs into the column.
    expect(await fillSlice(ahead(now))).toEqual({ more: false });
    expect((await placementOf(m.db, now.type)).progress.unfit).toBeUndefined();
    await works(now, id, 'filled');
    expect(await fillSlice(ahead(now, SETTLED))).toEqual({ more: false });
    await works(now, id, 'live');
    // The strip was given the types from before: the only place of a value is left alone.
    await stripped(m);
    expect((await m.store.getMany(m.type.id, [id]))[0]?.values).toEqual(valuesOf(m, 5));
    await works(now, id, 'stripped');
    expect(await workOf(now)).toEqual({ work: false });
    // Emptied, a field takes its first type again and is served from its column.
    await save(now, id, none(now));
    expect(await held(m)).toEqual([]);
    await save(m, id, valuesOf(m, 2) as Values);
    expect(await extraOf(m, id)).toEqual({});
    expect((await m.store.get(m.type.id, id))?.values).toEqual(valuesOf(m, 2));
    for (const c of CASES) {
      if (c[1] !== 'multiChoice') expect(await listed(m, c[0], 'eq', c[2]), c[0]).toEqual([id]);
    }
  }, 60_000);

  it('a value that did not fit is forgotten with the type it had', async () => {
    const m = await movedWith(item(), [['size', 'number']]);
    const [row] = await seed(m.db, m.type, [vals(m.type, { size: 1 })]);
    const id = row?.id as string;
    await tamper(m, id, 'extra = $3::jsonb', [JSON.stringify(vals(m.type, { size: 'many' }))]);
    await added(m);
    await live(m);
    expect((await placementOf(m.db, m.type)).last_error).toMatchObject({
      code: 'value_not_castable',
    });
    const now = retyped(m, { size: { type: 'text' } });
    await save(m, id, vals(m.type, { size: null }));
    await save(now, id, vals(now.type, { size: 'many' }));
    await live(now);
    await stripped(now);
    const { progress, last_error } = await placementOf(m.db, m.type);
    expect(progress).not.toHaveProperty('unfit');
    expect(last_error).toBeNull();
    expect(await listed(now, 'size', 'eq', 'many')).toEqual([id]);
    expect(await workOf(now)).toEqual({ work: false });
  }, 60_000);

  it('a value that was copied into a column of the old kind is read until it is saved', async () => {
    // The type took its fields' new types before it was copied: a value that fits goes into the column.
    const extra: Extra[] = [
      ['day', 'text'],
      ['tag', 'multiChoice', OPTIONS],
      ['total', 'text', {}],
    ];
    const m = await movedWith(jsonType('item', [['name', 'text'], ...extra]), []);
    const now = retyped(m, {
      day: { type: 'date' },
      tag: { type: 'number' },
      total: { type: 'date', computed: { formula: 'day' } },
    });
    const values = vals(now.type, { day: '2026-02-28', tag: 3, total: '2026-02-28' });
    const ids: string[] = [];
    for (let n = 0; n < 2; n += 1) ids.push((await m.store.create(m.type.id, { values: {} })).id);
    const [a, b] = ids as [string, string];
    for (const id of ids) {
      await tamper(
        m,
        id,
        `${col(m.type, 'day')} = '2026-02-28', ${col(m.type, 'tag')} = '3', ${col(m.type, 'total')} = '2026-02-28'`,
      );
      expect((await now.store.get(m.type.id, id))?.values).toEqual(values);
    }
    await setComputedReady(m.db, now.type, ['total'], now.schema);
    expect(await listed(now, 'day', 'lte', '2026-03-01')).toEqual([a, b].sort());
    expect(await listed(now, 'tag', 'eq', 3)).toEqual([a, b].sort());
    await save(now, a, vals(now.type, { day: '2026-04-01', tag: null }));
    expect((await now.store.get(m.type.id, a))?.values).toEqual(
      vals(now.type, { day: '2026-04-01', total: '2026-04-01' }),
    );
    expect((await rowsById(m)).get(a)).toMatchObject({
      [col(m.type, 'day')]: null,
      [col(m.type, 'tag')]: null,
      [col(m.type, 'total')]: null,
    });
    // The job of computed values writes many rows in one statement of its own.
    await write(m.db, (tx) =>
      writeComputed(tx, now.type, [{ id: b, values: { [fid(m.type, 'total')]: null } }]),
    );
    expect((await now.store.get(m.type.id, b))?.values).toEqual(
      vals(now.type, { day: '2026-02-28', tag: 3 }),
    );
  }, 60_000);

  it('a long text that becomes a text asks for no index its column cannot have', async () => {
    const m = await movedWith(jsonType('item', [['note', 'longText']]), []);
    const now = retyped(m, { note: { type: 'text', indexed: true } });
    const { id } = await now.store.create(m.type.id, { values: vals(m.type, { note: 'a' }) });
    expect((await requestFields(ahead(now), now.schema)).wrote).toBe(false);
    expect(await statesOf(now, 'note')).toEqual({ note: 'live none' });
    expect(await listed(now, 'note', 'eq', 'a')).toEqual([id]);
  }, 60_000);
});
