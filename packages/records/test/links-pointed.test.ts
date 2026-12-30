// `isPointedAt` and `liveAmong` (docs/design/part-40-core.md C19, 5.6; autobuild/SPEC.md Q40.160;
// step TIMPS2S02): whether a live record points at a record, whatever the delete rule of the field,
// and which ids are live records. Every case runs in a workspace of each record layout, with a
// `json` and a typed type on each side; the records are written by the store.
import { type Actor, commitChange, getTenantDb, type TenantDb, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createRecordStore,
  type FieldDef,
  isPointedAt,
  liveAmong,
  type RecordStore,
  type RecordTypeDef,
  type SchemaView,
  syncLinks,
} from '../src/index.ts';
import { systemPolicy } from '../src/system.ts';
import { sampleSchema } from '../src/testing.ts';
import { byId, fieldOf, STORAGES, type Storage, typeIn } from './links/delete-rules-fixture.ts';

const ACTOR: Actor = { userId: newId(), staffId: null, requestId: 'test.links-pointed' };
const LAYOUTS = ['legacy', 'split'] as const;
type Layout = (typeof LAYOUTS)[number];
const RULES = ['block', 'clear', 'cascade', 'none'] as const;
const KINDS = ['reference', 'multiReference'] as const;

/** The key of the link field of a kind and a delete rule that points at the type of a storage. */
const keyOf = (kind: (typeof KINDS)[number], rule: (typeof RULES)[number], to: Storage) =>
  `${kind === 'reference' ? 'one' : 'many'}_${rule}_${to}`;

/** The sample schema; each type has a link field of every kind and rule to itself and the other. */
const schema: SchemaView = (() => {
  const base = sampleSchema();
  const links = (): FieldDef[] =>
    STORAGES.flatMap((to) =>
      KINDS.flatMap((kind) =>
        RULES.map((rule) => ({
          id: newId(),
          key: keyOf(kind, rule, to),
          type: kind,
          targetTypeId: typeIn(base, to).id,
          ...(rule === 'none' ? {} : { onDelete: rule }),
        })),
      ),
    );
  return { types: base.types.map((t) => ({ ...t, fields: [...t.fields, ...links()] })) };
})();
const without = (typeId: string, fieldId: string): SchemaView => ({
  types: schema.types.map((t) =>
    t.id === typeId ? { ...t, fields: t.fields.filter((f) => f.id !== fieldId) } : t,
  ),
});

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

/** A database that must not be asked. */
const unasked: Pick<TenantDb, 'read'> = {
  read: () => Promise.reject(new Error('no query was expected')),
};
/** `db`, with the text of each statement noted in `sent`. */
const noting = (db: TenantDb, sent: string[]): Pick<TenantDb, 'read'> => ({
  read: (fn) =>
    db.read((tx) =>
      fn({
        tenantId: tx.tenantId,
        storage: tx.storage,
        query: (text, params) => {
          sent.push(text);
          return tx.query(text, params);
        },
      }),
    ),
});
/** Runs `work` in a write transaction of the workspace, which then goes back. */
const undone = async (layout: Layout, id: string, work: (tx: TenantWriteTx) => Promise<void>) => {
  const change = commitChange(spaces[layout].db, {
    actor: ACTOR,
    action: 'record.update',
    object: { kind: 'record', id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await work(tx);
      throw new Error('undone');
    },
    audit: () => ({}),
    events: () => [],
  });
  await expect(change).rejects.toThrow('undone');
};
/** The table the records of the type stand in. */
const tableIn = (layout: Layout, type: RecordTypeDef) =>
  `tenant.${type.storage === 'table' ? type.table : layout === 'split' ? 'records_v2' : 'records'}`;
/** Marks a record deleted without the store, so that its link rows stay. */
const markDeleted = async (layout: Layout, type: RecordTypeDef, id: string) => {
  const { tenantId } = spaces[layout];
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query(
      `update ${tableIn(layout, type)} set deleted_at = now()
        where tenant_id = $1::uuid and id = $2::uuid returning 1`,
      [tenantId, id],
    );
    const links = await c.query(
      `select 1 from tenant.record_links where tenant_id = $1::uuid and from_record_id = $2::uuid`,
      [tenantId, id],
    );
    await c.query('commit');
    expect(rows).toHaveLength(1);
    expect(links).not.toEqual([]);
  });
};

const SIDES = LAYOUTS.flatMap((layout) =>
  STORAGES.flatMap((from) => STORAGES.map((to) => ({ layout, from, to }))),
);

describe.each(SIDES)('isPointedAt: $layout layout, $from points at $to', ({ layout, from, to }) => {
  const pointing = typeIn(schema, from);
  const target = typeIn(schema, to);
  const elsewhere = layout === 'legacy' ? 'split' : 'legacy';
  const newTarget = async () =>
    (await spaces[layout].store.create(target.id, { values: byId(target, { text: 'target' }) })).id;
  const point = async (values: Record<string, unknown>, at: Layout = layout, id?: string) =>
    (
      await spaces[at].store.create(pointing.id, {
        ...(id ? { id } : {}),
        values: byId(pointing, { text: 'pointer', ...values }),
      })
    ).id;
  const asked = (id: string, view = schema, db: Pick<TenantDb, 'read'> = spaces[layout].db) =>
    isPointedAt(db, view, target.id, id);
  const block = keyOf('reference', 'block', to);

  it('false when nothing points at the record, also when it points at others', async () => {
    const id = await newTarget();
    const other = await newTarget();
    await point({ [block]: other });
    expect(await asked(id)).toBe(false);
    expect(await asked(other)).toBe(true);
    expect(await asked(newId())).toBe(false);
  });

  it.each(KINDS.flatMap((kind) => RULES.map((rule) => ({ kind, rule }))))(
    'true for a $kind with the rule $rule, until it is emptied',
    async ({ kind, rule }) => {
      const { store } = spaces[layout];
      const [id, other] = [await newTarget(), await newTarget()];
      const key = keyOf(kind, rule, to);
      const pointer = await point({ [key]: kind === 'reference' ? id : [other, id] });
      expect(await asked(id)).toBe(true);
      await store.update(pointing.id, pointer, {
        expectedVersion: 1,
        values: byId(pointing, { [key]: kind === 'reference' ? null : [other] }),
      });
      expect(await asked(id)).toBe(false);
      expect(await asked(other)).toBe(kind === 'multiReference');
    },
  );

  it('false once the pointing record is deleted, also when its link rows stand', async () => {
    const { store } = spaces[layout];
    const [id, second] = [await newTarget(), await newTarget()];
    const removed = await point({ [block]: id });
    const marked = await point({ [block]: second });
    expect([await asked(id), await asked(second)]).toEqual([true, true]);
    await store.remove(pointing.id, removed, { expectedVersion: 1 });
    await markDeleted(layout, pointing, marked);
    expect([await asked(id), await asked(second)]).toEqual([false, false]);
  });

  it('a record with the same id: itself does not count, one of another type does', async () => {
    const id = from === to ? newId() : await newTarget();
    await point({ [block]: id }, layout, id);
    expect(await asked(id)).toBe(from !== to);
    // Beside itself, another record counts.
    await point({ [block]: id });
    expect(await asked(id)).toBe(true);
  });

  it('false when the field, its type or its target left the schema, though the link stands', async () => {
    const id = await newTarget();
    await point({ [block]: id });
    const fieldId = fieldOf(pointing, block);
    expect(await asked(id)).toBe(true);
    expect(await asked(id, without(pointing.id, fieldId))).toBe(false);
    // Another field than the one that points is no reason either.
    const other = fieldOf(pointing, keyOf('reference', 'clear', to));
    expect(await asked(id, without(pointing.id, other))).toBe(true);
    const turned = STORAGES.find((s) => s !== to) as Storage;
    const retargeted: SchemaView = {
      types: schema.types.map((t) => ({
        ...t,
        fields: t.fields.map((f) =>
          f.id === fieldId ? { ...f, targetTypeId: typeIn(schema, turned).id } : f,
        ),
      })),
    };
    expect(await asked(id, retargeted)).toBe(false);
    if (from !== to) {
      expect(await asked(id, { types: [target] })).toBe(false);
    }
  });

  it("another workspace's record does not count", async () => {
    const id = await newTarget();
    await point({ [block]: id }, elsewhere);
    expect(await asked(id)).toBe(false);
    expect(await asked(id, schema, spaces[elsewhere].db)).toBe(true);
  });

  it('inside a transaction of the caller it sees the pointer that is not committed', async () => {
    const id = await newTarget();
    const pointer = await point({});
    const seen: boolean[] = [];
    await undone(layout, pointer, async (tx) => {
      await syncLinks(tx, pointing, pointer, { [fieldOf(pointing, block)]: [null, id] });
      seen.push(await asked(id, schema, { read: (fn) => fn(tx) }), await asked(id));
    });
    expect(seen).toEqual([true, false]);
    expect(await asked(id)).toBe(false);
  });
});

describe('isPointedAt: what it is asked', () => {
  const type = typeIn(schema, 'json');

  it('an unknown type and a malformed id: false, without a query', async () => {
    expect(await isPointedAt(unasked, schema, newId(), newId())).toBe(false);
    expect(await isPointedAt(unasked, schema, 'x', newId())).toBe(false);
    for (const id of ['', 'x', `${newId()} `]) {
      expect(await isPointedAt(unasked, schema, type.id, id)).toBe(false);
    }
    // A field may still name a type that left the schema: it is unknown all the same.
    const left: SchemaView = { types: schema.types.filter((t) => t.id !== type.id) };
    expect(await isPointedAt(unasked, left, type.id, newId())).toBe(false);
  });

  it.each(LAYOUTS)('%s layout: a link row under another type than its record', async (layout) => {
    // The records of every `json` type stand in one table, so the row's type and the record's are
    // both asked: a row that is not of the record it names is no pointer.
    const text: FieldDef = { id: newId(), key: 'text', type: 'text' };
    const beside: RecordTypeDef = {
      id: newId(),
      key: 'beside',
      storage: 'json',
      labelFieldId: text.id,
      fields: [text],
    };
    const both: SchemaView = { types: [type, beside] };
    const { db } = spaces[layout];
    const store = createRecordStore({ db, schema: both, policy: systemPolicy(), actor: ACTOR });
    const make = async (t: RecordTypeDef) =>
      (await store.create(t.id, { values: byId(t, { text: 'x' }) })).id;
    const [id, mine, theirs] = [await make(type), await make(type), await make(beside)];
    const change = { [fieldOf(type, keyOf('reference', 'block', 'json'))]: [null, id] } as const;
    const rows = [
      { from: type, pointer: mine, counts: true },
      { from: type, pointer: theirs, counts: false },
      { from: { ...type, id: beside.id }, pointer: mine, counts: false },
    ];
    for (const { from, pointer, counts } of rows) {
      const seen: boolean[] = [];
      await undone(layout, pointer, async (tx) => {
        await syncLinks(tx, from, pointer, { ...change });
        seen.push(await isPointedAt({ read: (fn) => fn(tx) }, both, type.id, id));
      });
      expect(seen).toEqual([counts]);
    }
  });

  it('one query per pointing type, ended at the first hit', async () => {
    const { db, store } = spaces.split;
    const { id } = await store.create(type.id, { values: byId(type, { text: 'target' }) });
    const sent: string[] = [];
    expect(await isPointedAt(noting(db, sent), schema, type.id, id)).toBe(false);
    expect(sent).toHaveLength(schema.types.length);
    const first = schema.types[0] as RecordTypeDef;
    const key = keyOf('multiReference', 'none', 'json');
    await store.create(first.id, { values: byId(first, { text: 'pointer', [key]: [id] }) });
    sent.length = 0;
    expect(await isPointedAt(noting(db, sent), schema, type.id, id)).toBe(true);
    expect(sent).toHaveLength(1);
  });
});

const CASES = LAYOUTS.flatMap((layout) => STORAGES.map((storage) => ({ layout, storage })));

describe.each(CASES)('liveAmong: $layout layout, $storage storage', ({ layout, storage }) => {
  const type = typeIn(schema, storage);
  const otherType = typeIn(schema, storage === 'json' ? 'table' : 'json');
  const make = async (t = type, at: Layout = layout) =>
    (await spaces[at].store.create(t.id, { values: byId(t, { text: 'x' }) })).id;

  it('gives the ids that are live records of the type, and no other', async () => {
    const { db, store } = spaces[layout];
    const [one, two, gone, unnamed] = [await make(), await make(), await make(), await make()];
    await store.remove(type.id, gone, { expectedVersion: 1 });
    const theirs = await make(otherType);
    const elsewhere = await make(type, layout === 'legacy' ? 'split' : 'legacy');
    const ids = [gone, two, 'x', theirs, elsewhere, one, newId(), '', two];
    const live = await liveAmong(db, schema, type.id, ids);
    expect(live).toEqual(new Set([one, two]));
    expect(live.has(unnamed)).toBe(false);
    expect(await liveAmong(db, schema, otherType.id, ids)).toEqual(new Set([theirs]));
    expect(await liveAmong(db, schema, type.id, [gone, theirs])).toEqual(new Set());
  });

  it('a record of another type in the same table is not live as this type', async () => {
    // Every `json` type stands in one table.
    const json = typeIn(schema, 'json');
    const text: FieldDef = { id: newId(), key: 'text', type: 'text' };
    const beside: RecordTypeDef = {
      id: newId(),
      key: 'beside',
      storage: 'json',
      labelFieldId: text.id,
      fields: [text],
    };
    const both: SchemaView = { types: [json, beside] };
    const { db } = spaces[layout];
    const store = createRecordStore({ db, schema: both, policy: systemPolicy(), actor: ACTOR });
    const { id } = await store.create(beside.id, { values: byId(beside, { text: 'x' }) });
    expect(await liveAmong(db, both, beside.id, [id])).toEqual(new Set([id]));
    expect(await liveAmong(db, both, json.id, [id])).toEqual(new Set());
  });

  it('one query for many ids; none, only malformed ones and an unknown type ask nothing', async () => {
    const id = await make();
    const sent: string[] = [];
    const many = [...Array.from({ length: 300 }, () => newId()), id];
    const db = noting(spaces[layout].db, sent);
    expect(await liveAmong(db, schema, type.id, many)).toEqual(new Set([id]));
    expect(sent).toHaveLength(1);
    expect(await liveAmong(unasked, schema, type.id, [])).toEqual(new Set());
    expect(await liveAmong(unasked, schema, type.id, ['x', ''])).toEqual(new Set());
    expect(await liveAmong(unasked, schema, newId(), [id])).toEqual(new Set());
  });

  it('inside a transaction of the caller it sees the delete that is not committed', async () => {
    const { db } = spaces[layout];
    const id = await make();
    const seen: number[] = [];
    await undone(layout, id, async (tx) => {
      await tx.query(
        `update ${tableIn(layout, type)} set deleted_at = now()
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, id],
      );
      const inside = await liveAmong({ read: (fn) => fn(tx) }, schema, type.id, [id]);
      seen.push(inside.size, (await liveAmong(db, schema, type.id, [id])).size);
    });
    expect(seen).toEqual([0, 1]);
  });
});
