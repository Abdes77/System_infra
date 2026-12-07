// Frozen contract test: docs/contracts/permissions.md §4 (R9, R10, R23, R33). What a policy changes
// for every write through the record store, on both storage settings: values for hidden and
// read-only fields ignored and the stored ones kept, conditions checked against the stored and
// against the new row, the order of refusals, conflict replies without hidden fields, and no
// row, audit row or event after a refusal.
import { ForbiddenError, getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import {
  type AccessPolicy,
  ConflictError,
  createRecordStore,
  NotFoundError,
  type RecordStore,
  type RecordTypeDef,
  type ValuesPatch,
} from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { insertRawRecord, sampleSchema } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import {
  actorOf,
  DENY,
  eq,
  errorOf,
  fieldId,
  issuesIn,
  OTHER,
  OWN,
  policyOf,
  STORAGES,
  sampleType,
  tableOf,
  UNKNOWN,
  USER,
  valuesById,
  when,
  without,
} from './support.ts';

const BROKEN = when(eq(UNKNOWN, { value: 'x' }));
const MONEY = { amount: 700, currency: 'EUR' };

describe.each(STORAGES)('write enforcement on %s storage', (storage) => {
  let tenant: TestTenant;
  let db: TenantDb;
  let type: RecordTypeDef;
  let typeId: string;
  const f = (key: string) => fieldId(type, key);
  // Values by short key; a wrong value on purpose is allowed here.
  const byId = (values: object) => valuesById(type, values) as ValuesPatch;
  const as = (policy: AccessPolicy, schema = sampleSchema()): RecordStore =>
    createRecordStore({ db, schema, policy, actor: actorOf(USER) });
  const sys = () => as(systemPolicy());
  const stored = (id: string) => sys().get(typeId, id);
  const seed = (values: object = {}, ownerId = USER) =>
    insertRawRecord(
      db,
      typeId,
      valuesById(type, { text: 'Kept', number: 5, choice: 'todo', money: MONEY, ...values }),
      { ownerId },
    );
  const todo = () => when(eq(f('choice'), { value: 'todo' }));
  const patch = (values: object, expectedVersion = 1) => ({
    expectedVersion,
    values: byId(values),
  });

  const admin = (text: string, params: unknown[] = []) =>
    inTenant('admin', tenant.target, tenant.tenantId, (c) => c.query(text, params));
  const trace = async () =>
    (
      await admin(`select (select count(*) from tenant.audit_log)::int as audit,
        (select count(*) from tenant.outbox)::int as outbox,
        (select count(*) from ${tableOf(type)})::int as records`)
    )[0];
  /** `changes` of the audit rows the store wrote for one record, oldest first. */
  const changesOf = async (id: string) =>
    (
      await admin(
        `select detail::text from tenant.audit_log
         where object_id = $1 and action <> 'record.raw_insert' order by at, id`,
        [id],
      )
    ).map((r) => JSON.parse(String(r.detail)).changes);
  /** Runs `fn`, which must be refused: it may leave no record, audit row or event (R33). */
  async function refused(fn: () => Promise<unknown>): Promise<unknown> {
    const before = await trace();
    const error = await errorOf(fn);
    expect(await trace(), 'nothing is left after a refusal').toEqual(before);
    return error;
  }

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    type = sampleType(storage);
    typeId = type.id;
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('update ignores values for hidden and read-only fields and keeps the stored ones (§4.1, R10)', async () => {
    const row = await seed();
    const store = as(policyOf(type, { hidden: [f('money')], readonly: [f('number')] }));
    // Neither value is validated: a wrong type is no issue.
    const saved = await store.update(
      typeId,
      row.id,
      patch({ text: 'New', money: 'x', number: 'y' }),
    );
    expect(saved).toMatchObject({ version: 2, updatedBy: USER });
    expect(saved.values).toEqual(byId({ text: 'New', number: 5, choice: 'todo' }));
    const kept = { ...row.values, [f('text')]: 'New' };
    expect((await stored(row.id))?.values).toEqual(kept);
    // Every key dropped: the save succeeds and adds 1 to the version.
    const again = await store.update(typeId, row.id, patch({ money: null, number: null }, 2));
    expect(again.version).toBe(3);
    expect((await stored(row.id))?.values).toEqual(kept);
    expect(await changesOf(row.id)).toEqual([{ [f('text')]: ['Kept', 'New'] }, {}]);
  });

  it('create ignores values for hidden and read-only fields (§4.1, §3.4, R10)', async () => {
    const store = as(policyOf(type, { hidden: [f('money')], readonly: [f('number')] }));
    const made = await store.create(typeId, {
      values: byId({ text: 'Made', money: 'x', number: 9 }),
    });
    expect(made.values).toEqual(byId({ text: 'Made' }));
    expect((await stored(made.id))?.values).toEqual(byId({ text: 'Made' }));
    expect(await changesOf(made.id)).toEqual([{ [f('text')]: [null, 'Made'] }]);
  });

  it('create is forbidden without the permission, before validation (§4.2, R9, R33)', async () => {
    const closed = [
      { types: {} },
      policyOf(type, { create: DENY }),
      policyOf(type, { create: BROKEN }),
    ];
    for (const policy of closed) {
      const create = () => as(policy).create(typeId, { values: byId({ text: 'No', number: 'x' }) });
      expect(await refused(create)).toBeInstanceOf(ForbiddenError);
    }
    const unknownType = () => as({ types: {} }).create(UNKNOWN, { values: {} });
    expect(await refused(unknownType)).toBeInstanceOf(NotFoundError);
  });

  it('create checks its condition against the new row, after validation (§4.2, R9)', async () => {
    const store = as(policyOf(type, { create: todo() }));
    const create = (s: RecordStore, values: object) => () =>
      s.create(typeId, { values: byId(values) });
    expect(await refused(create(store, { choice: 'doing' }))).toBeInstanceOf(ForbiddenError);
    expect(await refused(create(store, { text: 'No choice' }))).toBeInstanceOf(ForbiddenError);
    expect(issuesIn(await refused(create(store, { choice: 'nope' })))).toEqual([
      { path: f('choice'), code: 'unknown_option' },
    ]);
    expect(await create(store, { choice: 'todo' })()).toMatchObject({ version: 1 });
    // The new row belongs to the actor.
    const own = as(policyOf(type, { create: OWN }));
    expect(await create(own, { text: 'Mine' })()).toMatchObject({ ownerId: USER });
    // A locked field has no value in the new row, whatever was sent (§4.1).
    const locked = as(policyOf(type, { create: todo(), readonly: [f('choice')] }));
    expect(await refused(create(locked, { choice: 'todo' }))).toBeInstanceOf(ForbiddenError);
  });

  it('create is forbidden when a required field is hidden or read-only (§4.2)', async () => {
    const schema = sampleSchema();
    for (const field of schema.types.flatMap((t) => t.fields)) {
      if (field.key === 'number') field.required = true;
    }
    const values = byId({ text: 'Needs a number', number: 1 });
    for (const lock of [{ hidden: [f('number')] }, { readonly: [f('number')] }]) {
      const create = () => as(policyOf(type, lock), schema).create(typeId, { values });
      expect(await refused(create)).toBeInstanceOf(ForbiddenError);
    }
    expect((await as(policyOf(type), schema).create(typeId, { values })).values).toEqual(values);
  });

  it('the read rule does not limit create; the row comes back once (§4.2, §3.1)', async () => {
    const store = as(policyOf(type, { read: DENY }));
    const made = await store.create(typeId, { values: byId({ text: 'Drop box' }) });
    expect(made).toMatchObject({ version: 1, values: byId({ text: 'Drop box' }) });
    expect(await errorOf(() => store.get(typeId, made.id))).toBeInstanceOf(ForbiddenError);
  });

  it('update and remove do not find a record the caller cannot read (§4.3)', async () => {
    const theirs = await seed({}, OTHER);
    const unreadable = [
      policyOf(type, { read: OWN }),
      policyOf(type, { read: DENY }),
      { types: {} },
    ];
    for (const policy of unreadable) {
      const store = as(policy);
      const update = () => store.update(typeId, theirs.id, patch({ text: 'X' }));
      expect(await refused(update)).toBeInstanceOf(NotFoundError);
      const remove = () => store.remove(typeId, theirs.id, { expectedVersion: 1 });
      expect(await refused(remove)).toBeInstanceOf(NotFoundError);
    }
    expect(await stored(theirs.id)).toEqual(theirs);
  });

  it('update and remove check their rule against the stored row, before validation (§4.3, R9)', async () => {
    const mine = await seed();
    const theirs = await seed({}, OTHER);
    const attempts = (store: RecordStore, id: string) => [
      // Not valid and not the stored version: the rule is still the first refusal.
      () => store.update(typeId, id, patch({ number: 'x' }, 9)),
      () => store.remove(typeId, id, { expectedVersion: 9 }),
    ];
    const own = as(policyOf(type, { update: OWN, delete: OWN }));
    for (const attempt of attempts(own, theirs.id)) {
      expect(await refused(attempt)).toBeInstanceOf(ForbiddenError);
    }
    for (const rule of [DENY, BROKEN]) {
      for (const attempt of attempts(as(policyOf(type, { update: rule, delete: rule })), mine.id)) {
        expect(await refused(attempt)).toBeInstanceOf(ForbiddenError);
      }
    }
    expect(await stored(theirs.id)).toEqual(theirs);
    expect(await own.update(typeId, mine.id, patch({ text: 'Mine' }))).toMatchObject({
      version: 2,
    });
    await own.remove(typeId, mine.id, { expectedVersion: 2 });
    expect(await stored(mine.id)).toBeNull();
  });

  it('update checks its condition against the new row too, last (§4.3)', async () => {
    const store = as(policyOf(type, { update: todo(), delete: todo() }));
    const row = await seed();
    const update =
      (values: object, version = 1) =>
      () =>
        store.update(typeId, row.id, patch(values, version));
    expect(await refused(update({ choice: 'done', text: 'Moved' }))).toBeInstanceOf(ForbiddenError);
    expect(await refused(update({ choice: null }))).toBeInstanceOf(ForbiddenError);
    // Validation, then the version, then the new row.
    expect(issuesIn(await refused(update({ choice: 'nope' }, 7)))).toEqual([
      { path: f('choice'), code: 'unknown_option' },
    ]);
    expect(await refused(update({ choice: 'done' }, 7))).toBeInstanceOf(ConflictError);
    expect(await stored(row.id)).toEqual(row);
    expect(await update({ text: 'Stays a todo' })()).toMatchObject({ version: 2 });
    // remove has no new row: the stored one decides.
    await store.remove(typeId, row.id, { expectedVersion: 2 });
    expect(await stored(row.id)).toBeNull();
  });

  it('an update that takes the record out of the read condition still returns it (§4.5)', async () => {
    const store = as(policyOf(type, { read: todo() }));
    const row = await seed();
    const saved = await store.update(typeId, row.id, patch({ choice: 'done' }));
    expect(saved).toMatchObject({ id: row.id, version: 2, values: byId({ choice: 'done' }) });
    expect(await store.get(typeId, row.id)).toBeNull();
    const again = () => store.update(typeId, row.id, patch({ choice: 'todo' }, 2));
    expect(await refused(again)).toBeInstanceOf(NotFoundError);
  });

  it('a conflict reply carries the current row without hidden fields (§4.4, R23, R10)', async () => {
    const hidden = [f('money')];
    const store = as(policyOf(type, { hidden }));
    const row = await seed();
    const theirs = { text: 'Theirs', money: { amount: 999, currency: 'USD' } };
    const current = await sys().update(typeId, row.id, patch(theirs));
    const stale = [
      () => store.update(typeId, row.id, patch({ text: 'Mine' })),
      () => store.remove(typeId, row.id, { expectedVersion: 1 }),
    ];
    for (const attempt of stale) {
      const error = await refused(attempt);
      expect(error).toBeInstanceOf(ConflictError);
      expect((error as ConflictError).current).toEqual(without(current, hidden));
      expect((error as ConflictError).current).toEqual(await store.get(typeId, row.id));
    }
    expect(await stored(row.id)).toEqual(current);
  });
});
