// Link rules whose target lives in the table of the row itself, and a branch through a typed
// column (step T12CS05 review; docs/contracts/permissions.md §3.2, §4.3; design part 12, 2.9).
// The subquery's alias `r` shadows the row's alias only inside the subquery, so a type that
// points at itself (`parent`, `peers`) reads its own table twice in one statement: on `json`
// storage that is `tenant.records`, on `table` storage the type's own table. The stored row of
// `update` and `remove` is found and locked through the same condition. The sample `reference`
// field is a typed column on `table` storage and points at the `json` sample type.
import { ForbiddenError, getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AccessPolicy,
  type AccessRule,
  type FieldDef,
  NotFoundError,
  type RecordRow,
  type RecordStore,
  type SchemaView,
} from '../../src/index.ts';
import { systemPolicy } from '../../src/system.ts';
import { byId, eq, errorOf, f, rule, STORAGES, storeOf, typeIn, viaSchema } from './support.ts';

const PARENT = { json: newId(), table: newId() };
const PEERS = { json: newId(), table: newId() };

/** The link-rule schema with two fields more on each type, both pointing at the type itself. */
const selfSchema = (): SchemaView => ({
  types: viaSchema().types.map((t) => {
    const extra: FieldDef[] = [
      { id: PARENT[t.storage], key: 'parent', type: 'reference', targetTypeId: t.id },
      { id: PEERS[t.storage], key: 'peers', type: 'multiReference', targetTypeId: t.id },
    ];
    return { ...t, fields: [...t.fields, ...extra] };
  }),
});

describe.each(STORAGES)('link rules within one table, %s storage', (storage) => {
  const schema = selfSchema();
  const node = typeIn(schema, storage);
  const jsonType = typeIn(schema, 'json');
  let tenant: TestTenant;
  let db: TenantDb;
  let sys: RecordStore;
  const ids: Record<string, string> = {};
  const texts = ['Root', 'K1', 'K2', 'K3', 'K4', 'K5'] as const;

  /** Readable: the record `Root`, or a record that `key` points at a readable one of (one step). */
  const through = (key: string): AccessRule => ({
    allow: true,
    when: eq(f(node, 'text'), 'Root'),
    via: [{ field: f(node, key) }],
  });
  const policy = (key: string): AccessPolicy => {
    const grant = through(key);
    return { types: { [node.id]: rule({ read: grant, update: grant, delete: grant }) } };
  };
  const textOf = (row: RecordRow) => row.values[f(node, 'text')] as string;
  const allIds = () => texts.map((t) => ids[t] as string);
  const admitsExactly = async (p: AccessPolicy, admitted: string[]) => {
    const store = storeOf(db, schema, p);
    const sorted = [...admitted].sort();
    const listed = await store.list({
      typeId: node.id,
      sort: [{ field: f(node, 'text'), dir: 'asc' }],
    });
    expect(listed.rows.map(textOf)).toEqual(sorted);
    expect((await store.getMany(node.id, allIds())).map(textOf).sort()).toEqual(sorted);
    expect(Object.values(await store.labels(node.id, allIds())).sort()).toEqual(sorted);
    const counted = await store.totals({ typeId: node.id, measures: [{ fn: 'count' }] });
    expect(counted.groups.map((g) => g.values)).toEqual([[admitted.length]]);
    for (const t of texts) {
      const got = await store.get(node.id, ids[t] as string);
      expect(got === null ? null : textOf(got)).toBe(admitted.includes(t) ? t : null);
    }
  };

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    sys = storeOf(db, schema, systemPolicy());
    const make = async (text: string, values: Record<string, unknown> = {}) => {
      ids[text] = (await sys.create(node.id, { values: byId(node, { text, ...values }) })).id;
    };
    await make('Root');
    await make('K1', { parent: ids.Root });
    // Two steps from `Root`: never admitted.
    await make('K2', { parent: ids.K1 });
    await make('K3', { peers: [ids.K2, ids.Root] });
    await make('K4', { peers: [ids.K1] });
    await make('K5');
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('a reference branch to the own type reads the same table, one step only', async () => {
    await admitsExactly(policy('parent'), ['Root', 'K1']);
  });

  it('a multiReference branch to the own type reads the same table, one step only', async () => {
    await admitsExactly(policy('peers'), ['Root', 'K3']);
  });

  it('update and remove find and lock the stored row through the branch', async () => {
    const user = storeOf(db, schema, policy('parent'));
    const kid = await sys.create(node.id, {
      values: byId(node, { text: 'Kid', parent: ids.Root }),
    });
    const far = await sys.create(node.id, { values: byId(node, { text: 'Far', parent: kid.id }) });
    // Two steps away: the record does not exist for the caller.
    expect(
      await errorOf(() =>
        user.update(node.id, far.id, { expectedVersion: 1, values: byId(node, { number: 1 }) }),
      ),
    ).toBeInstanceOf(NotFoundError);
    expect(
      await errorOf(() => user.remove(node.id, far.id, { expectedVersion: 1 })),
    ).toBeInstanceOf(NotFoundError);
    const saved = await user.update(node.id, kid.id, {
      expectedVersion: 1,
      values: byId(node, { number: 7 }),
    });
    expect(saved.version).toBe(2);
    // Moved under a record that is not readable by its own `when`, the new row is refused.
    expect(
      await errorOf(() =>
        user.update(node.id, kid.id, {
          expectedVersion: 2,
          values: byId(node, { parent: ids.K1 }),
        }),
      ),
    ).toBeInstanceOf(ForbiddenError);
    const kept = await sys.get(node.id, kid.id);
    expect(kept?.version).toBe(2);
    expect(kept?.values[f(node, 'parent')]).toBe(ids.Root);
    await user.remove(node.id, kid.id, { expectedVersion: 2 });
    expect(await sys.get(node.id, kid.id)).toBeNull();
    expect(await sys.get(node.id, far.id)).not.toBeNull();
  });

  it('the multiReference branch finds and locks the stored row too', async () => {
    const user = storeOf(db, schema, policy('peers'));
    const peer = await sys.create(node.id, {
      values: byId(node, { text: 'Peer', peers: [ids.Root] }),
    });
    const saved = await user.update(node.id, peer.id, {
      expectedVersion: 1,
      values: byId(node, { number: 3 }),
    });
    expect(saved.version).toBe(2);
    expect(
      await errorOf(() =>
        user.update(node.id, peer.id, {
          expectedVersion: 2,
          values: byId(node, { peers: [ids.K1] }),
        }),
      ),
    ).toBeInstanceOf(ForbiddenError);
    expect((await sys.get(node.id, peer.id))?.values[f(node, 'peers')]).toEqual([ids.Root]);
    await user.remove(node.id, peer.id, { expectedVersion: 2 });
    expect(await sys.get(node.id, peer.id)).toBeNull();
  });

  it('a branch through the sample reference field (a typed column on table storage)', async () => {
    // The sample `reference` field points at the json sample type.
    const open = await sys.create(jsonType.id, { values: byId(jsonType, { text: 'Open' }) });
    const shut = await sys.create(jsonType.id, { values: byId(jsonType, { text: 'Shut' }) });
    const toOpen = await sys.create(node.id, {
      values: byId(node, { text: 'ToOpen', reference: open.id }),
    });
    const toShut = await sys.create(node.id, {
      values: byId(node, { text: 'ToShut', reference: shut.id }),
    });
    const read: AccessRule = {
      allow: true,
      when: eq(f(node, 'text'), 'Open'),
      via: [{ field: f(node, 'reference') }],
    };
    const target: AccessRule = { allow: true, when: eq(f(jsonType, 'text'), 'Open') };
    const p: AccessPolicy = {
      types: { [jsonType.id]: rule({ read: target }), [node.id]: rule({ read }) },
    };
    const store = storeOf(db, schema, p);
    expect(await store.get(node.id, toOpen.id)).not.toBeNull();
    expect(await store.get(node.id, toShut.id)).toBeNull();
    const listed = await store.list({ typeId: node.id });
    expect(listed.rows.map(textOf).sort()).toEqual(
      storage === 'json' ? ['Open', 'ToOpen'] : ['ToOpen'],
    );
  });
});
