// The states of a unique field and the build of its keys (step T03S08; design part 03, D10 and
// sections 4.2, 4.6): `reconcileFieldSettings` gives a newly unique field the state `building`
// and deletes the state row of a field that is no longer unique; `buildUniqueKeys` writes the keys
// of the existing records in pages after a cursor and ends `active`, or `failed` with the count
// and a sample of the duplicates (and the keys deleted); without a state row it deletes the keys.
// On both storage settings; each case has a tenant of its own.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { buildUniqueKeys, reconcileFieldSettings, UNIQUE_PAGE_MAX } from '../../src/index.ts';
import {
  asOwner,
  byId,
  drainBuild,
  errorOf,
  fieldOf,
  isNotUnique,
  keysOf,
  STORAGES,
  stateOf,
  storeOf,
  typeIn,
  uniqueSchema,
} from './fixture.ts';

describe.each(STORAGES)('the build of unique keys on %s storage', (storage) => {
  const plain = uniqueSchema([]);
  const unique = uniqueSchema(['text']);
  const type = typeIn(unique, storage);
  const text = fieldOf(type, 'text');
  const tenants: TestTenant[] = [];

  /** A tenant of its own, with records of the given texts made while `text` was not unique. */
  const world = async (texts: (string | null)[]) => {
    const tenant = await createTestTenant();
    tenants.push(tenant);
    const db: TenantDb = getTenantDb(tenant.tenantId);
    const ids: string[] = [];
    for (const value of texts) {
      ids.push(
        (await storeOf(db, plain).create(type.id, { values: byId(type, { text: value }) })).id,
      );
    }
    return { tenant, db, ids };
  };
  /** The outbox topics of the build in `tenant`, in order. */
  const topicsOf = async (tenant: TestTenant) =>
    (
      await asOwner<{ topic: string }>(
        tenant,
        `select topic from tenant.outbox where topic like 'records.unique.%' order by created_at, id`,
      )
    ).map((r) => r.topic);

  afterEach(async () => {
    for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
  });

  it('building, then active: pages after the cursor give every non-empty value a key', async () => {
    const { tenant, db, ids } = await world(['a', 'b', null, 'c', 'd']);
    const jobs = await reconcileFieldSettings({ db, schema: unique });
    // Only the field that is newly unique, on both types.
    expect(jobs).toEqual(
      unique.types
        .map((t) => ({ job: 'records.unique.build', fieldId: fieldOf(t, 'text') }))
        .sort((x, y) => x.fieldId.localeCompare(y.fieldId)),
    );
    expect(await stateOf(tenant, text)).toMatchObject({
      state: 'building',
      cursor: null,
      finished: false,
    });
    const sorted = [...ids].sort();
    expect(await buildUniqueKeys({ db, schema: unique }, { fieldId: text, limit: 2 })).toEqual({
      state: 'building',
      more: true,
    });
    expect(await stateOf(tenant, text)).toMatchObject({ state: 'building', cursor: sorted[1] });
    // While building, a save checks the keys written so far.
    const texts = ['a', 'b', null, 'c', 'd'];
    const built = sorted.slice(0, 2).map((id) => texts[ids.indexOf(id)]);
    const keyed = built.find((v) => v !== null);
    const e = await errorOf(() =>
      storeOf(db, unique).create(type.id, {
        values: byId(type, { text: String(keyed).toUpperCase() }),
      }),
    );
    expect(isNotUnique(e, [text])).toBe(true);
    expect(await drainBuild(db, unique, text, 2)).toBe(2);
    expect(await stateOf(tenant, text)).toMatchObject({
      state: 'active',
      duplicates: 0,
      sample: [],
      cursor: sorted[4],
      finished: true,
    });
    const withValue = ids.filter((_, i) => i !== 2).sort();
    expect(await keysOf(tenant, text)).toEqual(withValue);
    // Active: nothing more to do, and nothing committed for it.
    const before = await topicsOf(tenant);
    expect(await buildUniqueKeys({ db, schema: unique }, { fieldId: text, limit: 2 })).toEqual({
      state: 'active',
      more: false,
    });
    expect(await topicsOf(tenant)).toEqual(before);
    expect(before[0]).toBe('records.unique.reconciled');
    expect(before.slice(1).every((t) => t === 'records.unique.progress')).toBe(true);
    // The audit rows carry the system actor.
    const audit = await asOwner<{ action: string; actor_user_id: string | null }>(
      tenant,
      `select action, actor_user_id::text as actor_user_id from tenant.audit_log
       where action like 'records.unique.%' order by at`,
    );
    expect(audit.length).toBeGreaterThan(1);
    expect(audit.every((a) => a.actor_user_id === null)).toBe(true);
  }, 60_000);

  it('duplicates end failed with their count and a sample, and the keys are deleted', async () => {
    const { tenant, db, ids } = await world(['Same', 'same', 'SAME', 'pair', 'Pair', 'alone']);
    await reconcileFieldSettings({ db, schema: unique });
    await drainBuild(db, unique, text, 2);
    const state = await stateOf(tenant, text);
    expect(state).toMatchObject({ state: 'failed', duplicates: 3, finished: true });
    expect([...(state?.sample ?? [])].sort()).toEqual(ids.slice(0, 5).sort());
    expect(await keysOf(tenant, text)).toEqual([]);
    // Nothing is enforced on a failed field.
    await storeOf(db, unique).create(type.id, { values: byId(type, { text: 'alone' }) });
    expect(await keysOf(tenant, text)).toEqual([]);
  }, 60_000);

  it('the sample holds at most 20 record ids', async () => {
    const { tenant, db } = await world(Array.from({ length: 24 }, (_, i) => (i % 2 ? 'x' : 'X')));
    await reconcileFieldSettings({ db, schema: unique });
    await drainBuild(db, unique, text, 7);
    const state = await stateOf(tenant, text);
    expect(state).toMatchObject({ state: 'failed', duplicates: 23 });
    expect(new Set(state?.sample).size).toBe(20);
    expect(await keysOf(tenant, text)).toEqual([]);
  }, 60_000);

  it('a removed unique deletes the state row and the keys; values may repeat again', async () => {
    const { tenant, db, ids } = await world(['one', 'two', 'three']);
    await reconcileFieldSettings({ db, schema: unique });
    await drainBuild(db, unique, text);
    expect(await keysOf(tenant, text)).toEqual([...ids].sort());
    const jobs = await reconcileFieldSettings({ db, schema: plain });
    expect(jobs.map((j) => j.fieldId)).toContain(text);
    expect(await stateOf(tenant, text)).toBeUndefined();
    // Saves no longer touch the keys; the job deletes them.
    await storeOf(db, plain).create(type.id, { values: byId(type, { text: 'one' }) });
    expect(await buildUniqueKeys({ db, schema: plain }, { fieldId: text, limit: 1 })).toEqual({
      state: null,
      more: false,
    });
    expect(await keysOf(tenant, text)).toEqual([]);
    // Once none is left, a call commits nothing.
    const before = await asOwner(tenant, `select 1 from tenant.audit_log`);
    expect(await buildUniqueKeys({ db, schema: plain }, { fieldId: text, limit: 1 })).toEqual({
      state: null,
      more: false,
    });
    expect(await asOwner(tenant, `select 1 from tenant.audit_log`)).toHaveLength(before.length);
  }, 60_000);

  it('a field made unique again before its keys were deleted takes over the stale keys', async () => {
    const { tenant, db, ids } = await world(['old', 'kept']);
    await reconcileFieldSettings({ db, schema: unique });
    await drainBuild(db, unique, text);
    await reconcileFieldSettings({ db, schema: plain });
    // Not unique: the change leaves the key of `old` behind, held by a record that no longer
    // holds the value.
    await storeOf(db, plain).update(type.id, ids[0] as string, {
      expectedVersion: 1,
      values: byId(type, { text: 'new' }),
    });
    await reconcileFieldSettings({ db, schema: unique });
    await drainBuild(db, unique, text);
    expect(await stateOf(tenant, text)).toMatchObject({ state: 'active', duplicates: 0 });
    const s = storeOf(db, unique);
    const taker = await s.create(type.id, { values: byId(type, { text: 'OLD' }) });
    expect(await keysOf(tenant, text)).toEqual([...ids, taker.id].sort());
    const e = await errorOf(() => s.create(type.id, { values: byId(type, { text: 'New' }) }));
    expect(isNotUnique(e, [text])).toBe(true);
  }, 60_000);

  it('checks its input: the page size, and a field id that is no UUID', async () => {
    const db = getTenantDb(newId());
    for (const limit of [0, UNIQUE_PAGE_MAX + 1, 1.5]) {
      const e = await errorOf(() =>
        buildUniqueKeys({ db, schema: unique }, { fieldId: text, limit }),
      );
      expect(e).toBeInstanceOf(RangeError);
    }
    expect(
      await buildUniqueKeys({ db, schema: unique }, { fieldId: 'not a uuid', limit: 10 }),
    ).toEqual({ state: null, more: false });
  });
});
