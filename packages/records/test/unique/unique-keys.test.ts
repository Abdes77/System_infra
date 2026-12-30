// Unique keys kept by every write of the store (step T03S08; design part 03, D10 and section 4.2):
// once a field's state is `active`, a create, an update (merged or not), a delete and the system
// writes of the delete rules keep `tenant.record_unique_keys`, and a value another live record of
// the type holds is refused with `not_unique`, naming no record and no value. On both storage
// settings, with `unique` on every field type that may carry it.

import { getTenantDb, type TenantDb, type TestTenant, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { testFieldText, testRecordTable } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { reconcileFieldSettings } from '../../src/index.ts';
import {
  asOwner,
  byId,
  drainRules,
  errorOf,
  fieldOf,
  isNotUnique,
  keysOf,
  publishUnique,
  STORAGES,
  stateOf,
  storeOf,
  TARGET_ID,
  typeIn,
  UNIQUE_KEYS,
  uniqueSchema,
} from './fixture.ts';

/** A value no other test uses. */
const fresh = () => newId().slice(-12);

describe.each(STORAGES)('unique keys on %s storage', (storage) => {
  let tenant: TestTenant;
  let db: TenantDb;
  const schema = uniqueSchema();
  const type = typeIn(schema, storage);
  const target = typeIn(schema, 'json');
  const f = (key: string) => fieldOf(type, key);
  const store = () => storeOf(db, schema);
  const create = (values: Record<string, unknown>) =>
    store().create(type.id, { values: byId(type, values) });

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    await publishUnique(db, schema);
  }, 60_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('a reconcile starts a build for every unique field, and each build ends active', async () => {
    for (const t of schema.types) {
      for (const key of UNIQUE_KEYS) {
        expect(await stateOf(tenant, fieldOf(t, key))).toMatchObject({
          state: 'active',
          duplicates: 0,
          sample: [],
          finished: true,
        });
      }
      expect(await stateOf(tenant, fieldOf(t, 'owner'))).toBeUndefined();
    }
    // Nothing differs any more: nothing is started and nothing committed.
    expect(await reconcileFieldSettings({ db, schema })).toEqual([]);
  });

  it('50 parallel creates of one value give one record and 49 not_unique', async () => {
    const value = `race ${fresh()}`;
    const results = await Promise.allSettled(
      Array.from({ length: 50 }, () => create({ text: value })),
    );
    const made = results.filter((r) => r.status === 'fulfilled');
    const refused = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(made).toHaveLength(1);
    expect(refused).toHaveLength(49);
    for (const r of refused) expect(isNotUnique(r.reason, [f('text')])).toBe(true);
    const live = await asOwner(
      tenant,
      `select r.id from ${type.storage === 'json' ? testRecordTable() : 'tenant."rt_sample"'} r
       where r.type_id = $1::uuid and r.deleted_at is null and ${
         type.storage === 'json' ? testFieldText(f('text'), type.id) : 'r.c_text'
       } = $2`,
      [type.id, value],
    );
    expect(live).toHaveLength(1);
  }, 60_000);

  it('the refusal names no record and no value', async () => {
    const value = `Secret ${fresh()}`;
    const holder = await create({ text: value });
    const id = newId();
    const e = await errorOf(() =>
      store().create(type.id, { id, values: byId(type, { text: value.toUpperCase() }) }),
    );
    expect(e).toBeInstanceOf(ValidationError);
    const told = JSON.stringify({ ...(e as object), message: (e as Error).message });
    expect(JSON.parse(told).issues).toEqual([{ path: f('text'), code: 'not_unique' }]);
    for (const secret of [holder.id, id, value, value.toUpperCase(), value.toLowerCase()]) {
      expect(told).not.toContain(secret);
    }
    expect(await store().get(type.id, id)).toBeNull();
  });

  it('text, email, phone and url compare without case (and text in Unicode NFC)', async () => {
    const s = fresh();
    const pairs: [string, unknown, unknown][] = [
      ['text', `Ärger ${s}`, `ÄRGER ${s.toUpperCase()}`],
      ['email', `Anna.${s}@Example.com`, `anna.${s}@EXAMPLE.COM`],
      ['phone', `+1 (555) ${s.replace(/\D/g, '').padEnd(7, '1').slice(0, 7)}`, null],
      ['url', `https://Example.com/${s}/Page`, `https://example.com/${s.toUpperCase()}/page`],
    ];
    for (const [key, first, second] of pairs) {
      await create({ [key]: first });
      const again = second ?? String(first).replace(/[\s()]/g, '');
      const e = await errorOf(() => create({ [key]: again }));
      expect(isNotUnique(e, [f(key)]), `${key}: ${String(e)}`).toBe(true);
    }
  });

  it('number, date and reference are unique as stored', async () => {
    const n = Number.parseInt(fresh().replace(/\D/g, '').slice(0, 8) || '7', 10) + 0.5;
    await create({ number: n, date: '2031-05-06' });
    expect(isNotUnique(await errorOf(() => create({ number: n })), [f('number')])).toBe(true);
    expect(isNotUnique(await errorOf(() => create({ date: '2031-05-06' })), [f('date')])).toBe(
      true,
    );
    const ref = newId();
    await create({ reference: ref });
    const e = await errorOf(() => create({ reference: ref.toUpperCase(), number: n }));
    // Every field that clashes is named, each once.
    expect(isNotUnique(e, [f('number'), f('reference')])).toBe(true);
    await create({ number: n + 1, date: '2031-05-07', reference: newId() });
  });

  it('an empty value is never a duplicate and holds no key', async () => {
    const ids = [
      (await create({})).id,
      (await create({ text: '   ', email: null })).id,
      (await create({ text: null, url: '' })).id,
    ];
    const keys = await asOwner(
      tenant,
      'select 1 from tenant.record_unique_keys where record_id = any($1::uuid[])',
      [ids],
    );
    expect(keys).toEqual([]);
  });

  it('a delete frees the key', async () => {
    const value = `freed ${fresh()}`;
    const first = await create({ text: value });
    expect(isNotUnique(await errorOf(() => create({ text: value })), [f('text')])).toBe(true);
    await store().remove(type.id, first.id, { expectedVersion: 1 });
    expect((await keysOf(tenant, f('text'))).includes(first.id)).toBe(false);
    const second = await create({ text: value });
    expect((await keysOf(tenant, f('text'))).includes(second.id)).toBe(true);
  });

  it('an update moves the key; a refused update writes nothing', async () => {
    const [v1, v2] = [`old ${fresh()}`, `new ${fresh()}`];
    const a = await create({ text: v1 });
    await store().update(type.id, a.id, { expectedVersion: 1, values: byId(type, { text: v2 }) });
    // The old value is free, the new one taken.
    const b = await create({ text: v1 });
    expect(isNotUnique(await errorOf(() => create({ text: v2 })), [f('text')])).toBe(true);
    const e = await errorOf(() =>
      store().update(type.id, b.id, { expectedVersion: 1, values: byId(type, { text: v2 }) }),
    );
    expect(isNotUnique(e, [f('text')])).toBe(true);
    expect((await store().get(type.id, b.id))?.version).toBe(1);
    // A save that changes another field leaves the key as it is.
    await store().update(type.id, b.id, {
      expectedVersion: 1,
      values: byId(type, { long_text: 'note' }),
    });
    expect(isNotUnique(await errorOf(() => create({ text: v1 })), [f('text')])).toBe(true);
    // Clearing the field frees the value.
    await store().update(type.id, b.id, { expectedVersion: 2, values: byId(type, { text: null }) });
    await create({ text: v1 });
  });

  it('a merged update moves the key too', async () => {
    const [v1, v2] = [`base ${fresh()}`, `merged ${fresh()}`];
    const a = await create({ text: v1 });
    await store().update(type.id, a.id, {
      expectedVersion: 1,
      values: byId(type, { long_text: 'other' }),
    });
    // Based on version 1: merged, as no save since changed `text`.
    const merged = await store().update(type.id, a.id, {
      expectedVersion: 1,
      values: byId(type, { text: v2 }),
    });
    expect(merged.version).toBe(3);
    await create({ text: v1 });
    expect(isNotUnique(await errorOf(() => create({ text: v2 })), [f('text')])).toBe(true);
  });

  it('a cascade delete frees the key', async () => {
    const value = `cascade ${fresh()}`;
    const t = await store().create(target.id, { values: {} });
    const pointer = await create({ text: value, owner: t.id });
    await store().remove(target.id, t.id, { expectedVersion: 1 });
    expect(isNotUnique(await errorOf(() => create({ text: value })), [f('text')])).toBe(true);
    const run = await drainRules(db, schema, { typeId: TARGET_ID, id: t.id });
    expect(run.deleted).toEqual([pointer.id]);
    expect((await keysOf(tenant, f('text'))).includes(pointer.id)).toBe(false);
    await create({ text: value });
  });

  it('a job clear of a unique reference field removes its key', async () => {
    const t = await store().create(target.id, { values: {} });
    const pointer = await create({ reference: t.id });
    await store().remove(target.id, t.id, { expectedVersion: 1 });
    expect(isNotUnique(await errorOf(() => create({ reference: t.id })), [f('reference')])).toBe(
      true,
    );
    const run = await drainRules(db, schema, { typeId: TARGET_ID, id: t.id });
    expect(run.topics).toEqual(['record.updated']);
    expect((await store().get(type.id, pointer.id))?.values[f('reference')]).toBeUndefined();
    expect((await keysOf(tenant, f('reference'))).includes(pointer.id)).toBe(false);
    await create({ reference: t.id });
  });

  it('keys are per tenant: another tenant may hold the same value', async () => {
    const value = `tenant ${fresh()}`;
    const mine = await create({ text: value });
    const other = await createTestTenant();
    try {
      const otherDb = getTenantDb(other.tenantId);
      await publishUnique(otherDb, schema);
      const theirs = await storeOf(otherDb, schema).create(type.id, {
        values: byId(type, { text: value }),
      });
      expect(theirs.id).not.toBe(mine.id);
      expect(await keysOf(other, f('text'))).toEqual([theirs.id]);
      expect((await keysOf(tenant, f('text'))).includes(theirs.id)).toBe(false);
    } finally {
      await purgeTenant(other.tenantId);
    }
  }, 60_000);
});
