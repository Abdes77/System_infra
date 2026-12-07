// Frozen contract test: docs/contracts/records.md §6.8 to §6.12 (R23, R33, R35). The write side of
// the record store on both storage settings: create, update and soft delete with optimistic
// versions, conflicts that carry the current row, validation per field type, and exactly one
// audit row and one outbox event per change, none after a refusal.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import {
  ConflictError,
  createRecordStore,
  NotFoundError,
  type RecordRow,
  type RecordStore,
  type RecordTypeDef,
  ValidationError,
} from '../../src/index.ts';
import { systemPolicy } from '../../src/system.ts';
import { sampleSchema } from '../../src/testing.ts';
import { fieldId, STORAGES, sampleType, tableOf, UUID, valuesById } from './support.ts';

const USER = '018f3c00-0000-7000-8000-000000000001';
const OTHER = '018f3c00-0000-7000-8000-000000000002';
const REF = '0190A5E0-0000-7000-8000-0000000000AA';
// Input on create, keyed by short key, and the stored form the row must carry (§2.2).
const INPUT = {
  text: '  Acme  ',
  long_text: 'two\nlines',
  number: 42.5,
  money: { amount: 1050, currency: 'EUR', note: 'dropped' },
  date: '2026-03-01',
  date_time: '2026-03-01T10:00:00+02:00',
  boolean: false,
  choice: 'doing',
  multi_choice: ['blue', 'red', 'blue'],
  reference: REF,
  user: USER,
  email: ' Ann@Example.COM ',
  phone: '+49 (30) 123-456',
  url: ' https://example.com/a ',
};
const STORED = {
  ...INPUT,
  text: 'Acme',
  money: { amount: 1050, currency: 'EUR' },
  date_time: '2026-03-01T08:00:00.000Z',
  multi_choice: ['red', 'blue'],
  reference: REF.toLowerCase(),
  email: 'ann@example.com',
  phone: '+4930123456',
  url: 'https://example.com/a',
};
// A refused value per field type: short key, the code of §2.2, input.
const REFUSED: [string, string, unknown][] = [
  ['text', 'invalid_type', 5],
  ['text', 'invalid_format', 'two\nlines'],
  ['long_text', 'too_long', 'x'.repeat(20001)],
  ['number', 'invalid_type', '5'],
  ['money', 'invalid_format', { amount: 10.5, currency: 'EUR' }],
  ['date', 'invalid_format', '2026-02-30'],
  ['date_time', 'invalid_format', 'yesterday'],
  ['boolean', 'invalid_type', 'yes'],
  ['choice', 'unknown_option', 'nope'],
  ['multi_choice', 'unknown_option', ['red', 'nope']],
  ['reference', 'invalid_format', 'abc'],
  ['user', 'invalid_format', 'abc'],
  ['email', 'invalid_format', 'ann@example'],
  ['phone', 'invalid_format', '12'],
  ['url', 'invalid_format', 'ftp://example.com'],
];

/** The error `fn` rejects with, or a text that says it did not. */
const errorOf = (fn: () => Promise<unknown>): Promise<unknown> =>
  fn().then(
    () => 'no error was thrown',
    (e: unknown) => e,
  );
/** `{ path, code }` of every issue of a ValidationError; any other value as it is. */
const issuesIn = (e: unknown): unknown =>
  e instanceof ValidationError ? e.issues.map(({ path, code }) => ({ path, code })) : e;

describe.each(STORAGES)('store writes on %s storage', (storage) => {
  let tenant: TestTenant;
  let db: TenantDb;
  let store: RecordStore;
  let type: RecordTypeDef;
  const actorOf = (userId: string) => ({
    userId,
    staffId: null,
    requestId: `store-write-${userId}`,
  });
  const storeAs = (userId: string) =>
    createRecordStore({
      db,
      schema: sampleSchema(),
      policy: systemPolicy(),
      actor: actorOf(userId),
    });
  const byId = (values: object) => valuesById(type, values);
  const create = (values: object = { text: 'first' }) =>
    store.create(type.id, { values: byId(values) });

  /** As erp_admin with the tenant set: what the write path stored. */
  const stored = (text: string, params: unknown[] = []) =>
    inTenant('admin', tenant.target, tenant.tenantId, (c) => c.query(text, params));
  const counts = async () =>
    (
      await stored(`select (select count(*) from tenant.audit_log)::int as audit,
      (select count(*) from tenant.outbox)::int as outbox`)
    )[0];
  const auditOf = async (id: string) =>
    (
      await stored(
        `select action, object_kind, actor_user_id::text as actor, request_id, detail::text
         from tenant.audit_log where object_id = $1 order by at, id`,
        [id],
      )
    ).map(({ action, object_kind, actor, request_id, detail }) => {
      return { action, object_kind, actor, request_id, detail: JSON.parse(String(detail)) };
    });
  const eventsOf = async (id: string) =>
    (
      await stored(
        `select topic, payload::text from tenant.outbox where payload->>'id' = $1
         order by created_at, id`,
        [id],
      )
    ).map((r) => ({ topic: r.topic, payload: JSON.parse(String(r.payload)) }));
  /** Runs `fn`, which must be refused, and checks that it left no audit row and no event. */
  async function refusedWithoutTrace(fn: () => Promise<unknown>): Promise<unknown> {
    const before = await counts();
    const error = await errorOf(fn);
    expect(await counts(), 'no audit row and no event after a refusal').toEqual(before);
    return error;
  }

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    type = sampleType(storage);
    store = storeAs(USER);
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('create without an id: a new id, version 1, the actor and one time on the row (§6.8, R35)', async () => {
    const before = Date.now();
    const row = await store.create(type.id, { values: byId(INPUT) });
    expect(row).toMatchObject({
      typeId: type.id,
      version: 1,
      ownerId: USER,
      createdBy: USER,
      updatedBy: USER,
    });
    expect(row.id).toMatch(UUID);
    expect(row.values).toEqual(byId(STORED));
    expect(row.updatedAt).toBe(row.createdAt);
    expect(Math.abs(Date.parse(row.createdAt) - before)).toBeLessThan(60_000);
    expect(row.createdAt).toBe(new Date(row.createdAt).toISOString());
    expect(await store.get(type.id, row.id)).toEqual(row);
  });

  it('create fills the system columns (§6.8, §1.1, R35)', async () => {
    const row = await create();
    const [got] = await stored(
      `select tenant_id::text as tenant, type_id::text as type, owner_id::text as owner,
         created_by::text, updated_by::text, version, deleted_at is null as live,
         created_at = updated_at as same_time
       from ${tableOf(type)} where id = $1::uuid`,
      [row.id],
    );
    expect(got).toEqual({
      tenant: tenant.tenantId,
      type: type.id,
      owner: USER,
      created_by: USER,
      updated_by: USER,
      version: 1,
      live: true,
      same_time: true,
    });
  });

  it('create with a client id keeps it; one audit row and the created event (§6.8, §6.12, R33)', async () => {
    const id = newId();
    const row = await store.create(type.id, { id, values: byId(INPUT) });
    expect(row.id).toBe(id);
    const changes = Object.fromEntries(
      Object.entries(byId(STORED)).map(([f, v]) => [f, [null, v]]),
    );
    expect(await auditOf(id)).toEqual([
      {
        action: 'record.create',
        object_kind: 'record',
        actor: USER,
        request_id: actorOf(USER).requestId,
        detail: { typeId: type.id, version: 1, changes },
      },
    ]);
    expect(await eventsOf(id)).toEqual([
      { topic: 'record.created', payload: { typeId: type.id, id, version: 1 } },
    ]);
  });

  it('create refuses a malformed id and an id already taken (§6.8)', async () => {
    for (const id of ['nope', newId().toUpperCase(), `${newId()}x`]) {
      const error = await refusedWithoutTrace(() => store.create(type.id, { id, values: {} }));
      expect(issuesIn(error), id).toEqual([{ path: 'id', code: 'invalid_id' }]);
    }
    const { id } = await create();
    const taken = () => store.create(type.id, { id, values: byId({ text: 'again' }) });
    expect(issuesIn(await refusedWithoutTrace(taken))).toEqual([{ path: 'id', code: 'id_taken' }]);
  });

  it.each(REFUSED)(
    'a refused %s value is the issue %s, on create and update (§6.8, §6.9, §2.2)',
    async (key, code, input) => {
      const path = fieldId(type, key);
      const bad = { [path]: input } as never;
      const onCreate = () => store.create(type.id, { values: bad });
      const refused = async (fn: () => Promise<unknown>) => issuesIn(await refusedWithoutTrace(fn));
      expect(await refused(onCreate)).toEqual([{ path, code }]);
      const row = await create();
      const onUpdate = () => store.update(type.id, row.id, { expectedVersion: 1, values: bad });
      expect(await refused(onUpdate)).toEqual([{ path, code }]);
      expect(await store.get(type.id, row.id)).toEqual(row);
    },
  );

  it('a short key or an unknown id is unknown_field (§6.8, §2.3, R35)', async () => {
    const unknown = newId();
    const values = { text: 'by key', [unknown]: 'x' } as never;
    const issues = issuesIn(await refusedWithoutTrace(() => store.create(type.id, { values })));
    expect(issues).toHaveLength(2);
    expect(issues).toEqual(
      expect.arrayContaining([
        { path: 'text', code: 'unknown_field' },
        { path: unknown, code: 'unknown_field' },
      ]),
    );
  });

  it('update is a patch; version rises by 1 on every update, also one that changes nothing (§6.9, §6.12)', async () => {
    const row = await create({ text: 'Acme', number: 7, boolean: true });
    const other = storeAs(OTHER);
    const patch = byId({ text: 'Beta', number: null });
    const second = await other.update(type.id, row.id, { expectedVersion: 1, values: patch });
    expect(second).toEqual({
      ...row,
      version: 2,
      updatedAt: second.updatedAt,
      updatedBy: OTHER,
      values: byId({ text: 'Beta', boolean: true }),
    });
    expect(Date.parse(second.updatedAt)).toBeGreaterThanOrEqual(Date.parse(row.updatedAt));
    const third = await store.update(type.id, row.id, {
      expectedVersion: 2,
      values: byId({ text: 'Beta' }),
    });
    const fourth = await store.update(type.id, row.id, { expectedVersion: 3, values: {} });
    expect([third.version, fourth.version, fourth.updatedBy]).toEqual([3, 4, USER]);
    expect(fourth.values).toEqual(second.values);
    expect(await store.get(type.id, row.id)).toEqual(fourth);
    const audit = await auditOf(row.id);
    expect(audit.map((a) => [a.action, a.actor, a.detail])).toEqual([
      [
        'record.create',
        USER,
        {
          typeId: type.id,
          version: 1,
          changes: byId({ text: [null, 'Acme'], number: [null, 7], boolean: [null, true] }),
        },
      ],
      [
        'record.update',
        OTHER,
        {
          typeId: type.id,
          version: 2,
          changes: byId({ text: ['Acme', 'Beta'], number: [7, null] }),
        },
      ],
      ['record.update', USER, { typeId: type.id, version: 3, changes: {} }],
      ['record.update', USER, { typeId: type.id, version: 4, changes: {} }],
    ]);
    expect(await eventsOf(row.id)).toEqual(
      [1, 2, 3, 4].map((version) => ({
        topic: version === 1 ? 'record.created' : 'record.updated',
        payload: { typeId: type.id, id: row.id, version },
      })),
    );
  });

  it('two updates with the same expectedVersion: one succeeds, one is a ConflictError with the current row (§6.9, §6.11, R23)', async () => {
    const row = await create();
    const save = (text: string) =>
      store.update(type.id, row.id, { expectedVersion: 1, values: byId({ text }) });
    const results = await Promise.allSettled([save('left'), save('right')]);
    const won = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    const lost = results.flatMap((r) => (r.status === 'rejected' ? [r.reason] : []));
    expect([won.length, lost.length]).toEqual([1, 1]);
    const [winner] = won as [RecordRow];
    expect(lost[0]).toBeInstanceOf(ConflictError);
    expect(lost[0]).toMatchObject({ code: 'CONFLICT', current: winner });
    expect(winner.version).toBe(2);
    expect(await store.get(type.id, row.id)).toEqual(winner);
    expect((await auditOf(row.id)).map((a) => a.action)).toEqual([
      'record.create',
      'record.update',
    ]);
    expect((await eventsOf(row.id)).map((e) => e.topic)).toEqual([
      'record.created',
      'record.updated',
    ]);
  });

  it('a stale update writes nothing and carries the stored row (§6.9, §6.11, R23)', async () => {
    const row = await create();
    const current = await store.update(type.id, row.id, {
      expectedVersion: 1,
      values: byId({ number: 1 }),
    });
    const stale = () =>
      store.update(type.id, row.id, { expectedVersion: 1, values: byId({ number: 2 }) });
    const error = await refusedWithoutTrace(stale);
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as ConflictError).current).toEqual(current);
    const ahead = () => store.update(type.id, row.id, { expectedVersion: 5, values: {} });
    expect(await refusedWithoutTrace(ahead)).toMatchObject({ code: 'CONFLICT', current });
    expect(await store.get(type.id, row.id)).toEqual(current);
  });

  it('expectedVersion must be a positive integer (§6.9)', async () => {
    const row = await create();
    for (const expectedVersion of [0, -1, 1.5, Number.NaN, '1']) {
      const update = () => store.update(type.id, row.id, { expectedVersion, values: {} } as never);
      const remove = () => store.remove(type.id, row.id, { expectedVersion } as never);
      for (const fn of [update, remove]) {
        expect(issuesIn(await refusedWithoutTrace(fn)), String(expectedVersion)).toEqual([
          { path: 'expectedVersion', code: 'out_of_range' },
        ]);
      }
    }
  });

  it('a conflicting delete removes nothing and carries the stored row (§6.10, §6.11)', async () => {
    const row = await create();
    const current = await store.update(type.id, row.id, { expectedVersion: 1, values: {} });
    const error = await refusedWithoutTrace(() =>
      store.remove(type.id, row.id, { expectedVersion: 1 }),
    );
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as ConflictError).current).toEqual(current);
    expect(await store.get(type.id, row.id)).toEqual(current);
  });

  it('remove is a soft delete: the record is gone for every method and its id stays taken (§6.10, §6.12)', async () => {
    const row = await create({ text: 'to delete' });
    expect(await storeAs(OTHER).remove(type.id, row.id, { expectedVersion: 1 })).toBeUndefined();
    const [raw] = await stored(
      `select deleted_at is not null as deleted, deleted_at = updated_at as same_time, version,
         updated_by::text, created_by::text from ${tableOf(type)} where id = $1::uuid`,
      [row.id],
    );
    expect(raw).toEqual({
      deleted: true,
      same_time: true,
      version: 2,
      updated_by: OTHER,
      created_by: USER,
    });
    expect(await store.get(type.id, row.id)).toBeNull();
    expect((await store.list({ typeId: type.id, limit: 200 })).rows.map((r) => r.id)).not.toContain(
      row.id,
    );
    expect(await store.labels(type.id, [row.id])).toEqual({});
    for (const fn of [
      () => store.update(type.id, row.id, { expectedVersion: 2, values: {} }),
      () => store.remove(type.id, row.id, { expectedVersion: 2 }),
    ]) {
      expect(await refusedWithoutTrace(fn)).toBeInstanceOf(NotFoundError);
    }
    const again = () => store.create(type.id, { id: row.id, values: {} });
    expect(issuesIn(await refusedWithoutTrace(again))).toEqual([{ path: 'id', code: 'id_taken' }]);
    expect((await auditOf(row.id)).map((a) => [a.action, a.actor, a.detail])).toEqual([
      [
        'record.create',
        USER,
        { typeId: type.id, version: 1, changes: byId({ text: [null, 'to delete'] }) },
      ],
      ['record.delete', OTHER, { typeId: type.id, version: 2, changes: {} }],
    ]);
    expect((await eventsOf(row.id)).at(-1)).toEqual({
      topic: 'record.deleted',
      payload: { typeId: type.id, id: row.id, version: 2 },
    });
  });

  it('refusals come in order: not found, then validation, then conflict (§6.11)', async () => {
    const row = await create();
    await store.update(type.id, row.id, { expectedVersion: 1, values: {} });
    const bad = byId({ number: 'x' }) as never;
    const missing = () => store.update(type.id, newId(), { expectedVersion: 1, values: bad });
    expect(await refusedWithoutTrace(missing)).toBeInstanceOf(NotFoundError);
    const invalid = () => store.update(type.id, row.id, { expectedVersion: 1, values: bad });
    expect(await refusedWithoutTrace(invalid)).toBeInstanceOf(ValidationError);
    const gone = () => store.remove(type.id, newId(), { expectedVersion: 1 });
    expect(await refusedWithoutTrace(gone)).toBeInstanceOf(NotFoundError);
  });

  it('a type that is not in the schema is NotFoundError for every write (§6.1)', async () => {
    const row = await create();
    const typeId = newId();
    for (const fn of [
      () => store.create(typeId, { values: {} }),
      () => store.update(typeId, row.id, { expectedVersion: 1, values: {} }),
      () => store.remove(typeId, row.id, { expectedVersion: 1 }),
    ]) {
      expect(await refusedWithoutTrace(fn)).toBeInstanceOf(NotFoundError);
    }
  });
});
