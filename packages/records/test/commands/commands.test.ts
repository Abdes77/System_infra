// Repeat-safe writes (step T03S05; docs/contracts/records.md §6.14; design part 03, D6): a
// `create`, `update` or `remove` sent again with the same `commandId` by the same user for the
// same action and object writes nothing and answers as the first call would now, read through
// the caller's rules. Any other use of the id is `key_reused` and tells nothing of the first. A
// refused write leaves no claim; two equal requests at once give one write. Both storages.

import {
  type Actor,
  ForbiddenError,
  getTenantDb,
  type TenantDb,
  type TestTenant,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { testRecordTable } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AccessPolicy,
  type AccessRule,
  createRecordStore,
  type ExprNode,
  NotFoundError,
  type RecordStore,
  type RecordTypeDef,
  type TypePolicy,
} from '../../src/index.ts';
import { insertRawRecord, sampleSchema } from '../../src/testing.ts';

const STORAGES = ['json', 'table'] as const;
const USER = newId();
const OTHER = newId();
const ALLOW: AccessRule = { allow: true };
const when = (root: ExprNode): AccessRule => ({ allow: true, when: { v: 1, root } });
const OWN = when({ op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } });

const errorOf = (fn: () => Promise<unknown>): Promise<unknown> =>
  fn().then(
    () => 'no error was thrown',
    (e: unknown) => e,
  );
const issuesOf = (e: unknown) =>
  e instanceof ValidationError ? e.issues.map(({ path, code }) => ({ path, code })) : e;

describe.each(STORAGES)('repeat-safe writes on %s storage', (storage) => {
  let tenant: TestTenant;
  let db: TenantDb;
  let type: RecordTypeDef;

  const f = (key: string): string => {
    const field = type.fields.find((x) => x.key === key);
    if (!field) throw new Error(`no field ${key}`);
    return field.id;
  };
  const rule = (over: Partial<TypePolicy> = {}): TypePolicy => ({
    read: ALLOW,
    create: ALLOW,
    update: ALLOW,
    delete: ALLOW,
    hidden: [],
    readonly: [],
    ...over,
  });
  const policyOf = (over: Partial<TypePolicy> = {}): AccessPolicy => ({
    types: { [type.id]: rule(over) },
  });
  const store = (over: Partial<TypePolicy> = {}, actor: Partial<Actor> = {}): RecordStore =>
    createRecordStore({
      db,
      schema: sampleSchema(),
      policy: policyOf(over),
      actor: { userId: USER, staffId: null, requestId: 'test.commands', ...actor },
    });
  const mine = () => store();
  const theirs = () => store({}, { userId: OTHER });

  /** Runs a query as the table owner inside the tenant, rolled back. */
  const asOwner = <T>(sql: string, params: unknown[] = []): Promise<T[]> =>
    withConn('admin', tenant.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      const rows = await c.query<T & Record<string, unknown>>(sql, params);
      await c.query('rollback');
      return rows as T[];
    });
  /** Versions, audit rows and events of a record. */
  const trace = async (id: string) =>
    (
      await asOwner<{ versions: number[]; audits: number; events: number; commands: string[] }>(
        `select
           coalesce((select array_agg(version order by version) from tenant.record_versions
                      where record_id = $1::uuid), '{}') as versions,
           (select count(*) from tenant.audit_log where object_id = $2)::int as audits,
           (select count(*) from tenant.outbox where payload->>'id' = $2)::int as events,
           coalesce((select array_agg(command_id::text order by version)
                       from tenant.record_versions
                      where record_id = $1::uuid and command_id is not null), '{}') as commands`,
        [id, id],
      )
    )[0];
  const commandRows = (commandId: string) =>
    asOwner<Record<string, unknown>>(
      `select actor_user_id::text, action, object_kind, object_id, result
         from tenant.command_log where command_id = $1::uuid`,
      [commandId],
    );
  const recordsOfType = async () =>
    (
      await asOwner<{ n: number }>(
        `select count(*)::int as n from ${
          type.storage === 'json' ? testRecordTable() : `tenant."${type.table}"`
        } where type_id = $1::uuid`,
        [type.id],
      )
    )[0]?.n;

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    const found = sampleSchema().types.find((t) => t.storage === storage);
    if (!found) throw new Error(`no ${storage} sample type`);
    type = found;
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('create sent three times with one commandId writes one record, one version, one audit row', async () => {
    const commandId = newId();
    const before = await recordsOfType();
    const first = await mine().create(type.id, { values: { [f('text')]: 'Once' }, commandId });
    const second = await mine().create(type.id, { values: { [f('text')]: 'Once' }, commandId });
    // A replay ignores what it carries: it answers with the record the first call made.
    const third = await mine().create(type.id, { values: { [f('text')]: 'Other' }, commandId });
    expect(second).toEqual(first);
    expect(third).toEqual(first);
    expect(await recordsOfType()).toBe((before ?? 0) + 1);
    expect(await trace(first.id)).toEqual({
      versions: [1],
      audits: 1,
      events: 1,
      commands: [commandId],
    });
    // The log holds identifiers only: the type is the object, the result names the record.
    expect(await commandRows(commandId)).toEqual([
      {
        actor_user_id: USER,
        action: 'record.create',
        object_kind: 'type',
        object_id: type.id,
        result: { typeId: type.id, id: first.id, version: 1 },
      },
    ]);
  });

  it('a commandId belongs to one API key: another key, a member or a workflow writes nothing', async () => {
    const key = newId();
    // A store of one request: neither user nor staff, the caller named by the request id.
    const as = (requestId: string) => store({}, { userId: null, requestId });
    const ofKey = (id: string) => as(`apikey:${id}:${newId()}`);
    const commandId = newId();
    const before = (await recordsOfType()) ?? 0;
    const first = await ofKey(key).create(type.id, {
      values: { [f('text')]: 'Of the key' },
      commandId,
    });
    expect(
      await ofKey(key).create(type.id, { values: { [f('text')]: 'Of the key' }, commandId }),
    ).toEqual(first);

    for (const other of [ofKey(newId()), mine(), as(`wf:${newId()}:${newId()}`)]) {
      const error = await errorOf(() =>
        other.create(type.id, { values: { [f('text')]: 'Not the key' }, commandId }),
      );
      expect(issuesOf(error)).toEqual([{ path: 'commandId', code: 'key_reused' }]);
      const text = JSON.stringify({ ...(error as object), message: (error as Error).message });
      for (const secret of [first.id, key, 'Of the key']) expect(text).not.toContain(secret);
    }
    expect(await recordsOfType()).toBe(before + 1);
    expect(await trace(first.id)).toEqual({
      versions: [1],
      audits: 1,
      events: 1,
      commands: [commandId],
    });
    expect(
      await asOwner('select actor_principal from tenant.command_log where command_id = $1::uuid', [
        commandId,
      ]),
    ).toEqual([{ actor_principal: `apikey:${key}` }]);
  });

  it('a member id is not open to an API key, on update and remove neither', async () => {
    const row = await mine().create(type.id, { values: { [f('number')]: 1 } });
    const commandId = newId();
    await mine().update(type.id, row.id, {
      expectedVersion: 1,
      values: { [f('number')]: 2 },
      commandId,
    });
    const key = store({}, { userId: null, requestId: `apikey:${newId()}:${newId()}` });
    for (const send of [
      () =>
        key.update(type.id, row.id, {
          expectedVersion: 1,
          values: { [f('number')]: 3 },
          commandId,
        }),
      () => key.remove(type.id, row.id, { expectedVersion: 2, commandId }),
    ]) {
      expect(issuesOf(await errorOf(send))).toEqual([{ path: 'commandId', code: 'key_reused' }]);
    }
    expect((await trace(row.id))?.versions).toEqual([1, 2]);
  });

  it('a replayed create answers with the record as it is now', async () => {
    const commandId = newId();
    const first = await mine().create(type.id, { values: { [f('text')]: 'Then' }, commandId });
    const changed = await theirs().update(type.id, first.id, {
      expectedVersion: 1,
      values: { [f('text')]: 'Now' },
    });
    const again = await mine().create(type.id, { values: { [f('text')]: 'Then' }, commandId });
    expect(again).toEqual(changed);
    expect(again.version).toBe(2);
  });

  it('update sent three times with one commandId adds one version and one audit row', async () => {
    const row = await mine().create(type.id, { values: { [f('number')]: 1 } });
    const commandId = newId();
    const send = () =>
      mine().update(type.id, row.id, {
        expectedVersion: 1,
        values: { [f('number')]: 2 },
        commandId,
      });
    const first = await send();
    expect(await send()).toEqual(first);
    expect(await send()).toEqual(first);
    expect(first.version).toBe(2);
    expect(await trace(row.id)).toEqual({
      versions: [1, 2],
      audits: 2,
      events: 2,
      commands: [commandId],
    });
    expect((await commandRows(commandId))[0]).toMatchObject({
      object_kind: 'record',
      object_id: row.id,
      result: { typeId: type.id, id: row.id, version: 2 },
    });
  });

  it('beforeWrite runs in the transaction of create, update and remove, with and without a commandId: what it throws leaves nothing', async () => {
    const row = await mine().create(type.id, { values: { [f('number')]: 1 } });
    const stop = new Error('stop');
    let refuse = true;
    const asked: string[] = [];
    const guarded = createRecordStore({
      db,
      schema: sampleSchema(),
      policy: policyOf(),
      actor: { userId: USER, staffId: null, requestId: 'test.commands' },
      beforeWrite: async (tx) => {
        asked.push(tx.tenantId);
        if (refuse) throw stop;
      },
    });
    const before = await recordsOfType();
    for (const commandId of [undefined, newId()]) {
      const command = commandId === undefined ? {} : { commandId };
      const writes = [
        () => guarded.create(type.id, { values: { [f('number')]: 5 }, ...command }),
        () =>
          guarded.update(type.id, row.id, {
            expectedVersion: 1,
            values: { [f('number')]: 6 },
            ...command,
          }),
        () => guarded.remove(type.id, row.id, { expectedVersion: 1, ...command }),
      ];
      for (const write of writes) expect(await errorOf(write)).toBe(stop);
      if (commandId !== undefined) expect(await commandRows(commandId)).toEqual([]);
    }
    expect(asked).toEqual(Array(6).fill(tenant.tenantId));
    expect(await recordsOfType()).toEqual(before);
    expect(await mine().get(type.id, row.id)).toEqual(row);

    // Once it lets the write go, the same command id is free.
    refuse = false;
    const commandId = newId();
    const made = await guarded.create(type.id, { values: { [f('number')]: 5 }, commandId });
    expect((await commandRows(commandId))[0]).toMatchObject({
      result: { id: made.id, version: 1 },
    });
  });

  it('remove sent three times with one commandId deletes once; without it a repeat is NotFoundError', async () => {
    const row = await mine().create(type.id, { values: { [f('text')]: 'Gone' } });
    const commandId = newId();
    const send = () => mine().remove(type.id, row.id, { expectedVersion: 1, commandId });
    await expect(send()).resolves.toBeUndefined();
    await expect(send()).resolves.toBeUndefined();
    await expect(send()).resolves.toBeUndefined();
    expect(await trace(row.id)).toEqual({
      versions: [1, 2],
      audits: 2,
      events: 2,
      commands: [commandId],
    });
    expect(await mine().get(type.id, row.id)).toBeNull();
    expect(
      await errorOf(() => mine().remove(type.id, row.id, { expectedVersion: 2 })),
    ).toBeInstanceOf(NotFoundError);
  });

  it('key_reused for another user, action or object, with nothing of the first in the error', async () => {
    const secret = `Secret${newId().slice(-8)}`;
    const commandId = newId();
    const row = await mine().create(type.id, { values: { [f('text')]: secret }, commandId });
    const other = await mine().create(type.id, { values: { [f('text')]: 'Other' } });
    const uses: [string, () => Promise<unknown>][] = [
      ['another user', () => theirs().create(type.id, { values: { [f('text')]: 'x' }, commandId })],
      [
        'another action',
        () => mine().update(type.id, row.id, { expectedVersion: 1, values: {}, commandId }),
      ],
      [
        'another action, remove',
        () => mine().remove(type.id, row.id, { expectedVersion: 1, commandId }),
      ],
      [
        'another object',
        () => mine().update(type.id, other.id, { expectedVersion: 1, values: {}, commandId }),
      ],
      [
        'a staff id',
        () => store({}, { staffId: newId() }).create(type.id, { values: {}, commandId }),
      ],
    ];
    for (const [what, use] of uses) {
      const error = await errorOf(use);
      expect(error, what).toBeInstanceOf(ValidationError);
      expect(issuesOf(error), what).toEqual([{ path: 'commandId', code: 'key_reused' }]);
      const text = JSON.stringify({ ...(error as object), message: (error as Error).message });
      for (const leak of [row.id, secret, USER]) expect(text, what).not.toContain(leak);
    }
    // Nothing was written by the refused uses, and the first command still replays.
    expect(await trace(row.id)).toMatchObject({ versions: [1], audits: 1 });
    expect(await trace(other.id)).toMatchObject({ versions: [1], audits: 1 });
    expect(await mine().create(type.id, { values: {}, commandId })).toEqual(row);
  });

  it('a refused write leaves no claim and can be sent again', async () => {
    const row = await mine().create(type.id, { values: { [f('number')]: 1 } });
    const commandId = newId();
    // Refused by validation: no row, no version, no claim.
    const invalid = await errorOf(() =>
      mine().update(type.id, row.id, {
        expectedVersion: 1,
        values: { [f('number')]: 'not a number' },
        commandId,
      }),
    );
    expect(invalid).toBeInstanceOf(ValidationError);
    expect(await commandRows(commandId)).toEqual([]);
    // Refused by the policy: the same.
    const forbidden = await errorOf(() =>
      store({ update: { allow: false } }).update(type.id, row.id, {
        expectedVersion: 1,
        values: { [f('number')]: 2 },
        commandId,
      }),
    );
    expect(forbidden).toBeInstanceOf(ForbiddenError);
    expect(await commandRows(commandId)).toEqual([]);
    expect(await trace(row.id)).toMatchObject({ versions: [1], audits: 1 });
    // Sent again, corrected: written once.
    const saved = await mine().update(type.id, row.id, {
      expectedVersion: 1,
      values: { [f('number')]: 2 },
      commandId,
    });
    expect(saved.version).toBe(2);
    expect(await commandRows(commandId)).toHaveLength(1);
    // A create refused for a value is not claimed either.
    const createId = newId();
    expect(
      await errorOf(() =>
        mine().create(type.id, { values: { [f('number')]: 'x' }, commandId: createId }),
      ),
    ).toBeInstanceOf(ValidationError);
    expect(await commandRows(createId)).toEqual([]);
  });

  it('two equal requests at the same moment give one write', async () => {
    const commandId = newId();
    const before = await recordsOfType();
    const [a, b] = await Promise.all([
      mine().create(type.id, { values: { [f('text')]: 'Twice' }, commandId }),
      mine().create(type.id, { values: { [f('text')]: 'Twice' }, commandId }),
    ]);
    expect(b).toEqual(a);
    expect(await recordsOfType()).toBe((before ?? 0) + 1);
    expect(await trace(a.id)).toMatchObject({ versions: [1], audits: 1 });

    const updateId = newId();
    const send = () =>
      mine().update(type.id, a.id, {
        expectedVersion: 1,
        values: { [f('text')]: 'Once more' },
        commandId: updateId,
      });
    const [u1, u2, u3] = await Promise.all([send(), send(), send()]);
    expect(u2).toEqual(u1);
    expect(u3).toEqual(u1);
    expect(u1.version).toBe(2);
    expect(await trace(a.id)).toMatchObject({ versions: [1, 2], audits: 2 });
  });

  it('a replay after the caller lost read access is NotFoundError', async () => {
    const commandId = newId();
    const row = await mine().create(type.id, { values: { [f('text')]: 'Mine' }, commandId });
    // The type is no longer readable at all.
    const unreadable = await errorOf(() =>
      store({ read: { allow: false } }).create(type.id, { values: {}, commandId }),
    );
    expect(unreadable).toBeInstanceOf(NotFoundError);
    // The record is outside the read rule now (its owner changed).
    const owned = await insertRawRecord(db, type.id, {}, { ownerId: USER });
    const updateId = newId();
    await store({ read: OWN }).update(type.id, owned.id, {
      expectedVersion: 1,
      values: { [f('text')]: 'Edited' },
      commandId: updateId,
    });
    await theirs().update(type.id, owned.id, {
      expectedVersion: 2,
      values: { [f('number')]: 3 },
    });
    await withConn('admin', tenant.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      await c.query(
        `update ${
          type.storage === 'json' ? testRecordTable() : `tenant."${type.table}"`
        } set owner_id = $1::uuid where id = $2::uuid`,
        [OTHER, owned.id],
      );
      await c.query('commit');
    });
    const lost = await errorOf(() =>
      store({ read: OWN }).update(type.id, owned.id, {
        expectedVersion: 1,
        values: { [f('text')]: 'Edited' },
        commandId: updateId,
      }),
    );
    expect(lost).toBeInstanceOf(NotFoundError);
    expect(JSON.stringify({ ...(lost as object) })).not.toContain('Edited');
    // Nothing was written by either replay.
    expect(await trace(row.id)).toMatchObject({ versions: [1], audits: 1 });
    // The raw insert has an audit row and no version; then the two updates.
    expect(await trace(owned.id)).toMatchObject({ versions: [2, 3], audits: 3 });
  });

  it('a hidden field stays hidden in a replay: it is read through the caller rules now', async () => {
    const commandId = newId();
    const first = await mine().create(type.id, {
      values: { [f('text')]: 'Shown', [f('number')]: 42 },
      commandId,
    });
    expect(first.values[f('number')]).toBe(42);
    const again = await store({ hidden: [f('number')] }).create(type.id, {
      values: {},
      commandId,
    });
    expect(again.id).toBe(first.id);
    expect(f('number') in again.values).toBe(false);
  });

  it('a commandId that is not a lower-case UUID is invalid_format, after NotFoundError and ForbiddenError', async () => {
    const row = await mine().create(type.id, { values: {} });
    for (const bad of ['nope', newId().toUpperCase(), '']) {
      const error = await errorOf(() =>
        mine().update(type.id, row.id, { expectedVersion: 1, values: {}, commandId: bad }),
      );
      expect(issuesOf(error)).toEqual([{ path: 'commandId', code: 'invalid_format' }]);
    }
    const both = await errorOf(() =>
      mine().create(type.id, { values: { [f('number')]: 'x' }, commandId: 'nope' }),
    );
    expect(issuesOf(both)).toEqual(
      expect.arrayContaining([
        { path: 'commandId', code: 'invalid_format' },
        { path: f('number'), code: expect.any(String) },
      ]),
    );
    expect(
      await errorOf(() =>
        mine().update(type.id, newId(), { expectedVersion: 1, values: {}, commandId: 'nope' }),
      ),
    ).toBeInstanceOf(NotFoundError);
    expect(
      await errorOf(() =>
        store({ update: { allow: false } }).update(type.id, row.id, {
          expectedVersion: 1,
          values: {},
          commandId: 'nope',
        }),
      ),
    ).toBeInstanceOf(ForbiddenError);
    expect(await trace(row.id)).toMatchObject({ versions: [1], audits: 1 });
  });

  it('a record id that names no record is NotFoundError with a commandId too, and claims nothing', async () => {
    // Without a `commandId` these are `NotFoundError`; the claim must not change that.
    for (const bad of ['', 'not-a-uuid', newId().toUpperCase()]) {
      const commandId = newId();
      expect(
        await errorOf(() => mine().update(type.id, bad, { expectedVersion: 1, values: {} })),
        bad,
      ).toBeInstanceOf(NotFoundError);
      expect(
        await errorOf(() =>
          mine().update(type.id, bad, { expectedVersion: 1, values: {}, commandId }),
        ),
        bad,
      ).toBeInstanceOf(NotFoundError);
      expect(
        await errorOf(() => mine().remove(type.id, bad, { expectedVersion: 1, commandId })),
        bad,
      ).toBeInstanceOf(NotFoundError);
      expect(await commandRows(commandId)).toEqual([]);
    }
  });

  it('a commandId another tenant used is new here: it writes here and returns nothing of the other', async () => {
    const elsewhere = await createTestTenant();
    try {
      const there = createRecordStore({
        db: getTenantDb(elsewhere.tenantId),
        schema: sampleSchema(),
        policy: policyOf(),
        actor: { userId: USER, staffId: null, requestId: 'test.commands' },
      });
      const secret = `Elsewhere${newId().slice(-8)}`;
      const commandId = newId();
      const theirRow = await there.create(type.id, { values: { [f('text')]: secret }, commandId });
      // The same user id, action and type: only the tenant differs.
      const before = await recordsOfType();
      const ours = await mine().create(type.id, { values: { [f('text')]: 'Here' }, commandId });
      expect(ours.id).not.toBe(theirRow.id);
      expect(ours.values[f('text')]).toBe('Here');
      expect(JSON.stringify(ours)).not.toContain(secret);
      expect(await recordsOfType()).toBe((before ?? 0) + 1);
      // Each tenant holds its own claim, and each replay answers with its own record.
      expect((await commandRows(commandId)).map((r) => r.result)).toEqual([
        { typeId: type.id, id: ours.id, version: 1 },
      ]);
      expect(await mine().create(type.id, { values: {}, commandId })).toEqual(ours);
      expect(await there.create(type.id, { values: {}, commandId })).toEqual(theirRow);
      // An update of our record with their record's id finds nothing here.
      const updateId = newId();
      await there.update(type.id, theirRow.id, {
        expectedVersion: 1,
        values: { [f('number')]: 7 },
        commandId: updateId,
      });
      expect(
        await errorOf(() =>
          mine().update(type.id, theirRow.id, {
            expectedVersion: 1,
            values: { [f('number')]: 7 },
            commandId: updateId,
          }),
        ),
      ).toBeInstanceOf(NotFoundError);
      expect(await commandRows(updateId)).toEqual([]);
    } finally {
      await purgeTenant(elsewhere.tenantId);
    }
  });
});
