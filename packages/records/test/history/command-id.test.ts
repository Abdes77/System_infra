// `commandIdOf` and `versionActorOf` (docs/design/part-08.md 2.33, 2.35, 4.5; step T08ES05): one
// read of a history row by its primary key, no value of the record. The `commandId` a save came
// with is given back for its version and null for a version saved without one; the actor of a
// version is its user id and, for a write of a support session, the staff member who was acting
// (chain F repair F4); a version, record or type the tenant does not have, a malformed id or
// version, and another tenant's record give null.
// `versionOfCommand` (docs/design/part-13.md 4.5; step T13BS03A) goes the other way: the version a
// command wrote, for its user only (or for no user), and also once the command log was swept.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  commandIdOf,
  createRecordStore,
  type RecordStore,
  versionActorOf,
  versionOfCommand,
} from '../../src/index.ts';
import { systemPolicy } from '../../src/system.ts';
import { byId, ruleSchema, STORAGES, typeIn } from '../links/delete-rules-fixture.ts';

const USER = newId();
const STAFF = newId();

describe.each(STORAGES)('commandIdOf and versionActorOf on %s storage', (storage) => {
  let tenant: TestTenant;
  let other: TestTenant;
  let db: TenantDb;
  const schema = ruleSchema();
  const type = typeIn(schema, storage);

  const storeOf = (
    d: TenantDb,
    userId: string | null,
    staffId: string | null = null,
  ): RecordStore =>
    createRecordStore({
      db: d,
      schema,
      policy: systemPolicy(),
      actor: { userId, staffId, requestId: 'test.command-id' },
    });

  beforeAll(async () => {
    tenant = await createTestTenant();
    other = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
    await purgeTenant(other.tenantId);
  });

  it('gives the command id of each version, null for a save without one', async () => {
    const s = storeOf(db, USER);
    const created = newId();
    const updated = newId();
    const row = await s.create(type.id, {
      values: byId(type, { text: 'one' }),
      commandId: created,
    });
    await s.update(type.id, row.id, {
      expectedVersion: 1,
      values: byId(type, { text: 'two' }),
      commandId: updated,
    });
    await s.update(type.id, row.id, { expectedVersion: 2, values: byId(type, { text: 'three' }) });
    expect(await commandIdOf(db, type.id, row.id, 1)).toBe(created);
    expect(await commandIdOf(db, type.id, row.id, 2)).toBe(updated);
    expect(await commandIdOf(db, type.id, row.id, 3)).toBeNull();
    expect(await commandIdOf(db, type.id, row.id, 4)).toBeNull();
    // A removal is a version too.
    await s.remove(type.id, row.id, { expectedVersion: 3, commandId: newId() });
    expect(await commandIdOf(db, type.id, row.id, 4)).not.toBeNull();
  });

  it('gives the user of a version, null for a system write, nothing for an unknown version', async () => {
    const byUser = await storeOf(db, USER).create(type.id, { values: byId(type, { text: 'u' }) });
    const bySystem = await storeOf(db, null).create(type.id, {
      values: byId(type, { text: 's' }),
    });
    expect(await versionActorOf(db, type.id, byUser.id, 1)).toEqual({
      userId: USER,
      staffId: null,
    });
    expect(await versionActorOf(db, type.id, bySystem.id, 1)).toEqual({
      userId: null,
      staffId: null,
    });
    expect(await versionActorOf(db, type.id, byUser.id, 2)).toBeNull();
    // A support session writes as the person; the version names the staff member beside them.
    await storeOf(db, USER, STAFF).update(type.id, byUser.id, {
      expectedVersion: 1,
      values: byId(type, { text: 'by support' }),
    });
    expect(await versionActorOf(db, type.id, byUser.id, 2)).toEqual({
      userId: USER,
      staffId: STAFF,
    });
    expect(await versionActorOf(db, type.id, byUser.id, 1)).toEqual({
      userId: USER,
      staffId: null,
    });
  });

  it('reads nothing of another tenant, and nothing for a malformed id or version', async () => {
    const commandId = newId();
    const theirs = await storeOf(getTenantDb(other.tenantId), USER).create(type.id, {
      values: byId(type, { text: 'theirs' }),
      commandId,
    });
    const otherDb = getTenantDb(other.tenantId);
    expect(await commandIdOf(otherDb, type.id, theirs.id, 1)).toBe(commandId);
    // The same ids read in this tenant: no row.
    expect(await commandIdOf(db, type.id, theirs.id, 1)).toBeNull();
    expect(await versionActorOf(db, type.id, theirs.id, 1)).toBeNull();
    for (const [t, r, v] of [
      ['not-a-uuid', theirs.id, 1],
      [type.id, 'x', 1],
      [type.id, theirs.id, 0],
      [type.id, theirs.id, 1.5],
      [type.id, theirs.id, 2 ** 31],
    ] as [string, string, number][]) {
      expect(await commandIdOf(otherDb, t, r, v)).toBeNull();
      expect(await versionActorOf(otherDb, t, r, v)).toBeNull();
    }
  });

  it('gives the version a command wrote, for its user and record only', async () => {
    const s = storeOf(db, USER);
    const [created, updated, unused] = [newId(), newId(), newId()];
    const row = await s.create(type.id, {
      values: byId(type, { text: 'one' }),
      commandId: created,
    });
    await s.update(type.id, row.id, { expectedVersion: 1, values: byId(type, { text: 'two' }) });
    await s.update(type.id, row.id, {
      expectedVersion: 2,
      values: byId(type, { text: 'three' }),
      commandId: updated,
    });
    const write = { typeId: type.id, recordId: row.id, userId: USER };
    const ask = (d: TenantDb, writes: Parameters<typeof versionOfCommand>[1]) =>
      d.read((tx) => versionOfCommand(tx, writes));
    // Several in one call, one of them never sent.
    expect(
      await ask(
        db,
        [created, updated, unused].map((commandId) => ({ ...write, commandId })),
      ),
    ).toEqual(
      new Map([
        [created, 1],
        [updated, 3],
      ]),
    );
    const one = { ...write, commandId: created };
    for (const other of [{ userId: newId() }, { recordId: newId() }, { typeId: newId() }]) {
      expect(await ask(db, [{ ...one, ...other }])).toEqual(new Map());
    }
    expect(await ask(getTenantDb(other.tenantId), [one])).toEqual(new Map());
    // A write of the system has no user, and is found for none only.
    const ofSystem = newId();
    await storeOf(db, null).update(type.id, row.id, {
      expectedVersion: 3,
      values: byId(type, { text: 'four' }),
      commandId: ofSystem,
    });
    const its = { ...write, userId: null, commandId: ofSystem };
    expect(await ask(db, [its])).toEqual(new Map([[ofSystem, 4]]));
    expect(await ask(db, [{ ...its, userId: USER }])).toEqual(new Map());
    expect(await ask(db, [{ ...one, userId: null }])).toEqual(new Map());
    expect(await ask(db, [{ ...one, recordId: 'x' }])).toEqual(new Map());
    expect(await ask(db, [])).toEqual(new Map());
  });
});
