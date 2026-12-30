// The delete rules `clear` and `cascade` (step T03S07; design part 03, D9 and section 4.2,
// "System writes"): after a record is deleted, `applyDeleteRules` finds the live records that point
// at it through the link rows and makes one system write per record: `clear` empties the field,
// `cascade` deletes the pointing record unless a `block` field protects it (then its field is
// emptied), a stale link row is pruned. The writes take no policy and carry the system actor. On
// both storage settings for the pointing record; the deleted record is of the `json` type.

import { type Actor, getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { testIndexTable } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AccessPolicy,
  applyDeleteRules,
  createRecordStore,
  DELETE_RULES_LIMIT_MAX,
  isLinkTarget,
  type ListQuery,
  type RecordStore,
  type SchemaView,
  type TypePolicy,
} from '../../src/index.ts';
import { tableOf } from '../../src/store/get.ts';
import { placedType } from '../../src/store/placement.ts';
import { systemPolicy } from '../../src/system.ts';
import {
  asOwner,
  byId,
  drainRules,
  fieldOf,
  ruleSchema,
  STORAGES,
  storedRow,
  TARGET_ID,
  typeIn,
} from './delete-rules-fixture.ts';

const USER = newId();
const DELETER = newId();

const errorOf = (fn: () => Promise<unknown>): Promise<unknown> =>
  fn().then(
    () => 'no error was thrown',
    (e: unknown) => e,
  );

describe.each(STORAGES)('delete rules for a pointing record on %s storage', (storage) => {
  let tenant: TestTenant;
  let db: TenantDb;
  const schema = ruleSchema();
  const type = typeIn(schema, storage);
  const target = typeIn(schema, 'json');
  const f = (key: string) => fieldOf(type, key);

  const store = (policy: AccessPolicy = systemPolicy(), actor: Partial<Actor> = {}): RecordStore =>
    createRecordStore({
      db,
      schema,
      policy,
      actor: { userId: USER, staffId: null, requestId: 'test.delete-rules', ...actor },
    });
  const newTarget = async (text = 'target') =>
    (await store().create(target.id, { values: byId(target, { text }) })).id;
  const point = async (values: Record<string, unknown>) =>
    (await store().create(type.id, { values: byId(type, { text: 'pointer', ...values }) })).id;
  const removeTarget = (id: string, s: RecordStore = store()) =>
    s.remove(target.id, id, { expectedVersion: 1 });
  const valuesOf = async (id: string) => (await store().get(type.id, id))?.values;
  const linksTo = (id: string) =>
    asOwner<{ from_record_id: string; field_id: string }>(
      tenant,
      `select from_record_id::text, field_id::text from tenant.record_links
       where to_record_id = $1::uuid order by from_record_id, field_id`,
      [id],
    );
  const drain = (id: string, options: Parameters<typeof drainRules>[3] = {}) =>
    drainRules(db, schema, { typeId: target.id, id }, options);

  /** Takes the values of the fields `keys` out of the stored row, without the store. */
  const forget = async (id: string, keys: readonly string[]) => {
    const placed = await db.read(async () => ({ type: placedType(type), table: tableOf(type) }));
    const json = placed.type.storage === 'json' ? 'data' : 'extra';
    const columns = keys.flatMap((k) => placed.type.fields.find((x) => x.key === k)?.column ?? []);
    const sets = [...columns.map((c) => `${c} = null`), `${json} = ${json} - $2::text[]`];
    await asOwner(tenant, `update ${placed.table} set ${sets.join(', ')} where id = $1::uuid`, [
      id,
      keys.map(f),
    ]);
  };
  /** Runs `run` in a tenant whose types are all in the shared record table: their index is the subject. */
  const inSharedTable = async (run: () => Promise<void>) => {
    const own = { tenant, db };
    tenant = await createTestTenant({ placement: 'shared' });
    db = getTenantDb(tenant.tenantId);
    try {
      await run();
    } finally {
      await purgeTenant(tenant.tenantId);
      ({ tenant, db } = own);
    }
  };

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('clear empties a reference, takes the id out of a multiReference, and an empty list becomes no value', async () => {
    const [t, other] = [await newTarget(), await newTarget()];
    const one = await point({ reference: t, many: [other, t] });
    const sole = await point({ many: [t] });
    await removeTarget(t);
    const run = await drain(t);
    expect(run.handled).toBe(2);
    expect(run.topics).toEqual(['record.updated', 'record.updated']);
    const v1 = await valuesOf(one);
    expect(v1?.[f('reference')]).toBeUndefined();
    expect(v1?.[f('many')]).toEqual([other]);
    expect(v1?.[f('text')]).toBe('pointer');
    expect((await valuesOf(sole))?.[f('many')]).toBeUndefined();
    expect(await storedRow(tenant, type, one)).toMatchObject({ deleted: false, version: 2 });
    // No link row to the deleted record is left; the row to the other target stays.
    expect(await linksTo(t)).toEqual([]);
    expect(await linksTo(other)).toEqual([{ from_record_id: one, field_id: f('many') }]);
  });

  it('cascade deletes the pointing record, through a reference and a multiReference', async () => {
    const t = await newTarget();
    const byOwner = await point({ owner: t });
    const byOwners = await point({ owners: [newId(), t] });
    const plain = await point({ text: 'unrelated' });
    await removeTarget(t);
    const run = await drain(t);
    expect(run.deleted.sort()).toEqual([byOwner, byOwners].sort());
    expect(await store().get(type.id, byOwner)).toBeNull();
    expect(await store().get(type.id, byOwners)).toBeNull();
    expect(await storedRow(tenant, type, byOwner)).toMatchObject({ deleted: true, version: 2 });
    expect(await storedRow(tenant, type, plain)).toMatchObject({ deleted: false, version: 1 });
    // The deleted record's own link rows are released, as `remove` does.
    const own = await asOwner(
      tenant,
      'select 1 from tenant.record_links where from_record_id = any($1::uuid[])',
      [[byOwner, byOwners]],
    );
    expect(own).toEqual([]);
  });

  it('cascade with a clear field on the same record deletes it in one write', async () => {
    const t = await newTarget();
    const both = await point({ owner: t, reference: t });
    await removeTarget(t);
    const run = await drain(t);
    expect(run.topics).toEqual(['record.deleted']);
    expect(await storedRow(tenant, type, both)).toMatchObject({ deleted: true, version: 2 });
  });

  it('a cascade target protected by block gets its field cleared instead', async () => {
    const t = await newTarget();
    const kept = await point({ owner: t, owners: [t], text: 'kept' });
    // `guard` points at the pointing type: this live record protects `kept` from a delete.
    await point({ guard: kept });
    await removeTarget(t);
    const run = await drain(t);
    expect(run.topics).toEqual(['record.updated']);
    expect(run.deleted).toEqual([]);
    const values = await valuesOf(kept);
    expect(values?.[f('owner')]).toBeUndefined();
    expect(values?.[f('owners')]).toBeUndefined();
    expect(values?.[f('text')]).toBe('kept');
    expect(await linksTo(t)).toEqual([]);
  });

  it('a cascade chain follows every record.deleted, and a cycle of cascades ends', async () => {
    const s = store();
    // A cycle among records of the target type: a -> b -> c -> a through `owner` (cascade).
    const [a, b, c] = [newId(), newId(), newId()];
    await s.create(target.id, { id: a, values: byId(target, { text: 'a' }) });
    await s.create(target.id, { id: b, values: byId(target, { text: 'b', owner: a }) });
    await s.create(target.id, { id: c, values: byId(target, { text: 'c', owner: b }) });
    await s.update(target.id, a, { expectedVersion: 1, values: byId(target, { owner: c }) });
    // And a record of the pointing type hanging off the cycle.
    const hanging = await point({ owners: [c] });
    await s.remove(target.id, a, { expectedVersion: 2 });
    const run = await drain(a);
    expect(run.deleted.sort()).toEqual([b, c, hanging].sort());
    for (const id of [a, b, c]) {
      expect(await storedRow(tenant, target, id)).toMatchObject({ deleted: true });
    }
    // `a` was deleted by the user and is not touched again: one version from the user's delete.
    expect(await storedRow(tenant, target, a)).toMatchObject({ version: 3, updated_by: USER });
    // Nothing more to do for any of them.
    const again = await Promise.all(
      [a, b, c].map((id) =>
        applyDeleteRules({ db, schema }, { typeId: target.id, recordId: id, limit: 10 }),
      ),
    );
    expect(again).toEqual([0, 0, 0].map(() => ({ handled: 0, more: false })));
  });

  it('pages across more than one page; a second run changes nothing', async () => {
    const t = await newTarget();
    const ids: string[] = [];
    for (let n = 0; n < 5; n++) ids.push(await point({ reference: t }));
    await removeTarget(t);
    const first = await applyDeleteRules(
      { db, schema },
      { typeId: target.id, recordId: t, limit: 2 },
    );
    expect(first).toEqual({ handled: 2, more: true });
    const run = await drain(t, { limit: 2 });
    expect(run).toMatchObject({ calls: 2, handled: 3 });
    for (const id of ids) {
      expect(await storedRow(tenant, type, id)).toMatchObject({ deleted: false, version: 2 });
    }
    const second = await drain(t, { limit: 2 });
    expect(second).toEqual({ calls: 1, handled: 0, deleted: [], topics: [] });
    for (const id of ids) expect(await storedRow(tenant, type, id)).toMatchObject({ version: 2 });
  });

  it('a link whose stored value no longer holds the target is pruned and the record left alone', async () => {
    const [t, other] = [await newTarget(), await newTarget()];
    const stale = await point({ reference: t, owner: t });
    // Changed without the store: the value no longer holds `t`, the link rows stay.
    await forget(stale, ['reference', 'owner']);
    expect(await linksTo(t)).toHaveLength(2);
    // Changed by a user between the read of the link row and the system write: the write sees
    // the change under its lock, writes nothing, and the record is planned again.
    const raced = await point({ many: [t, other] });
    let changed = false;
    await removeTarget(t);
    const run = await drain(t, {
      before: async (change) => {
        if (change.object.id !== raced || changed) return;
        changed = true;
        await store().update(type.id, raced, {
          expectedVersion: 1,
          values: byId(type, { many: [other] }),
        });
      },
    });
    expect(changed).toBe(true);
    expect(run.topics).toEqual(['records.link.pruned']);
    expect(await storedRow(tenant, type, stale)).toMatchObject({ deleted: false, version: 1 });
    expect(await storedRow(tenant, type, raced)).toMatchObject({ deleted: false, version: 2 });
    expect(await linksTo(t)).toEqual([]);
    const pruned = await asOwner<{ action: string; actor_user_id: string | null }>(
      tenant,
      `select action, actor_user_id::text from tenant.audit_log where object_id = $1`,
      [stale],
    );
    expect(pruned.map((r) => r.action).sort()).toEqual(['record.create', 'records.link.prune']);
    // No history row was written for the pruned record.
    const versions = await asOwner(
      tenant,
      'select version from tenant.record_versions where record_id = $1::uuid',
      [stale],
    );
    expect(versions).toHaveLength(1);
  });

  it('a value changed without its link row after the plan was made is pruned under the lock', async () => {
    const t = await newTarget();
    const late = await point({ reference: t });
    await removeTarget(t);
    // The link row is read and the write planned as a clear; before the write locks the row the
    // value loses the id without the store, so the link row is left behind.
    const seen: string[] = [];
    const run = await drain(t, {
      before: async (change) => {
        seen.push(change.action);
        if (seen.length > 1) return;
        await forget(late, ['reference']);
      },
    });
    // The clear found another plan under its lock and wrote nothing; the prune followed.
    expect(seen).toEqual(['record.update', 'records.link.prune']);
    expect(run.topics).toEqual(['records.link.pruned']);
    expect(await storedRow(tenant, type, late)).toMatchObject({ deleted: false, version: 1 });
    expect(await linksTo(t)).toEqual([]);
    const audits = await asOwner<{ action: string }>(
      tenant,
      'select action from tenant.audit_log where object_id = $1',
      [late],
    );
    expect(audits.map((r) => r.action).sort()).toEqual(['record.create', 'records.link.prune']);
    const versions = await asOwner(
      tenant,
      'select version from tenant.record_versions where record_id = $1::uuid',
      [late],
    );
    expect(versions).toHaveLength(1);
  });

  it('a pointing record the deleting user may not edit is changed with the system actor', async () => {
    const rule = (over: Partial<TypePolicy> = {}): TypePolicy => ({
      read: { allow: true },
      create: { allow: false },
      update: { allow: false },
      delete: { allow: true },
      hidden: [],
      readonly: [],
      ...over,
    });
    const t = await newTarget('mine');
    const theirs = await point({ text: 'theirs', reference: t });
    // On the json type the deleter may update nothing, on the table type not even read.
    const policy: AccessPolicy = {
      types: {
        [target.id]: rule(),
        ...(type.id === target.id
          ? {}
          : { [type.id]: rule({ read: { allow: false }, delete: { allow: false } }) }),
      },
    };
    const deleter = store(policy, { userId: DELETER });
    expect(
      await errorOf(() =>
        deleter.update(type.id, theirs, { expectedVersion: 1, values: byId(type, { text: 'x' }) }),
      ),
    ).toBeInstanceOf(Error);
    await removeTarget(t, deleter);
    await drain(t, { requestId: 'records.links.apply:delivery-1' });
    expect((await valuesOf(theirs))?.[f('reference')]).toBeUndefined();
    expect(await storedRow(tenant, type, theirs)).toMatchObject({ version: 2, updated_by: null });
    const audits = await asOwner<{ actor_user_id: string | null; request_id: string }>(
      tenant,
      `select actor_user_id::text, actor_staff_id::text, request_id from tenant.audit_log
       where object_id = $1 and action = 'record.update'`,
      [theirs],
    );
    expect(audits).toEqual([
      { actor_user_id: null, actor_staff_id: null, request_id: 'records.links.apply:delivery-1' },
    ]);
  });

  it('the system writes keep the search index and the record index, as update and remove do', () =>
    inSharedTable(async () => {
      // The same schema with the `reference` fields flagged `indexed`.
      const indexed: SchemaView = {
        types: schema.types.map((x) => ({
          ...x,
          fields: x.fields.map((fd) => (fd.type === 'reference' ? { ...fd, indexed: true } : fd)),
        })),
      };
      const s = createRecordStore({
        db,
        schema: indexed,
        policy: systemPolicy(),
        actor: { userId: USER, staffId: null, requestId: 'test.delete-rules' },
      });
      const t = await newTarget();
      const create = async (values: Record<string, unknown>) =>
        (await s.create(type.id, { values: byId(type, values) })).id;
      const cleared = await create({ text: 'clearme', reference: t });
      const cascaded = await create({ text: 'cascademe', owner: t });
      const entriesOf = (id: string) =>
        asOwner<{ field_id: string; v_id: string | null }>(
          tenant,
          `select field_id::text, v_id::text from ${testIndexTable()}
         where type_id = $1::uuid and record_id = $2::uuid order by field_id`,
          [type.id, id],
        );
      const searchRowsOf = (id: string) =>
        asOwner(
          tenant,
          'select 1 as n from tenant.search_index where type_id = $1::uuid and record_id = $2::uuid',
          [type.id, id],
        );
      expect(await entriesOf(cleared)).toEqual([{ field_id: f('reference'), v_id: t }]);
      expect(await entriesOf(cascaded)).toEqual([{ field_id: f('owner'), v_id: t }]);
      expect(await searchRowsOf(cleared)).toHaveLength(1);
      expect(await searchRowsOf(cascaded)).toHaveLength(1);
      const pointingAt = async () =>
        (
          await s.list({
            typeId: type.id,
            filter: {
              v: 1,
              root: { op: 'eq', left: { field: f('reference') }, right: { value: t } },
            },
          })
        ).rows.map((r) => r.id);
      expect(await pointingAt()).toEqual([cleared]);

      await removeTarget(t);
      const run = await drainRules(db, indexed, { typeId: target.id, id: t });
      expect(run.topics.sort()).toEqual(['record.deleted', 'record.updated']);
      // Cleared: the index entry of the emptied field is gone, and so is the filter hit; the
      // record is still found by its text.
      expect(await entriesOf(cleared)).toEqual([]);
      expect(await searchRowsOf(cleared)).toHaveLength(1);
      expect(await pointingAt()).toEqual([]);
      // Cascaded: a deleted record has no index entry and no search row.
      expect(await entriesOf(cascaded)).toEqual([]);
      expect(await searchRowsOf(cascaded)).toEqual([]);
    }));

  it('the system writes keep the search index and a filter, wherever the type lives', async () => {
    const t = await newTarget();
    const cleared = await point({ text: 'clearsearch', reference: t });
    const cascaded = await point({ text: 'cascadesearch', owner: t });
    const searched = async () =>
      (
        await asOwner<{ id: string }>(
          tenant,
          `select record_id::text as id from tenant.search_index
            where type_id = $1::uuid and record_id = any($2::uuid[])`,
          [type.id, [cleared, cascaded]],
        )
      ).map((r) => r.id);
    const pointing = async () => {
      const filter: ListQuery['filter'] = {
        v: 1,
        root: { op: 'eq', left: { field: f('reference') }, right: { value: t } },
      };
      return (await store().list({ typeId: type.id, filter })).rows.map((r) => r.id);
    };
    expect((await searched()).sort()).toEqual([cleared, cascaded].sort());
    expect(await pointing()).toEqual([cleared]);
    await removeTarget(t);
    await drain(t);
    // The cleared record is still found by its text, the deleted one is not.
    expect(await searched()).toEqual([cleared]);
    expect(await pointing()).toEqual([]);
  });

  it('changes nothing for a record that is not deleted, an unknown record or type, or a type nothing targets', async () => {
    const t = await newTarget();
    const pointer = await point({ reference: t, owner: t });
    const nothing = { handled: 0, more: false };
    // The target is still live: a forged `record.deleted` changes nothing.
    expect(
      await applyDeleteRules({ db, schema }, { typeId: target.id, recordId: t, limit: 5 }),
    ).toEqual(nothing);
    expect(
      await applyDeleteRules({ db, schema }, { typeId: target.id, recordId: newId(), limit: 5 }),
    ).toEqual(nothing);
    expect(
      await applyDeleteRules({ db, schema }, { typeId: newId(), recordId: t, limit: 5 }),
    ).toEqual(nothing);
    expect(
      await applyDeleteRules(
        { db, schema },
        { typeId: 'not an id' as string, recordId: t, limit: 5 },
      ),
    ).toEqual(nothing);
    // The table type is targeted by its own `guard` only; the json type by every link field.
    expect(isLinkTarget(schema, target.id)).toBe(true);
    expect(
      isLinkTarget({ types: schema.types.map((x) => ({ ...x, fields: [] })) }, target.id),
    ).toBe(false);
    expect(isLinkTarget(schema, newId())).toBe(false);
    expect(await storedRow(tenant, type, pointer)).toMatchObject({ deleted: false, version: 1 });
    expect(await linksTo(t)).toHaveLength(2);
    for (const limit of [0, 1.5, DELETE_RULES_LIMIT_MAX + 1]) {
      expect(
        await errorOf(() =>
          applyDeleteRules({ db, schema }, { typeId: target.id, recordId: t, limit }),
        ),
      ).toBeInstanceOf(RangeError);
    }
  });

  it('a deleted record of another tenant is not found: its pointing records stay as they are', async () => {
    const other = await createTestTenant();
    try {
      const theirDb = getTenantDb(other.tenantId);
      const theirs = createRecordStore({
        db: theirDb,
        schema,
        policy: systemPolicy(),
        actor: { userId: USER, staffId: null, requestId: 'test.delete-rules' },
      });
      const t = (await theirs.create(target.id, { values: byId(target, { text: 'theirs' }) })).id;
      const pointer = (await theirs.create(type.id, { values: byId(type, { owner: t }) })).id;
      await theirs.remove(target.id, t, { expectedVersion: 1 });
      // Run in this tenant with their ids: nothing is found here.
      expect(
        await applyDeleteRules({ db, schema }, { typeId: target.id, recordId: t, limit: 5 }),
      ).toEqual({ handled: 0, more: false });
      expect((await theirs.get(type.id, pointer))?.version).toBe(1);
      // In their own tenant the rule applies.
      expect(
        await applyDeleteRules(
          { db: theirDb, schema },
          { typeId: target.id, recordId: t, limit: 5 },
        ),
      ).toEqual({ handled: 1, more: false });
      expect(await theirs.get(type.id, pointer)).toBeNull();
    } finally {
      await purgeTenant(other.tenantId);
    }
  });
});

describe('the delete rules of the sample schema', () => {
  it('point the link fields at the json type, with the rules the tests rely on', () => {
    const schema = ruleSchema();
    for (const storage of STORAGES) {
      const t = typeIn(schema, storage);
      const rules = Object.fromEntries(
        t.fields
          .filter((x) => x.type === 'reference' || x.type === 'multiReference')
          .map((x) => [x.key, [x.targetTypeId === TARGET_ID, x.onDelete ?? 'clear']]),
      );
      expect(rules).toEqual({
        reference: [true, 'clear'],
        many: [true, 'clear'],
        owner: [true, 'cascade'],
        owners: [true, 'cascade'],
        guard: [storage === 'json', 'block'],
      });
    }
  });
});
