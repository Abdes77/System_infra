// Legal entity changes (docs/design/part-14.md 4.2 "Changes" and "Currencies"): every rule of the
// table with its error code and path, one audit row and its events per write, `version` and
// `updated_at` raised by each write, unique races answered as `CONFLICT`, the default flag on
// exactly one row, the limit read at write time, the empty name shown as the workspace's name,
// and an unknown, malformed or other tenant's id answered with the same `NOT_FOUND`. Once a
// country pack is applied (Q14.93, on the fixture packs `XA` and `XU`): the country is fixed and
// the fiscal year starts only in a month the pack allows.
import { type CountryPack, createRegistry } from '@erp/country-packs';
import { FIXTURE_PACKS, fixtureRegistry } from '@erp/country-packs/testing';
import {
  commitChange,
  getTenantDb,
  type TenantDb,
  type TestTenant,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant } from '@erp/db/testing';
import { listEntities, lockEntityCurrency } from '@erp/records/entities';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import { usableCurrencies } from '../../src/money/currencies.ts';
import {
  createEntity,
  type EntityInput,
  getEntityFor,
  listEntitiesFor,
  MONEY_ENTITIES_LIMIT_DEFAULT,
  MONEY_ENTITIES_LIMIT_KEY,
  type MoneyCallContext,
  MoneyEntityConflict,
  MoneyEntityNotFound,
  setDefaultEntity,
  setEntityArchived,
  updateEntity,
} from '../../src/money/entities.ts';
import { applyPack, usePackAppliersForTests } from '../../src/packs/index.ts';
import { usePackRegistryForTests } from '../../src/packs/registry.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const actor = { userId: newId(), staffId: null, requestId: 'test.money.entities' };
const tenants: TestTenant[] = [];

interface Fixture {
  t: TestTenant;
  db: TenantDb;
  ctx: MoneyCallContext;
}

async function fresh(limits: Record<string, number> = {}): Promise<Fixture> {
  const t = await createTestTenant();
  tenants.push(t);
  const db = getTenantDb(t.tenantId);
  return { t, db, ctx: { db, actor, tenant: { id: t.tenantId, name: 'Workspace Co' }, limits } };
}

const admin = <T = Record<string, unknown>>(
  t: TestTenant,
  text: string,
  params: unknown[] = [],
  commit = false,
) => inTenant('admin', t.target, t.tenantId, (c) => c.query(text, params), commit) as Promise<T[]>;

const input = (over: Partial<EntityInput> = {}): EntityInput => ({
  code: 'ACME',
  name: 'Acme',
  baseCurrency: 'EUR',
  ...over,
});

/** The error `fn` rejects with, or a text that says it did not. */
const errorOf = (fn: () => Promise<unknown>): Promise<unknown> =>
  fn().then(
    () => 'no error was thrown',
    (e: unknown) => e,
  );
/** `{ path, code }` of a ValidationError, the reason of a conflict, else the error. */
const refusal = (e: unknown): unknown =>
  e instanceof ValidationError
    ? e.issues.map(({ path, code }) => ({ path, code }))
    : e instanceof MoneyEntityConflict
      ? { conflict: e.reason }
      : e instanceof MoneyEntityNotFound
        ? 'NOT_FOUND'
        : e;

async function trace(t: TestTenant) {
  const [row] = await admin<{ entities: number; audit: number; events: number }>(
    t,
    `select (select count(*) from tenant.legal_entities)::int as entities,
            (select count(*) from tenant.audit_log where object_kind = 'legal_entity')::int as audit,
            (select count(*) from tenant.outbox where topic like 'money.entity.%')::int as events`,
  );
  return row;
}
async function lastAudit(t: TestTenant) {
  const [row] = await admin<{ action: string; object_id: string; detail: unknown }>(
    t,
    `select action, object_id::text as object_id, detail from tenant.audit_log
      where object_kind = 'legal_entity' order by at desc, id desc limit 1`,
  );
  return row;
}
async function eventsOf(t: TestTenant) {
  return admin<{ topic: string; payload: unknown }>(
    t,
    `select topic, payload from tenant.outbox where topic like 'money.entity.%' order by id`,
  );
}
async function stampOf(t: TestTenant, id: string): Promise<string> {
  const [row] = await admin<{ at: string }>(
    t,
    `select to_char(updated_at, 'YYYY-MM-DD HH24:MI:SS.US') as at from tenant.legal_entities
      where id = $1::uuid`,
    [id],
  );
  return row?.at ?? '';
}
/** Inserts live entities directly (setup only), committed. */
async function seedMany(t: TestTenant, count: number) {
  await admin(
    t,
    `insert into tenant.legal_entities (tenant_id, id, code, base_currency)
     select $1::uuid, gen_random_uuid(), 'S' || n, 'USD' from generate_series(1, $2::int) n`,
    [t.tenantId, count],
    true,
  );
}
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

afterAll(async () => {
  for (const t of tenants) await purgeTenant(t.tenantId);
});

describe('createEntity', () => {
  it('stores the stored form, audits every member and raises one event', async () => {
    const { t, ctx } = await fresh();
    const created = await createEntity(
      ctx,
      input({
        legalName: ' Acme GmbH ',
        country: 'DE',
        registrationNumber: 'HRB 1234',
        vatNumber: 'DE 123.456-789',
        address: { line1: 'Main 1', city: 'Berlin' },
        rateType: 'budget',
        fiscalYearStartMonth: 4,
        timeZone: 'Europe/Berlin',
      }),
    );
    expect(created).toMatchObject({
      code: 'ACME',
      name: 'Acme',
      legalName: 'Acme GmbH',
      country: 'DE',
      registrationNumber: 'HRB 1234',
      vatNumber: 'DE123456789',
      address: { line1: 'Main 1', city: 'Berlin' },
      baseCurrency: 'EUR',
      rateType: 'budget',
      fiscalYearStartMonth: 4,
      timeZone: 'Europe/Berlin',
      isDefault: true,
      archivedAt: null,
      currencyLockedAt: null,
      version: 1,
    });
    expect(await listEntities(ctx.db)).toEqual([created]);
    expect(await lastAudit(t)).toEqual({
      action: 'money.entity.create',
      object_id: created.id,
      detail: {
        changes: {
          id: [null, created.id],
          code: [null, 'ACME'],
          name: [null, 'Acme'],
          legalName: [null, 'Acme GmbH'],
          country: [null, 'DE'],
          registrationNumber: [null, 'HRB 1234'],
          vatNumber: [null, 'DE123456789'],
          address: [null, { line1: 'Main 1', city: 'Berlin' }],
          baseCurrency: [null, 'EUR'],
          rateType: [null, 'budget'],
          fiscalYearStartMonth: [null, 4],
          timeZone: [null, 'Europe/Berlin'],
          isDefault: [null, true],
        },
      },
    });
    expect(await eventsOf(t)).toEqual([
      { topic: 'money.entity.created', payload: { id: created.id } },
    ]);
  });

  it('makes only the first entity the default and fills the column defaults', async () => {
    const { t, ctx } = await fresh();
    const first = await createEntity(ctx, input());
    const second = await createEntity(ctx, input({ code: 'B2', name: 'Beta' }));
    expect(first.isDefault).toBe(true);
    expect(second).toMatchObject({
      isDefault: false,
      legalName: '',
      country: null,
      registrationNumber: '',
      vatNumber: '',
      address: {},
      rateType: 'spot',
      fiscalYearStartMonth: 1,
      timeZone: 'UTC',
      version: 1,
    });
    expect(await trace(t)).toEqual({ entities: 2, audit: 2, events: 2 });
  });

  it('refuses every malformed member with its code and path, writing nothing', async () => {
    const { t, ctx } = await fresh();
    const cases: [Partial<EntityInput>, { path: string; code: string }][] = [
      [{ code: 'acme' }, { path: 'code', code: 'invalid_code' }],
      [{ code: 'TOOLONGCO' }, { path: 'code', code: 'invalid_code' }],
      [{ code: '' }, { path: 'code', code: 'invalid_code' }],
      [{ baseCurrency: 'XYZ' }, { path: 'baseCurrency', code: 'unknown_currency' }],
      [{ baseCurrency: 'eur' }, { path: 'baseCurrency', code: 'unknown_currency' }],
      [{ country: 'de' }, { path: 'country', code: 'invalid_country' }],
      [{ country: 'DEU' }, { path: 'country', code: 'invalid_country' }],
      [{ timeZone: 'Mars/Base' }, { path: 'timeZone', code: 'invalid_time_zone' }],
      [{ vatNumber: 'DE1' }, { path: 'vatNumber', code: 'invalid_vat_number' }],
      [{ vatNumber: 'DE_123456' }, { path: 'vatNumber', code: 'invalid_vat_number' }],
      [{ vatNumber: 'A'.repeat(21) }, { path: 'vatNumber', code: 'invalid_vat_number' }],
      [{ name: 'n'.repeat(121) }, { path: 'name', code: 'too_long' }],
      [{ legalName: 'l'.repeat(201) }, { path: 'legalName', code: 'too_long' }],
      [{ registrationNumber: 'r'.repeat(41) }, { path: 'registrationNumber', code: 'too_long' }],
      [{ address: { city: 'c'.repeat(201) } }, { path: 'address.city', code: 'too_long' }],
      [{ rateType: 'Spot' }, { path: 'rateType', code: 'invalid_rate_type' }],
      [{ rateType: `a${'b'.repeat(20)}` }, { path: 'rateType', code: 'invalid_rate_type' }],
      [{ fiscalYearStartMonth: 13 }, { path: 'fiscalYearStartMonth', code: 'invalid_value' }],
    ];
    for (const [over, issue] of cases) {
      expect(refusal(await errorOf(() => createEntity(ctx, input(over))))).toEqual([issue]);
    }
    expect(await trace(t)).toEqual({ entities: 0, audit: 0, events: 0 });
    // The edges are accepted: empty VAT number, 4 and 20 characters, 120 and 200 long names.
    await createEntity(ctx, input({ code: 'E1', vatNumber: '' }));
    await createEntity(ctx, input({ code: 'E2', vatNumber: 'AB-12' }));
    await createEntity(
      ctx,
      input({ code: 'E3', vatNumber: 'A'.repeat(20), name: 'n'.repeat(120) }),
    );
    await createEntity(ctx, input({ code: 'E4', legalName: 'l'.repeat(200), country: null }));
    expect(await trace(t)).toEqual({ entities: 4, audit: 4, events: 4 });
  });

  it('counts lengths in characters as the column checks do, refusing text PostgreSQL cannot store', async () => {
    const { t, ctx } = await fresh();
    // 120 characters outside the Basic Multilingual Plane are 240 UTF-16 units: still allowed.
    const wide = '\u{20000}'.repeat(120);
    const created = await createEntity(
      ctx,
      input({ name: wide, address: { city: '\u{1F3D9}'.repeat(200) } }),
    );
    expect(created.name).toBe(wide);
    expect(
      refusal(await errorOf(() => createEntity(ctx, input({ code: 'W2', name: `${wide}x` })))),
    ).toEqual([{ path: 'name', code: 'too_long' }]);
    // A NUL character or half a surrogate pair is an input issue, never a failed statement.
    const cases: [Partial<EntityInput>, string][] = [
      [{ name: 'a\u0000b' }, 'name'],
      [{ legalName: 'x\uD800' }, 'legalName'],
      [{ registrationNumber: '\u0000' }, 'registrationNumber'],
      [{ address: { line1: 'Main\u0000' } }, 'address.line1'],
      [{ address: { city: '\uDC00' } }, 'address.city'],
    ];
    for (const [over, path] of cases) {
      expect(
        refusal(await errorOf(() => createEntity(ctx, input({ code: 'W3', ...over })))),
      ).toEqual([{ path, code: 'invalid_value' }]);
    }
    expect(
      refusal(
        await errorOf(() =>
          updateEntity(ctx, { id: created.id, expectedVersion: 1, patch: { name: 'a\u0000' } }),
        ),
      ),
    ).toEqual([{ path: 'name', code: 'invalid_value' }]);
    expect(await trace(t)).toEqual({ entities: 1, audit: 1, events: 1 });
  });

  it('answers a taken code with CONFLICT code_taken', async () => {
    const { t, ctx } = await fresh();
    await createEntity(ctx, input());
    expect(refusal(await errorOf(() => createEntity(ctx, input({ name: 'Other' }))))).toEqual({
      conflict: 'code_taken',
    });
    expect(await trace(t)).toEqual({ entities: 1, audit: 1, events: 1 });
  });

  it('lets one of two creates of one code at once succeed and answers the other code_taken', async () => {
    const { t, ctx } = await fresh();
    const results = await Promise.allSettled([
      createEntity(ctx, input({ name: 'One' })),
      createEntity(ctx, input({ name: 'Two' })),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const failed = results.filter((r) => r.status === 'rejected');
    expect(failed.map((r) => refusal(r.reason))).toEqual([{ conflict: 'code_taken' }]);
    expect(await trace(t)).toEqual({ entities: 1, audit: 1, events: 1 });
  });

  it('turns the unique refusal of a code written meanwhile into CONFLICT code_taken', async () => {
    const { t, ctx } = await fresh();
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let inserted = () => {};
    const written = new Promise<void>((resolve) => {
      inserted = resolve;
    });
    // Another writer holds an uncommitted row of the code: the create's own check does not see
    // it, its insert waits on the unique index and fails with 23505 once the writer commits.
    const holder = inTenant(
      'admin',
      t.target,
      t.tenantId,
      async (c) => {
        await c.query(
          `insert into tenant.legal_entities (tenant_id, id, code, base_currency)
           values ($1::uuid, $2::uuid, 'ACME', 'USD')`,
          [t.tenantId, newId()],
        );
        inserted();
        await gate;
      },
      true,
    );
    await written;
    const create = errorOf(() => createEntity(ctx, input()));
    await pause(400);
    release();
    await holder;
    expect(refusal(await create)).toEqual({ conflict: 'code_taken' });
    expect(await trace(t)).toEqual({ entities: 1, audit: 0, events: 0 });
  });
});

describe('the entity limit', () => {
  it('counts entities not archived against the limit and lets a raised limit pass', async () => {
    const { t, ctx } = await fresh({ [MONEY_ENTITIES_LIMIT_KEY]: 2 });
    const a = await createEntity(ctx, input({ code: 'A' }));
    const b = await createEntity(ctx, input({ code: 'B' }));
    expect(refusal(await errorOf(() => createEntity(ctx, input({ code: 'C' }))))).toEqual([
      { path: 'entities', code: 'too_many' },
    ]);
    // An archived entity does not count; restoring it does.
    await setEntityArchived(ctx, { id: b.id, archived: true });
    const c = await createEntity(ctx, input({ code: 'C' }));
    expect(
      refusal(await errorOf(() => setEntityArchived(ctx, { id: b.id, archived: false }))),
    ).toEqual([{ path: 'entities', code: 'too_many' }]);
    // The limit is read at write time: the same tenant with a raised limit.
    const raised = { ...ctx, limits: { [MONEY_ENTITIES_LIMIT_KEY]: 3 } };
    expect((await setEntityArchived(raised, { id: b.id, archived: false })).archivedAt).toBeNull();
    expect(refusal(await errorOf(() => createEntity(raised, input({ code: 'D' }))))).toEqual([
      { path: 'entities', code: 'too_many' },
    ]);
    expect((await listEntities(ctx.db)).map((e) => e.code)).toEqual(['A', 'B', 'C']);
    expect([a.isDefault, c.isDefault]).toEqual([true, false]);
    expect(await trace(t)).toEqual({ entities: 3, audit: 5, events: 5 });
  });

  it('defaults to 50 entities not archived when the limits map has no key', async () => {
    expect(MONEY_ENTITIES_LIMIT_KEY).toBe('money.entities');
    expect(MONEY_ENTITIES_LIMIT_DEFAULT).toBe(50);
    const { ctx, t } = await fresh();
    await seedMany(t, 49);
    await createEntity(ctx, input());
    expect(refusal(await errorOf(() => createEntity(ctx, input({ code: 'LAST' }))))).toEqual([
      { path: 'entities', code: 'too_many' },
    ]);
  });
});

describe('updateEntity', () => {
  it('writes the patch with [old, new] per changed member, raising version and updated_at', async () => {
    const { t, ctx } = await fresh();
    const created = await createEntity(ctx, input({ address: { line1: 'Old 1', city: 'Rome' } }));
    const stamp = await stampOf(t, created.id);
    await pause(5);
    const updated = await updateEntity(ctx, {
      id: created.id,
      expectedVersion: 1,
      patch: {
        code: 'ACME2',
        name: 'Acme',
        vatNumber: 'IT 1234',
        address: { city: 'Rome', line1: 'New 2' },
        timeZone: 'Europe/Rome',
      },
    });
    expect(updated).toMatchObject({
      code: 'ACME2',
      vatNumber: 'IT1234',
      timeZone: 'Europe/Rome',
      version: 2,
    });
    expect(await stampOf(t, created.id)).not.toBe(stamp);
    expect(await lastAudit(t)).toEqual({
      action: 'money.entity.update',
      object_id: created.id,
      detail: {
        changes: {
          code: ['ACME', 'ACME2'],
          vatNumber: ['', 'IT1234'],
          address: [
            { line1: 'Old 1', city: 'Rome' },
            { line1: 'New 2', city: 'Rome' },
          ],
          timeZone: ['UTC', 'Europe/Rome'],
        },
      },
    });
    expect((await eventsOf(t)).at(-1)).toEqual({
      topic: 'money.entity.updated',
      payload: { id: created.id },
    });
  });

  it('answers a stale expectedVersion with CONFLICT version, writing nothing', async () => {
    const { t, ctx } = await fresh();
    const created = await createEntity(ctx, input());
    await updateEntity(ctx, { id: created.id, expectedVersion: 1, patch: { name: 'Two' } });
    expect(
      refusal(
        await errorOf(() =>
          updateEntity(ctx, { id: created.id, expectedVersion: 1, patch: { name: 'Three' } }),
        ),
      ),
    ).toEqual({ conflict: 'version' });
    expect((await getEntityFor(ctx, created.id)).name).toBe('Two');
    expect(await trace(t)).toEqual({ entities: 1, audit: 2, events: 2 });
  });

  it('checks the members sent with the rules of create, and a taken code', async () => {
    const { t, ctx } = await fresh();
    const a = await createEntity(ctx, input({ code: 'A' }));
    await createEntity(ctx, input({ code: 'B' }));
    const patch = (p: Partial<EntityInput>) =>
      errorOf(() => updateEntity(ctx, { id: a.id, expectedVersion: 1, patch: p }));
    expect(refusal(await patch({ code: 'b' }))).toEqual([{ path: 'code', code: 'invalid_code' }]);
    expect(refusal(await patch({ baseCurrency: 'ABC' }))).toEqual([
      { path: 'baseCurrency', code: 'unknown_currency' },
    ]);
    expect(refusal(await patch({ country: 'X' }))).toEqual([
      { path: 'country', code: 'invalid_country' },
    ]);
    expect(refusal(await patch({ timeZone: 'UTC+2' }))).toEqual([
      { path: 'timeZone', code: 'invalid_time_zone' },
    ]);
    expect(refusal(await patch({ vatNumber: '12' }))).toEqual([
      { path: 'vatNumber', code: 'invalid_vat_number' },
    ]);
    expect(refusal(await patch({ name: 'x'.repeat(121) }))).toEqual([
      { path: 'name', code: 'too_long' },
    ]);
    expect(refusal(await patch({ rateType: '1x' }))).toEqual([
      { path: 'rateType', code: 'invalid_rate_type' },
    ]);
    expect(refusal(await patch({ code: 'B' }))).toEqual({ conflict: 'code_taken' });
    expect(await trace(t)).toEqual({ entities: 2, audit: 2, events: 2 });
    // A patch that changes nothing writes nothing.
    expect(await updateEntity(ctx, { id: a.id, expectedVersion: 1, patch: { code: 'A' } })).toEqual(
      a,
    );
    expect(await trace(t)).toEqual({ entities: 2, audit: 2, events: 2 });
  });

  it('keeps the base currency once it is locked, other members still change', async () => {
    const { t, ctx, db } = await fresh();
    const created = await createEntity(ctx, input());
    await commitChange(db, {
      actor,
      action: 'test.lock_currency',
      object: { kind: 'test', id: created.id },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => lockEntityCurrency(tx, created.id),
      audit: () => ({}),
      events: () => [{ topic: 'test.locked', payload: {} }],
    });
    const locked = await getEntityFor(ctx, created.id);
    expect(locked.currencyLockedAt).not.toBeNull();
    expect(
      refusal(
        await errorOf(() =>
          updateEntity(ctx, { id: created.id, expectedVersion: 1, patch: { baseCurrency: 'USD' } }),
        ),
      ),
    ).toEqual([{ path: 'baseCurrency', code: 'locked' }]);
    const same = await updateEntity(ctx, {
      id: created.id,
      expectedVersion: 1,
      patch: { baseCurrency: 'EUR', legalName: 'Acme SpA' },
    });
    expect(same).toMatchObject({ baseCurrency: 'EUR', legalName: 'Acme SpA', version: 2 });
    expect(await trace(t)).toEqual({ entities: 1, audit: 2, events: 2 });
  });

  it('turns the unique refusal of a code written meanwhile into CONFLICT code_taken', async () => {
    const { t, ctx } = await fresh();
    const a = await createEntity(ctx, input({ code: 'A' }));
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let inserted = () => {};
    const written = new Promise<void>((resolve) => {
      inserted = resolve;
    });
    const holder = inTenant(
      'admin',
      t.target,
      t.tenantId,
      async (c) => {
        await c.query(
          `insert into tenant.legal_entities (tenant_id, id, code, base_currency)
           values ($1::uuid, $2::uuid, 'B', 'USD')`,
          [t.tenantId, newId()],
        );
        inserted();
        await gate;
      },
      true,
    );
    await written;
    const update = errorOf(() =>
      updateEntity(ctx, { id: a.id, expectedVersion: 1, patch: { code: 'B' } }),
    );
    await pause(400);
    release();
    await holder;
    expect(refusal(await update)).toEqual({ conflict: 'code_taken' });
    expect((await getEntityFor(ctx, a.id)).code).toBe('A');
  });
});

describe('setEntityArchived', () => {
  it('archives and restores with their own actions, refusing the default', async () => {
    const { t, ctx } = await fresh();
    const main = await createEntity(ctx, input({ code: 'MAIN' }));
    const other = await createEntity(ctx, input({ code: 'B' }));
    expect(
      refusal(await errorOf(() => setEntityArchived(ctx, { id: main.id, archived: true }))),
    ).toEqual([{ path: 'id', code: 'is_default' }]);
    const stamp = await stampOf(t, other.id);
    await pause(5);
    const archived = await setEntityArchived(ctx, { id: other.id, archived: true });
    expect(archived.archivedAt).not.toBeNull();
    expect(archived.version).toBe(2);
    expect(await stampOf(t, other.id)).not.toBe(stamp);
    expect(await lastAudit(t)).toEqual({
      action: 'money.entity.archive',
      object_id: other.id,
      detail: { changes: { archivedAt: [null, archived.archivedAt] } },
    });
    // Archiving it again writes nothing.
    expect(await setEntityArchived(ctx, { id: other.id, archived: true })).toEqual(archived);
    expect(await trace(t)).toEqual({ entities: 2, audit: 3, events: 3 });

    const restored = await setEntityArchived(ctx, { id: other.id, archived: false });
    expect(restored).toMatchObject({ archivedAt: null, version: 3 });
    expect(await lastAudit(t)).toEqual({
      action: 'money.entity.restore',
      object_id: other.id,
      detail: { changes: { archivedAt: [archived.archivedAt, null] } },
    });
    expect((await eventsOf(t)).slice(-2)).toEqual([
      { topic: 'money.entity.updated', payload: { id: other.id } },
      { topic: 'money.entity.updated', payload: { id: other.id } },
    ]);
  });
});

describe('setDefaultEntity', () => {
  it('moves the flag in one change, refusing an archived entity', async () => {
    const { t, ctx } = await fresh();
    const main = await createEntity(ctx, input({ code: 'MAIN' }));
    const other = await createEntity(ctx, input({ code: 'B' }));
    const gone = await createEntity(ctx, input({ code: 'C' }));
    await setEntityArchived(ctx, { id: gone.id, archived: true });
    expect(refusal(await errorOf(() => setDefaultEntity(ctx, { id: gone.id })))).toEqual([
      { path: 'id', code: 'archived' },
    ]);

    const made = await setDefaultEntity(ctx, { id: other.id });
    expect(made).toMatchObject({ isDefault: true, version: 2 });
    expect(await getEntityFor(ctx, main.id)).toMatchObject({ isDefault: false, version: 2 });
    expect(await lastAudit(t)).toEqual({
      action: 'money.entity.default',
      object_id: other.id,
      detail: { changes: { isDefault: [false, true] } },
    });
    expect((await eventsOf(t)).slice(-2)).toEqual([
      { topic: 'money.entity.updated', payload: { id: other.id } },
      { topic: 'money.entity.updated', payload: { id: main.id } },
    ]);
    // The default itself is answered unchanged, nothing written.
    expect(await setDefaultEntity(ctx, { id: other.id })).toEqual(made);
    expect(await trace(t)).toEqual({ entities: 3, audit: 5, events: 6 });
  });

  it('leaves exactly one default after two calls at once', async () => {
    const { t, ctx } = await fresh();
    await createEntity(ctx, input({ code: 'MAIN' }));
    const b = await createEntity(ctx, input({ code: 'B' }));
    const c = await createEntity(ctx, input({ code: 'C' }));
    const results = await Promise.allSettled([
      setDefaultEntity(ctx, { id: b.id }),
      setDefaultEntity(ctx, { id: c.id }),
    ]);
    for (const r of results) {
      if (r.status === 'rejected') expect(refusal(r.reason)).toEqual({ conflict: 'version' });
    }
    const defaults = await admin<{ n: number }>(
      t,
      `select count(*)::int as n from tenant.legal_entities where is_default`,
    );
    expect(defaults[0]?.n).toBe(1);
    const flagged = (await listEntities(ctx.db)).filter((e) => e.isDefault).map((e) => e.id);
    expect([b.id, c.id]).toContain(flagged[0]);
  });

  it('turns the unique refusal of a default set meanwhile into CONFLICT version', async () => {
    const { t, ctx } = await fresh();
    const main = await createEntity(ctx, input({ code: 'MAIN' }));
    const b = await createEntity(ctx, input({ code: 'B' }));
    const c = await createEntity(ctx, input({ code: 'C' }));
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let moved = () => {};
    const written = new Promise<void>((resolve) => {
      moved = resolve;
    });
    // Another writer moves the flag to C without the entity lock and holds it uncommitted.
    const holder = inTenant(
      'admin',
      t.target,
      t.tenantId,
      async (conn) => {
        await conn.query(
          `update tenant.legal_entities set is_default = false where id = $1::uuid`,
          [main.id],
        );
        await conn.query(`update tenant.legal_entities set is_default = true where id = $1::uuid`, [
          c.id,
        ]);
        moved();
        await gate;
      },
      true,
    );
    await written;
    const change = errorOf(() => setDefaultEntity(ctx, { id: b.id }));
    await pause(400);
    release();
    await holder;
    expect(refusal(await change)).toEqual({ conflict: 'version' });
    const flagged = (await listEntities(ctx.db)).filter((e) => e.isDefault).map((e) => e.id);
    expect(flagged).toEqual([c.id]);
  });
});

describe('the name rule', () => {
  it('shows an empty stored name as the workspace name', async () => {
    const { ctx } = await fresh();
    const created = await createEntity(ctx, input({ name: '' }));
    expect(created.name).toBe('Workspace Co');
    expect((await listEntities(ctx.db))[0]?.name).toBe('');
    expect((await listEntitiesFor(ctx)).map((e) => e.name)).toEqual(['Workspace Co']);
    expect((await getEntityFor(ctx, created.id)).name).toBe('Workspace Co');
    const updated = await updateEntity(ctx, {
      id: created.id,
      expectedVersion: 1,
      patch: { legalName: 'Legal' },
    });
    expect(updated.name).toBe('Workspace Co');
    const named = await updateEntity(ctx, {
      id: created.id,
      expectedVersion: 2,
      patch: { name: 'Own' },
    });
    expect(named.name).toBe('Own');
  });
});

describe('ids the tenant does not hold', () => {
  it('answers an unknown, a malformed and another tenant’s id with the same NOT_FOUND', async () => {
    const { t, ctx } = await fresh();
    const other = await fresh();
    await createEntity(ctx, input());
    const theirs = await createEntity(other.ctx, input({ code: 'THEIRS' }));
    for (const id of [newId(), 'not-an-id', theirs.id]) {
      const answers = await Promise.all([
        errorOf(() => getEntityFor(ctx, id)),
        errorOf(() => updateEntity(ctx, { id, expectedVersion: 1, patch: { name: 'X' } })),
        errorOf(() => setEntityArchived(ctx, { id, archived: true })),
        errorOf(() => setDefaultEntity(ctx, { id })),
      ]);
      for (const answer of answers) {
        expect(answer).toBeInstanceOf(MoneyEntityNotFound);
        expect((answer as Error).message).toBe('legal entity not found');
      }
    }
    expect(await getEntityFor(other.ctx, theirs.id)).toEqual(theirs);
    expect(await trace(t)).toEqual({ entities: 1, audit: 1, events: 1 });
    expect(await trace(other.t)).toEqual({ entities: 1, audit: 1, events: 1 });
  });
});

describe('usableCurrencies', () => {
  it('answers USD when the tenant has neither currencies nor entities', async () => {
    const { db } = await fresh();
    expect(await usableCurrencies(db)).toEqual(['USD']);
  });

  it('answers the tenant list by position, then code', async () => {
    const { t, db } = await fresh();
    await admin(
      t,
      `insert into tenant.currencies (tenant_id, code, position)
       values ($1::uuid, 'JPY', 2), ($1::uuid, 'GBP', 1), ($1::uuid, 'CHF', 2)`,
      [t.tenantId],
      true,
    );
    expect(await usableCurrencies(db)).toEqual(['GBP', 'CHF', 'JPY']);
  });

  it('puts the missing base currencies of live entities in front, default first', async () => {
    const { t, db, ctx } = await fresh();
    await createEntity(ctx, input({ code: 'MAIN', baseCurrency: 'SEK' }));
    await createEntity(ctx, input({ code: 'A', baseCurrency: 'NOK' }));
    await createEntity(ctx, input({ code: 'B', baseCurrency: 'GBP' }));
    const gone = await createEntity(ctx, input({ code: 'C', baseCurrency: 'PLN' }));
    await setEntityArchived(ctx, { id: gone.id, archived: true });
    expect(await usableCurrencies(db)).toEqual(['SEK', 'NOK', 'GBP']);
    await admin(
      t,
      `insert into tenant.currencies (tenant_id, code, position)
       values ($1::uuid, 'EUR', 0), ($1::uuid, 'GBP', 1)`,
      [t.tenantId],
      true,
    );
    expect(await usableCurrencies(db)).toEqual(['SEK', 'NOK', 'EUR', 'GBP']);
  });
});

describe('the rules once a country pack is applied', () => {
  beforeEach(() => {
    usePackRegistryForTests(fixtureRegistry());
    usePackAppliersForTests([]);
  });
  afterEach(() => {
    usePackRegistryForTests(null);
    usePackAppliersForTests(null);
  });

  /** A fresh workspace with one entity of `XA` whose pack is applied. */
  async function applied(over: Partial<EntityInput> = {}) {
    const f = await fresh();
    const { id } = await createEntity(f.ctx, input({ country: 'XA', ...over }));
    await applyPack(f.ctx, { legalEntityId: id });
    return { ...f, id };
  }
  const update = (f: Fixture, id: string, expectedVersion: number, patch: Partial<EntityInput>) =>
    updateEntity(f.ctx, { id, expectedVersion, patch });
  /** Everything a change may write: the entity rows and the counts of audit rows and events. */
  async function held(f: Fixture) {
    return { rows: await listEntities(f.db), ...(await trace(f.t)) };
  }
  /** The patch is refused with exactly `issues`, and nothing is written. */
  async function refused(
    f: Fixture & { id: string },
    patch: Partial<EntityInput>,
    issues: { path: string; code: string }[],
  ) {
    const before = await held(f);
    const { version } = await getEntityFor(f.ctx, f.id);
    expect(refusal(await errorOf(() => update(f, f.id, version, patch)))).toEqual(issues);
    expect(await held(f)).toEqual(before);
  }
  /** `XA` with `change` made to a clone, beside `XU`. */
  function useXa(change: (pack: CountryPack) => void): void {
    const xa = structuredClone(FIXTURE_PACKS.xa) as CountryPack;
    change(xa);
    usePackRegistryForTests(createRegistry([xa, FIXTURE_PACKS.xu]));
  }

  const countryLocked = { path: 'country', code: 'locked' };
  const notInPack = { path: 'fiscalYearStartMonth', code: 'not_in_pack' };

  it('fixes the country: not another one and not none, the same one is no change', async () => {
    const f = await applied();
    for (const country of ['XU', 'SE', null, '']) {
      await refused(f, { country }, [countryLocked]);
      await refused(f, { country, legalName: 'Kept out' }, [countryLocked]);
    }
    const same = await update(f, f.id, 1, { country: 'XA', legalName: 'Legal' });
    expect(same).toMatchObject({ country: 'XA', legalName: 'Legal', version: 2 });
    expect(await lastAudit(f.t)).toMatchObject({
      detail: { changes: { legalName: ['', 'Legal'] } },
    });
  });

  it('lets the fiscal year start only in a month the pack allows', async () => {
    const f = await applied();
    for (const fiscalYearStartMonth of [2, 3, 12]) {
      await refused(f, { fiscalYearStartMonth }, [notInPack]);
    }
    for (const [index, fiscalYearStartMonth] of [4, 7, 10, 1].entries()) {
      const changed = await update(f, f.id, index + 1, { fiscalYearStartMonth });
      expect(changed).toMatchObject({ fiscalYearStartMonth, version: index + 2 });
    }
  });

  it('answers a patch that changes nothing with the stored entity, nothing written', async () => {
    const f = await applied({ fiscalYearStartMonth: 4 });
    const before = await held(f);
    const stored = await getEntityFor(f.ctx, f.id);
    expect(await update(f, f.id, 1, { country: 'XA', fiscalYearStartMonth: 4 })).toEqual(stored);
    expect(await held(f)).toEqual(before);
  });

  it('answers both issues together with the older ones', async () => {
    const f = await applied();
    await commitChange(f.db, {
      actor,
      action: 'test.lock_currency',
      object: { kind: 'test', id: f.id },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => lockEntityCurrency(tx, f.id),
      audit: () => ({}),
      events: () => [{ topic: 'test.locked', payload: {} }],
    });
    await refused(
      f,
      { timeZone: 'Mars/Base', baseCurrency: 'USD', country: 'XU', fiscalYearStartMonth: 2 },
      [
        { path: 'timeZone', code: 'invalid_time_zone' },
        { path: 'baseCurrency', code: 'locked' },
        countryLocked,
        notInPack,
      ],
    );
  });

  it('sets no month rule for a pack without a fiscal year; the country stays fixed', async () => {
    const f = await applied();
    useXa((pack) => {
      delete pack.fiscalYear;
    });
    await refused(f, { country: 'XU' }, [countryLocked]);
    expect(await update(f, f.id, 1, { fiscalYearStartMonth: 2 })).toMatchObject({
      fiscalYearStartMonth: 2,
      version: 2,
    });
  });

  it('sets no month rule for a country whose pack is gone; the country stays fixed', async () => {
    const f = await applied();
    usePackRegistryForTests(createRegistry([FIXTURE_PACKS.xu]));
    await refused(f, { country: 'XU', fiscalYearStartMonth: 2 }, [countryLocked]);
    expect(await update(f, f.id, 1, { fiscalYearStartMonth: 2 })).toMatchObject({
      country: 'XA',
      fiscalYearStartMonth: 2,
      version: 2,
    });
  });

  it('keeps a stored month the pack no longer allows, other members still change', async () => {
    const f = await applied({ fiscalYearStartMonth: 4 });
    useXa((pack) => {
      pack.fiscalYear = { defaultStartMonth: 1, allowedStartMonths: [1] };
    });
    expect(await update(f, f.id, 1, { legalName: 'Legal', fiscalYearStartMonth: 4 })).toMatchObject(
      { legalName: 'Legal', fiscalYearStartMonth: 4, version: 2 },
    );
    await refused(f, { fiscalYearStartMonth: 7 }, [notInPack]);
    expect(await update(f, f.id, 2, { fiscalYearStartMonth: 1 })).toMatchObject({
      fiscalYearStartMonth: 1,
      version: 3,
    });
  });

  it('leaves an entity without an applied pack free to change both', async () => {
    const f = await applied();
    // Another entity of the same workspace: the row of the first one does not count for it.
    const other = await createEntity(f.ctx, input({ code: 'FREE', country: 'XA' }));
    expect(await update(f, other.id, 1, { fiscalYearStartMonth: 2 })).toMatchObject({
      fiscalYearStartMonth: 2,
    });
    expect(await update(f, other.id, 2, { country: 'XU', fiscalYearStartMonth: 3 })).toMatchObject({
      country: 'XU',
      fiscalYearStartMonth: 3,
    });
    expect(await update(f, other.id, 3, { country: null })).toMatchObject({
      country: null,
      version: 4,
    });
  });

  it('never leaves a row whose pack is not that of the stored country, apply and change at once', async () => {
    const f = await fresh();
    for (let round = 0; round < 6; round++) {
      const { id } = await createEntity(f.ctx, input({ code: `R${round}`, country: 'XA' }));
      const calls = [
        () => applyPack(f.ctx, { legalEntityId: id }),
        () => update(f, id, 1, { country: 'XU' }),
      ];
      if (round % 2 === 1) calls.reverse();
      const [first, second] = await Promise.all(
        calls.map((call) => call().then(() => 'done', refusal)),
      );
      const { country } = await getEntityFor(f.ctx, id);
      const rows = await admin<{ pack_id: string }>(
        f.t,
        `select pack_id from tenant.country_pack_entities where legal_entity_id = $1::uuid`,
        [id],
      );
      // The apply always writes its row, of the country it found under the entity lock.
      expect(rows).toEqual([{ pack_id: country?.toLowerCase() }]);
      // Either the change came first, or it is refused because the row is there.
      expect([first, second].filter((answer) => answer !== 'done')).toEqual(
        country === 'XA' ? [[countryLocked]] : [],
      );
    }
  });
});
