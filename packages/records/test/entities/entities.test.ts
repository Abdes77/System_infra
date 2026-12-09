// Entity helpers (design part 14, D16 and 4.2): reads see only the tenant's own rows and never
// fail on a malformed id; `ensureDefaultEntity` writes at most one audited change, survives a race
// and restores a `MAIN` row; `lockEntityCurrency` sets the time once.
import { commitChange, getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, describe, expect, it } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import {
  defaultEntity,
  ensureDefaultEntity,
  entitiesIn,
  getEntity,
  listEntities,
  lockEntityCurrency,
} from '../../src/entities.ts';

const actor = { userId: newId(), staffId: null, requestId: 'test.entities' };
const tenants: TestTenant[] = [];

async function fresh(): Promise<{ t: TestTenant; db: TenantDb }> {
  const t = await createTestTenant();
  tenants.push(t);
  return { t, db: getTenantDb(t.tenantId) };
}
const admin = (t: TestTenant, text: string, params: unknown[] = [], commit = false) =>
  inTenant('admin', t.target, t.tenantId, (c) => c.query(text, params), commit);

/** Inserts a row directly (setup only), committed. */
async function seed(t: TestTenant, code: string, extra: { archived?: boolean } = {}) {
  const id = newId();
  await admin(
    t,
    `insert into tenant.legal_entities (tenant_id, id, code, name, base_currency, archived_at)
     values ($1::uuid, $2::uuid, $3, $4, 'EUR', case when $5::boolean then now() end)`,
    [t.tenantId, id, code, `Entity ${code}`, extra.archived === true],
    true,
  );
  return id;
}
async function trace(t: TestTenant) {
  const [row] = await admin(
    t,
    `select (select count(*) from tenant.legal_entities)::int as entities,
            (select count(*) from tenant.audit_log where object_kind = 'legal_entity')::int as audit,
            (select count(*) from tenant.outbox where topic like 'money.entity.%')::int as events`,
  );
  return row as { entities: number; audit: number; events: number };
}

afterAll(async () => {
  for (const t of tenants) await purgeTenant(t.tenantId);
});

describe('ensureDefaultEntity', () => {
  it('creates the default with the column defaults, once, with one audit row and event', async () => {
    const { t, db } = await fresh();
    expect(await defaultEntity(db)).toBeNull();
    const first = await ensureDefaultEntity(db, actor, { name: 'Acme' });
    expect(first).toMatchObject({
      code: 'MAIN',
      name: 'Acme',
      legalName: '',
      country: null,
      registrationNumber: '',
      vatNumber: '',
      address: {},
      baseCurrency: 'USD',
      rateType: 'spot',
      fiscalYearStartMonth: 1,
      timeZone: 'UTC',
      isDefault: true,
      archivedAt: null,
      currencyLockedAt: null,
      version: 1,
    });
    const second = await ensureDefaultEntity(db, actor, { name: 'Other' });
    expect(second).toEqual(first);
    expect(await trace(t)).toEqual({ entities: 1, audit: 1, events: 1 });
    const [audit] = await admin(
      t,
      `select action, object_id::text as object_id, detail from tenant.audit_log
        where object_kind = 'legal_entity'`,
    );
    expect(audit).toMatchObject({
      action: 'money.entity.create',
      object_id: first.id,
      detail: {
        changes: {
          id: [null, first.id],
          code: [null, 'MAIN'],
          name: [null, 'Acme'],
          baseCurrency: [null, 'USD'],
          isDefault: [null, true],
        },
      },
    });
    const [event] = await admin(
      t,
      `select topic, payload from tenant.outbox where topic like 'money.entity.%'`,
    );
    expect(event).toEqual({ topic: 'money.entity.created', payload: { id: first.id } });
  });

  it('takes the code and base currency it is given', async () => {
    const { db } = await fresh();
    const made = await ensureDefaultEntity(db, actor, {
      name: '',
      code: 'HQ1',
      baseCurrency: 'EUR',
    });
    expect(made).toMatchObject({ code: 'HQ1', name: '', baseCurrency: 'EUR', isDefault: true });
  });

  it('gives one row when two calls run at once, and both return it', async () => {
    for (let round = 0; round < 3; round++) {
      const { t, db } = await fresh();
      const [x, y] = await Promise.all([
        ensureDefaultEntity(db, actor, { name: 'X' }),
        ensureDefaultEntity(getTenantDb(t.tenantId), actor, { name: 'Y' }),
      ]);
      expect(x).toEqual(y);
      expect(await trace(t)).toEqual({ entities: 1, audit: 1, events: 1 });
    }
  });

  it('makes an existing MAIN row without the flag the default', async () => {
    const { t, db } = await fresh();
    const id = await seed(t, 'MAIN');
    const made = await ensureDefaultEntity(db, actor, { name: 'Ignored' });
    expect(made).toMatchObject({
      id,
      name: 'Entity MAIN',
      baseCurrency: 'EUR',
      isDefault: true,
      version: 2,
    });
    expect(await trace(t)).toEqual({ entities: 1, audit: 1, events: 1 });
    const [audit] = await admin(
      t,
      `select action, object_kind, object_id::text as object_id, detail from tenant.audit_log
        where object_kind = 'legal_entity'`,
    );
    expect(audit).toEqual({
      action: 'money.entity.default',
      object_kind: 'legal_entity',
      object_id: id,
      detail: { changes: { isDefault: [false, true] } },
    });
    const [event] = await admin(
      t,
      `select topic, payload from tenant.outbox where topic like 'money.entity.%'`,
    );
    expect(event).toEqual({ topic: 'money.entity.updated', payload: { id } });
    expect(await ensureDefaultEntity(db, actor, { name: 'Again' })).toEqual(made);
    expect((await trace(t)).audit).toBe(1);
  });

  it('restores an archived MAIN row and makes it the default in one change', async () => {
    const { t, db } = await fresh();
    const id = await seed(t, 'MAIN', { archived: true });
    const before = await getEntity(db, id);
    expect(before?.archivedAt).toEqual(expect.any(String));
    const made = await ensureDefaultEntity(db, actor, { name: 'Ignored' });
    expect(made).toMatchObject({ id, isDefault: true, archivedAt: null, version: 2 });
    const [audit] = await admin(
      t,
      `select detail from tenant.audit_log where object_kind = 'legal_entity'`,
    );
    expect(audit).toEqual({
      detail: { changes: { isDefault: [false, true], archivedAt: [before?.archivedAt, null] } },
    });
    expect(await trace(t)).toEqual({ entities: 1, audit: 1, events: 1 });
  });

  it('two calls at once on a MAIN row without the flag write one change', async () => {
    const { t, db } = await fresh();
    const id = await seed(t, 'MAIN');
    const [x, y] = await Promise.all([
      ensureDefaultEntity(db, actor, { name: 'X' }),
      ensureDefaultEntity(getTenantDb(t.tenantId), actor, { name: 'Y' }),
    ]);
    expect(x).toEqual(y);
    expect(x.id).toBe(id);
    expect(await trace(t)).toEqual({ entities: 1, audit: 1, events: 1 });
  });

  /** A handle whose first read is followed by `meanwhile`: another writer acts in between. */
  function raced(t: TestTenant, meanwhile: () => Promise<unknown>): TenantDb {
    const db = getTenantDb(t.tenantId);
    const read = db.read.bind(db);
    let first = true;
    db.read = async (fn) => {
      const result = await read(fn);
      if (first) {
        first = false;
        await meanwhile();
      }
      return result;
    };
    return db;
  }

  it('returns the winner when a default appears between its read and its insert', async () => {
    const { t } = await fresh();
    let winner = '';
    const db = raced(t, async () => {
      winner = newId();
      await admin(
        t,
        `insert into tenant.legal_entities (tenant_id, id, code, name, base_currency, is_default)
         values ($1::uuid, $2::uuid, 'MAIN', 'Winner', 'EUR', true)`,
        [t.tenantId, winner],
        true,
      );
    });
    const made = await ensureDefaultEntity(db, actor, { name: 'Loser' });
    expect(made).toMatchObject({ id: winner, name: 'Winner', isDefault: true, version: 1 });
    expect(await trace(t)).toEqual({ entities: 1, audit: 0, events: 0 });
  });

  it('makes a same-code row inserted meanwhile the default after the refused insert', async () => {
    const { t } = await fresh();
    let other = '';
    const db = raced(t, async () => {
      other = await seed(t, 'MAIN');
    });
    const made = await ensureDefaultEntity(db, actor, { name: 'Loser' });
    expect(made).toMatchObject({ id: other, isDefault: true, version: 2 });
    expect(await trace(t)).toEqual({ entities: 1, audit: 1, events: 1 });
  });

  it('returns the row when it is made default between its read and its update', async () => {
    const { t } = await fresh();
    const id = await seed(t, 'MAIN');
    const db = raced(t, () =>
      admin(
        t,
        `update tenant.legal_entities set is_default = true where tenant_id = $1::uuid and id = $2::uuid`,
        [t.tenantId, id],
        true,
      ),
    );
    const made = await ensureDefaultEntity(db, actor, { name: 'Loser' });
    expect(made).toMatchObject({ id, isDefault: true, version: 1 });
    expect(await trace(t)).toEqual({ entities: 1, audit: 0, events: 0 });
  });

  it('audits the archive time it clears as it is under the lock', async () => {
    const { t } = await fresh();
    const id = await seed(t, 'MAIN');
    const db = raced(t, () =>
      admin(
        t,
        `update tenant.legal_entities set archived_at = '2026-01-02T03:04:05Z'
          where tenant_id = $1::uuid and id = $2::uuid`,
        [t.tenantId, id],
        true,
      ),
    );
    const made = await ensureDefaultEntity(db, actor, { name: 'Ignored' });
    expect(made).toMatchObject({ id, isDefault: true, archivedAt: null });
    const [audit] = await admin(
      t,
      `select detail from tenant.audit_log where object_kind = 'legal_entity'`,
    );
    expect(audit).toEqual({
      detail: {
        changes: { isDefault: [false, true], archivedAt: ['2026-01-02T03:04:05.000Z', null] },
      },
    });
  });

  it('rethrows an error that is not a lost race', async () => {
    const { t, db } = await fresh();
    await expect(
      ensureDefaultEntity(db, actor, { name: 'x', code: 'bad code' }),
    ).rejects.toMatchObject({
      code: '23514',
    });
    expect(await trace(t)).toEqual({ entities: 0, audit: 0, events: 0 });
  });
});

describe('reads', () => {
  it('lists every entity by code, archived ones too, and finds the default', async () => {
    const { t, db } = await fresh();
    expect(await listEntities(db)).toEqual([]);
    const zed = await seed(t, 'ZED');
    const old = await seed(t, 'OLD', { archived: true });
    const main = await ensureDefaultEntity(db, actor, { name: 'Acme' });
    const list = await listEntities(db);
    expect(list.map((e) => [e.code, e.id])).toEqual([
      ['MAIN', main.id],
      ['OLD', old],
      ['ZED', zed],
    ]);
    expect(list[1]?.archivedAt).toEqual(expect.any(String));
    expect(await defaultEntity(db)).toEqual(main);
    expect(await getEntity(db, zed)).toEqual(list[2]);
  });

  it('never returns another tenant’s entity and never fails on a malformed id', async () => {
    const { db: dbA } = await fresh();
    const { db: dbB } = await fresh();
    const a = await ensureDefaultEntity(dbA, actor, { name: 'A' });
    const b = await ensureDefaultEntity(dbB, actor, { name: 'B' });
    expect(await getEntity(dbA, b.id)).toBeNull();
    expect(await getEntity(dbA, 'not-a-uuid')).toBeNull();
    expect(await getEntity(dbA, '')).toBeNull();
    expect(await getEntity(dbA, newId())).toBeNull();
    expect(await getEntity(dbA, a.id)).toEqual(a);
    const found = await dbA.read((tx) => entitiesIn(tx, [a.id, b.id, 'not-a-uuid', newId(), a.id]));
    expect([...found.keys()]).toEqual([a.id]);
    expect(found.get(a.id)).toEqual(a);
    expect((await dbA.read((tx) => entitiesIn(tx, []))).size).toBe(0);
    expect(await listEntities(dbA)).toEqual([a]);
  });

  it('entitiesIn reads all ids in one statement', async () => {
    const { t, db } = await fresh();
    const main = await ensureDefaultEntity(db, actor, { name: 'Acme' });
    const other = await seed(t, 'SUB');
    let statements = 0;
    const found = await db.read((tx) =>
      entitiesIn(
        {
          tenantId: tx.tenantId,
          query: (text, params) => {
            statements++;
            return tx.query(text, params);
          },
        },
        [main.id, other],
      ),
    );
    expect(statements).toBe(1);
    expect([...found.keys()].sort()).toEqual([main.id, other].sort());
  });
});

describe('lockEntityCurrency', () => {
  const lock = (db: TenantDb, id: string) =>
    commitChange(db, {
      actor,
      action: 'test.lock',
      object: { kind: 'legal_entity', id },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => lockEntityCurrency(tx, id),
      audit: () => ({}),
      events: () => [{ topic: 'test.lock', payload: {} }],
    });

  it('sets the time once and keeps it on a second call', async () => {
    const { db } = await fresh();
    const main = await ensureDefaultEntity(db, actor, { name: 'Acme' });
    expect(main.currencyLockedAt).toBeNull();
    await lock(db, main.id);
    const first = (await getEntity(db, main.id))?.currencyLockedAt;
    expect(first).toEqual(expect.any(String));
    await new Promise((resolve) => setTimeout(resolve, 20));
    await lock(db, main.id);
    expect((await getEntity(db, main.id))?.currencyLockedAt).toBe(first);
  });

  it('does nothing for an id of another tenant or no row', async () => {
    const { db: dbA } = await fresh();
    const { db: dbB } = await fresh();
    const b = await ensureDefaultEntity(dbB, actor, { name: 'B' });
    await lock(dbA, b.id);
    await lock(dbA, newId());
    await commitChange(dbA, {
      actor,
      action: 'test.lock',
      object: { kind: 'legal_entity', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => lockEntityCurrency(tx, 'not-a-uuid'),
      audit: () => ({}),
      events: () => [{ topic: 'test.lock', payload: {} }],
    });
    expect((await getEntity(dbB, b.id))?.currencyLockedAt).toBeNull();
  });
});
