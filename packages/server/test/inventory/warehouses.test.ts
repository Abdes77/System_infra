// Warehouse settings (docs/design/part-16.md 4.3, 4.4): the list with units not set up, archived
// and of other kinds; the settings posting reads and locks; every refusal of a save with its code
// and path, writing nothing and telling nothing of another tenant; one audit row and one event per
// save; and the locks: two saves at once, a save beside a posting, beside a change that holds the
// entity, an entity or a unit archived meanwhile, and a change of the unit's kind in either order.
import {
  commitChange,
  getTenantDb,
  type JsonObject,
  type TenantDb,
  type TenantWriteTx,
  type TestTenant,
  ValidationError,
  WAREHOUSE_UNSET,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import type { OrgUnit, OrgUnitInput } from '@erp/permissions';
import { saveOrgUnit } from '@erp/permissions/server';
import { lockEntityCurrency } from '@erp/records/entities';
import { afterAll, describe, expect, it } from 'vitest';
import { insertSql, inTenant } from '../../../db/test/contract/support.ts';
import { tenantRows } from '../../../db/test/tenant-rows.ts';
import {
  listWarehouses,
  saveWarehouse,
  WarehouseConflict,
  type WarehouseInput,
  warehouseSettings,
} from '../../src/inventory/warehouses.ts';
import {
  createEntity,
  type MoneyCallContext,
  setEntityArchived,
} from '../../src/money/entities.ts';

const actor = { userId: newId(), staffId: null, requestId: 'test.inventory.warehouses' };
const tenants: TestTenant[] = [];

interface Fixture {
  t: TestTenant;
  db: TenantDb;
  ctx: { db: TenantDb; actor: typeof actor };
  money: MoneyCallContext;
  /** A warehouse that is not set up. */
  unit: OrgUnit;
  /** Two live entities; `main` is the default one. */
  main: string;
  second: string;
}

const saveUnit = (db: TenantDb, over: Partial<OrgUnitInput> = {}) =>
  saveOrgUnit(db, actor, { parentId: null, kind: 'warehouse', name: { en: 'North' }, ...over });

async function fresh(): Promise<Fixture> {
  const t = await createTestTenant();
  tenants.push(t);
  const db = getTenantDb(t.tenantId);
  const money = { db, actor, tenant: { id: t.tenantId, name: 'Workspace Co' }, limits: {} };
  const main = await createEntity(money, { code: 'MAIN', name: 'Main', baseCurrency: 'EUR' });
  const second = await createEntity(money, { code: 'TWO', name: 'Two', baseCurrency: 'EUR' });
  const unit = await saveUnit(db, { code: 'WH-1' });
  return { t, db, ctx: { db, actor }, money, unit, main: main.id, second: second.id };
}

const admin = <T = Record<string, unknown>>(
  t: TestTenant,
  text: string,
  params: unknown[] = [],
  commit = false,
) => inTenant('admin', t.target, t.tenantId, (c) => c.query(text, params), commit) as Promise<T[]>;

/** A committed balance row of the warehouse; answers its id. */
async function addBalance(t: TestTenant, warehouseId: string, over: JsonObject = {}) {
  const made = tenantRows.rt_stock_balance?.(t.tenantId);
  if (!made) throw new Error('no factory of rt_stock_balance');
  const row = { ...made.row, warehouse_id: warehouseId, ...over };
  const { text, params } = insertSql('rt_stock_balance', row);
  await admin(t, text, params, true);
  return String(row.id);
}

/** What the saves of the tenant left behind. */
async function trace(t: TestTenant) {
  const [row] = await admin<{ rows: number; audit: number; events: number }>(
    t,
    `select (select count(*) from tenant.inventory_warehouses)::int as rows,
            (select count(*) from tenant.audit_log where object_kind = 'warehouse')::int as audit,
            (select count(*) from tenant.outbox where topic like 'inventory.%')::int as events`,
  );
  return row;
}
async function lastAudit(t: TestTenant) {
  const [row] = await admin(
    t,
    `select action, object_id::text as object_id, actor_user_id::text as actor, detail
       from tenant.audit_log where object_kind = 'warehouse' order by at desc, id desc limit 1`,
  );
  return row;
}
const storedRow = async (t: TestTenant, orgUnitId: string) =>
  (
    await admin(
      t,
      `select legal_entity_id::text as entity, allow_negative, address, version,
              updated_by::text as updated_by, updated_at > created_at as touched
         from tenant.inventory_warehouses where org_unit_id = $1::uuid`,
      [orgUnitId],
    )
  )[0];

/** What `fn` was refused with: the issues, the conflict's reason, else the error itself. */
const refusalOf = (fn: Promise<unknown>): Promise<unknown> =>
  fn.then(
    () => 'no error was thrown',
    (e: unknown) =>
      e instanceof ValidationError
        ? e.issues.map(({ path, code }) => ({ path, code }))
        : e instanceof WarehouseConflict
          ? { code: e.code, reason: e.reason }
          : e,
  );
const CONFLICT = { code: 'CONFLICT', reason: 'version' };
const notWarehouse = [{ path: 'orgUnitId', code: 'not_warehouse' }];
const unknownEntity = [{ path: 'legalEntityId', code: 'unknown_entity' }];

/** Runs `fn` in a write transaction of the tenant, as a posting does. */
const inChange = <T>(db: TenantDb, fn: (tx: TenantWriteTx) => Promise<T>): Promise<T> =>
  commitChange<T>(db, {
    actor,
    action: 'test.posting',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: fn,
    audit: () => ({}),
    events: () => [{ topic: 'test.posted', payload: {} }],
  });

async function pidOf(tx: Pick<TenantWriteTx, 'query'>): Promise<number> {
  const [row] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
  return Number(row?.pid);
}

/** Resolves once another session waits for a lock the session `pid` holds. */
async function waitForBlocked(t: TestTenant, pid: number): Promise<void> {
  await withConn('migrator', t.target, async (c) => {
    for (let i = 0; i < 300; i += 1) {
      const [row] = await c.query<{ n: number }>(
        'select count(*)::int as n from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))',
        [pid],
      );
      if ((row?.n ?? 0) > 0) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error('nothing ever waited for the transaction');
  });
}

afterAll(async () => {
  for (const t of tenants) await purgeTenant(t.tenantId);
});

describe('listWarehouses', () => {
  it('lists every unit of kind warehouse, set up or not, archived ones too, and no other', async () => {
    const { t, db, ctx, unit, main } = await fresh();
    const plain = await saveUnit(db, { name: { en: 'South', de: 'Süd' } });
    const old = await saveUnit(db, { code: 'OLD', name: { en: 'Old' } });
    await saveUnit(db, { kind: 'branch', code: 'BR', name: { en: 'Branch' } });
    await saveWarehouse(ctx, {
      orgUnitId: unit.id,
      legalEntityId: main,
      allowNegative: true,
      address: 'Quay 1\nHamburg',
    });
    await saveWarehouse(ctx, { orgUnitId: old.id, legalEntityId: main, allowNegative: false });
    await saveUnit(db, { ...old, archived: true });

    const other = await fresh();
    expect(await listWarehouses(db)).toEqual([
      {
        orgUnitId: unit.id,
        code: 'WH-1',
        name: { en: 'North' },
        archived: false,
        legalEntityId: main,
        allowNegative: true,
        address: 'Quay 1\nHamburg',
        version: 1,
      },
      {
        orgUnitId: plain.id,
        code: null,
        name: { en: 'South', de: 'Süd' },
        archived: false,
        legalEntityId: null,
        allowNegative: false,
        address: '',
        version: null,
      },
      {
        orgUnitId: old.id,
        code: 'OLD',
        name: { en: 'Old' },
        archived: true,
        legalEntityId: main,
        allowNegative: false,
        address: '',
        version: 1,
      },
    ]);
    expect((await listWarehouses(other.db)).map((w) => w.orgUnitId)).toEqual([other.unit.id]);
    expect(await trace(t)).toEqual({ rows: 2, audit: 2, events: 2 });
  });

  it('answers an empty list for a tenant without a warehouse', async () => {
    const t = await createTestTenant();
    tenants.push(t);
    const db = getTenantDb(t.tenantId);
    await saveUnit(db, { kind: 'branch' });
    expect(await listWarehouses(db)).toEqual([]);
  });
});

describe('warehouseSettings', () => {
  it('answers only units of kind warehouse with a row, from a handle and inside a change', async () => {
    const { t, db, ctx, unit, main } = await fresh();
    const plain = await saveUnit(db);
    const moved = await saveUnit(db);
    const old = await saveUnit(db);
    for (const { id } of [unit, moved, old]) {
      await saveWarehouse(ctx, {
        orgUnitId: id,
        legalEntityId: main,
        allowNegative: id === old.id,
      });
    }
    // `saveOrgUnit` refuses this since T16CS05b; a row from before it may still be there.
    await admin(
      t,
      `update tenant.org_units set kind = 'branch' where id = $1::uuid`,
      [moved.id],
      true,
    );
    await saveUnit(db, { ...old, archived: true });
    const other = await fresh();
    await saveWarehouse(other.ctx, {
      orgUnitId: other.unit.id,
      legalEntityId: other.main,
      allowNegative: false,
    });

    const ids = [
      unit.id.toUpperCase(),
      unit.id,
      plain.id,
      moved.id,
      old.id,
      other.unit.id,
      newId(),
      'x',
    ];
    const expected = new Map([
      [unit.id, { orgUnitId: unit.id, legalEntityId: main, allowNegative: false, archived: false }],
      [old.id, { orgUnitId: old.id, legalEntityId: main, allowNegative: true, archived: true }],
    ]);
    expect(await warehouseSettings(db, ids)).toEqual(expected);
    expect(await inChange(db, (tx) => warehouseSettings(tx, ids))).toEqual(expected);
    expect(await inChange(db, (tx) => warehouseSettings(tx, ids, { lock: 'share' }))).toEqual(
      expected,
    );
    expect(await warehouseSettings(db, [])).toEqual(new Map());
    expect(await warehouseSettings(db, ['x'])).toEqual(new Map());
  });

  it('refuses a lock outside a write transaction', async () => {
    const { db, unit } = await fresh();
    await expect(warehouseSettings(db, [unit.id], { lock: 'share' })).rejects.toThrow(TypeError);
  });
});

describe('saveWarehouse', () => {
  it('sets a warehouse up, then changes it, each with one audit row and one event', async () => {
    const { t, ctx, unit, main, second } = await fresh();
    const first = await saveWarehouse(ctx, {
      orgUnitId: unit.id.toUpperCase(),
      legalEntityId: main.toUpperCase(),
      allowNegative: false,
    });
    expect(first).toEqual({
      orgUnitId: unit.id,
      code: 'WH-1',
      name: { en: 'North' },
      archived: false,
      legalEntityId: main,
      allowNegative: false,
      address: '',
      version: 1,
    });
    expect(await lastAudit(t)).toEqual({
      action: 'inventory.warehouse.save',
      object_id: unit.id,
      actor: actor.userId,
      detail: {
        changes: { legalEntityId: [null, main], allowNegative: [null, false] },
        addressChanged: false,
      },
    });
    expect(await trace(t)).toEqual({ rows: 1, audit: 1, events: 1 });
    expect(await storedRow(t, unit.id)).toMatchObject({ version: 1, updated_by: actor.userId });

    const other = { ...actor, userId: newId() };
    const changed = await saveWarehouse(
      { ...ctx, actor: other },
      {
        orgUnitId: unit.id,
        legalEntityId: second,
        allowNegative: true,
        address: 'Secret Street 5',
        expectedVersion: 1,
      },
    );
    expect(changed).toEqual({
      ...first,
      legalEntityId: second,
      allowNegative: true,
      address: 'Secret Street 5',
      version: 2,
    });
    const audit = await lastAudit(t);
    expect(audit?.actor).toBe(other.userId);
    expect(audit?.detail).toEqual({
      changes: { legalEntityId: [main, second], allowNegative: [false, true] },
      addressChanged: true,
    });
    expect(await storedRow(t, unit.id)).toEqual({
      entity: second,
      allow_negative: true,
      address: 'Secret Street 5',
      version: 2,
      updated_by: other.userId,
      touched: true,
    });
    expect(await listWarehouses(ctx.db)).toEqual([changed]);
    expect(await trace(t)).toEqual({ rows: 1, audit: 2, events: 2 });
    expect(
      await admin(t, `select topic, payload from tenant.outbox where topic like 'inventory.%'`),
    ).toEqual([
      { topic: 'inventory.warehouse.saved', payload: { orgUnitId: unit.id } },
      { topic: 'inventory.warehouse.saved', payload: { orgUnitId: unit.id } },
    ]);
  });

  it('keeps the stored address when it is omitted and empties it when it is given empty', async () => {
    const { t, ctx, unit, main } = await fresh();
    const input = { orgUnitId: unit.id, legalEntityId: main, allowNegative: false };
    await saveWarehouse(ctx, { ...input, address: 'Quay 1' });
    const kept = await saveWarehouse(ctx, { ...input, allowNegative: true, expectedVersion: 1 });
    expect(kept).toMatchObject({ address: 'Quay 1', version: 2 });
    expect((await lastAudit(t))?.detail).toEqual({
      changes: { allowNegative: [false, true] },
      addressChanged: false,
    });
    const emptied = await saveWarehouse(ctx, { ...input, address: '', expectedVersion: 2 });
    expect(emptied).toMatchObject({ address: '', version: 3 });
  });

  it('refuses a unit that is unknown, malformed, of another kind or of another tenant alike', async () => {
    const { t, db, ctx, main } = await fresh();
    const other = await fresh();
    await saveWarehouse(other.ctx, {
      orgUnitId: other.unit.id,
      legalEntityId: other.main,
      allowNegative: false,
    });
    const branch = await saveUnit(db, { kind: 'branch' });
    for (const orgUnitId of [newId(), 'no-uuid', '', branch.id, other.unit.id]) {
      for (const expectedVersion of [undefined, 1]) {
        const input = { orgUnitId, legalEntityId: main, allowNegative: true, expectedVersion };
        expect(await refusalOf(saveWarehouse(ctx, input))).toEqual(notWarehouse);
      }
    }
    expect(await trace(t)).toEqual({ rows: 0, audit: 0, events: 0 });
    expect(await storedRow(other.t, other.unit.id)).toMatchObject({
      allow_negative: false,
      version: 1,
    });
  });

  it('refuses an archived unit, set up or not', async () => {
    const { t, db, ctx, unit, main } = await fresh();
    const plain = await saveUnit(db);
    const input = { orgUnitId: unit.id, legalEntityId: main, allowNegative: false };
    await saveWarehouse(ctx, input);
    await saveUnit(db, { ...unit, archived: true });
    await saveUnit(db, { ...plain, archived: true });
    const archived = [{ path: 'orgUnitId', code: 'archived_unit' }];
    expect(await refusalOf(saveWarehouse(ctx, { ...input, expectedVersion: 1 }))).toEqual(archived);
    expect(await refusalOf(saveWarehouse(ctx, { ...input, orgUnitId: plain.id }))).toEqual(
      archived,
    );
    expect(await trace(t)).toEqual({ rows: 1, audit: 1, events: 1 });
  });

  it('refuses an entity that is unknown, malformed or of another tenant alike', async () => {
    const { t, ctx, unit } = await fresh();
    const other = await fresh();
    // The marker of the empty row is an id a caller can send too: it must never be saved.
    for (const legalEntityId of [newId(), 'no-uuid', '', other.main, WAREHOUSE_UNSET]) {
      const input = { orgUnitId: unit.id, legalEntityId, allowNegative: false };
      expect(await refusalOf(saveWarehouse(ctx, input))).toEqual(unknownEntity);
    }
    expect(await trace(t)).toEqual({ rows: 0, audit: 0, events: 0 });
  });

  it('refuses an archived entity, also when it is unchanged', async () => {
    const { t, ctx, money, unit, main, second } = await fresh();
    const input = { orgUnitId: unit.id, legalEntityId: second, allowNegative: false };
    await saveWarehouse(ctx, input);
    await setEntityArchived(money, { id: second, archived: true });
    const archived = [{ path: 'legalEntityId', code: 'archived_entity' }];
    expect(
      await refusalOf(saveWarehouse(ctx, { ...input, allowNegative: true, expectedVersion: 1 })),
    ).toEqual(archived);
    const plain = await saveUnit(ctx.db);
    expect(await refusalOf(saveWarehouse(ctx, { ...input, orgUnitId: plain.id }))).toEqual(
      archived,
    );
    expect(await trace(t)).toEqual({ rows: 1, audit: 1, events: 1 });
    // Away from the archived entity it still goes.
    const moved = await saveWarehouse(ctx, { ...input, legalEntityId: main, expectedVersion: 1 });
    expect(moved).toMatchObject({ legalEntityId: main, version: 2 });
  });

  it('refuses another entity while a live balance names the warehouse', async () => {
    const { t, ctx, unit, main, second } = await fresh();
    const input = { orgUnitId: unit.id, legalEntityId: main, allowNegative: false };
    await saveWarehouse(ctx, input);
    // Neither a balance of another warehouse nor a deleted one counts.
    await addBalance(t, newId());
    await addBalance(t, unit.id, { deleted_at: new Date().toISOString() });
    await saveWarehouse(ctx, { ...input, legalEntityId: second, expectedVersion: 1 });
    await addBalance(t, unit.id);
    expect(await refusalOf(saveWarehouse(ctx, { ...input, expectedVersion: 2 }))).toEqual([
      { path: 'legalEntityId', code: 'warehouse_in_use' },
    ]);
    expect(await trace(t)).toEqual({ rows: 1, audit: 2, events: 2 });
    // The other settings still change.
    const kept = { ...input, legalEntityId: second, allowNegative: true, expectedVersion: 2 };
    expect(await saveWarehouse(ctx, kept)).toMatchObject({ allowNegative: true, version: 3 });
  });

  it('refuses an address over 1,000 characters or one PostgreSQL cannot store', async () => {
    const { t, ctx, unit, main } = await fresh();
    const save = (address: string) =>
      saveWarehouse(ctx, {
        orgUnitId: unit.id,
        legalEntityId: main,
        allowNegative: false,
        address,
      });
    expect(await refusalOf(save('a'.repeat(1001)))).toEqual([
      { path: 'address', code: 'too_long' },
    ]);
    for (const address of ['a\u0000b', 'a\ud800']) {
      expect(await refusalOf(save(address))).toEqual([{ path: 'address', code: 'invalid_value' }]);
    }
    expect(await trace(t)).toEqual({ rows: 0, audit: 0, events: 0 });
    // Characters, not UTF-16 units: 1,000 characters outside the basic plane fit.
    const wide = '\u{1F3ED}'.repeat(1000);
    expect((await save(wide)).address).toBe(wide);
  });

  it('names the entity and the address in one refusal', async () => {
    const { ctx, unit } = await fresh();
    const input = { orgUnitId: unit.id, legalEntityId: newId(), allowNegative: false };
    expect(await refusalOf(saveWarehouse(ctx, { ...input, address: 'a'.repeat(1001) }))).toEqual([
      ...unknownEntity,
      { path: 'address', code: 'too_long' },
    ]);
  });

  it('answers a version that is stale, missing or given for no row with the conflict', async () => {
    const { t, ctx, unit, main } = await fresh();
    const input = { orgUnitId: unit.id, legalEntityId: main, allowNegative: false };
    expect(await refusalOf(saveWarehouse(ctx, { ...input, expectedVersion: 1 }))).toEqual(CONFLICT);
    await saveWarehouse(ctx, input);
    expect(await refusalOf(saveWarehouse(ctx, input))).toEqual(CONFLICT);
    expect(await refusalOf(saveWarehouse(ctx, { ...input, expectedVersion: 2 }))).toEqual(CONFLICT);
    await saveWarehouse(ctx, { ...input, expectedVersion: 1 });
    expect(await refusalOf(saveWarehouse(ctx, { ...input, expectedVersion: 1 }))).toEqual(CONFLICT);
    expect(await trace(t)).toEqual({ rows: 1, audit: 2, events: 2 });
  });

  it('takes the empty row a tenant restore leaves as not set up, and counts its version on', async () => {
    const { t, db, ctx, unit, main } = await fresh();
    await inTenant(
      'admin',
      t.target,
      t.tenantId,
      async (c) => {
        await c.query(
          `insert into tenant.inventory_warehouses (tenant_id, org_unit_id, legal_entity_id, version)
         values ($1::uuid, $2::uuid, $3::uuid, 7)`,
          [t.tenantId, unit.id, WAREHOUSE_UNSET],
        );
      },
      true,
    );
    const empty = { legalEntityId: null, allowNegative: false, address: '', version: 7 };
    expect(await listWarehouses(db)).toEqual([expect.objectContaining(empty)]);
    expect(await warehouseSettings(db, [unit.id])).toEqual(new Map());
    const input = { orgUnitId: unit.id, legalEntityId: main, allowNegative: false };
    for (const old of [{}, { expectedVersion: 1 }]) {
      expect(await refusalOf(saveWarehouse(ctx, { ...input, ...old }))).toEqual(CONFLICT);
    }
    const saved = await saveWarehouse(ctx, { ...input, expectedVersion: 7 });
    expect(saved).toMatchObject({ legalEntityId: main, version: 8 });
    expect(await lastAudit(t)).toMatchObject({
      detail: { changes: { legalEntityId: [null, main] } },
    });
    expect((await warehouseSettings(db, [unit.id])).get(unit.id)?.legalEntityId).toBe(main);
  });
});

describe('saves beside other transactions', () => {
  it('lets one of two first saves at once succeed and answers the other with the conflict', async () => {
    const { t, ctx, unit, main, second } = await fresh();
    const input = { orgUnitId: unit.id, allowNegative: false };
    const results = await Promise.allSettled([
      saveWarehouse(ctx, { ...input, legalEntityId: main }),
      saveWarehouse(ctx, { ...input, legalEntityId: second }),
    ]);
    const lost = results.filter((r) => r.status === 'rejected');
    expect(lost.map((r) => r.reason)).toEqual([expect.any(WarehouseConflict)]);
    const won = results.find((r) => r.status === 'fulfilled');
    expect(await listWarehouses(ctx.db)).toEqual([won?.value]);
    expect(await trace(t)).toEqual({ rows: 1, audit: 1, events: 1 });
  });

  it('lets one of two saves at once of a warehouse already set up succeed', async () => {
    const { t, ctx, unit, main, second } = await fresh();
    const input = { orgUnitId: unit.id, allowNegative: true };
    await saveWarehouse(ctx, { ...input, legalEntityId: main });
    const results = await Promise.allSettled([
      saveWarehouse(ctx, { ...input, legalEntityId: main, address: 'A', expectedVersion: 1 }),
      saveWarehouse(ctx, { ...input, legalEntityId: second, address: 'B', expectedVersion: 1 }),
    ]);
    const lost = results.filter((r) => r.status === 'rejected');
    expect(lost.map((r) => r.reason)).toEqual([expect.any(WarehouseConflict)]);
    const won = results.find((r) => r.status === 'fulfilled');
    expect(won?.value.version).toBe(2);
    expect(await listWarehouses(ctx.db)).toEqual([won?.value]);
    expect(await trace(t)).toEqual({ rows: 1, audit: 2, events: 2 });
  });

  it('answers the conflict when another first save, still open, commits before the insert', async () => {
    const { t, db, ctx, unit, main, second } = await fresh();
    // The other save has inserted but not committed: this one finds no row and waits on the key.
    const late = await inChange(db, async (tx) => {
      await tx.query(
        `insert into tenant.inventory_warehouses (tenant_id, org_unit_id, legal_entity_id)
         values ($1::uuid, $2::uuid, $3::uuid)`,
        [tx.tenantId, unit.id, main],
      );
      const save = refusalOf(
        saveWarehouse(ctx, { orgUnitId: unit.id, legalEntityId: second, allowNegative: true }),
      );
      await waitForBlocked(t, await pidOf(tx));
      return { save };
    });
    expect(await late.save).toEqual(CONFLICT);
    expect(await storedRow(t, unit.id)).toMatchObject({ entity: main, version: 1 });
    expect(await trace(t)).toEqual({ rows: 1, audit: 0, events: 0 });
  });

  /** A save of `over` started while a posting holds the row `for share` and adds a balance. */
  async function besidePosting(f: Fixture, over: Partial<WarehouseInput>) {
    const { t, db, ctx, unit, main } = f;
    const input = { orgUnitId: unit.id, legalEntityId: main, allowNegative: false };
    await saveWarehouse(ctx, input);
    const held = await inChange(db, async (tx) => {
      await warehouseSettings(tx, [unit.id], { lock: 'share' });
      let settled = false;
      const save = refusalOf(saveWarehouse(ctx, { ...input, expectedVersion: 1, ...over })).finally(
        () => {
          settled = true;
        },
      );
      await waitForBlocked(t, await pidOf(tx));
      const made = tenantRows.rt_stock_balance?.(t.tenantId);
      const { text, params } = insertSql('rt_stock_balance', {
        ...made?.row,
        warehouse_id: unit.id,
      });
      await tx.query(text, params);
      const settings = (await warehouseSettings(tx, [unit.id])).get(unit.id);
      return { save, settledInside: settled, entityInside: settings?.legalEntityId };
    });
    expect(held.settledInside).toBe(false);
    expect(held.entityInside).toBe(main);
    return held.save;
  }

  it('waits for a posting that holds the row, then sees the balance it wrote', async () => {
    const f = await fresh();
    expect(await besidePosting(f, { legalEntityId: f.second })).toEqual([
      { path: 'legalEntityId', code: 'warehouse_in_use' },
    ]);
    expect(await storedRow(f.t, f.unit.id)).toMatchObject({ entity: f.main, version: 1 });
  });

  it('goes through after the posting when the entity stays', async () => {
    const f = await fresh();
    expect(await besidePosting(f, { allowNegative: true })).toBe('no error was thrown');
    expect(await storedRow(f.t, f.unit.id)).toMatchObject({ allow_negative: true, version: 2 });
  });

  it('lets two postings hold the row at once', async () => {
    const { db, ctx, unit, main } = await fresh();
    await saveWarehouse(ctx, { orgUnitId: unit.id, legalEntityId: main, allowNegative: false });
    const sizes = await inChange(db, async (tx) => {
      const outer = await warehouseSettings(tx, [unit.id], { lock: 'share' });
      const inner = await inChange(db, (tx2) =>
        warehouseSettings(tx2, [unit.id], { lock: 'share' }),
      );
      return [outer.size, inner.size];
    });
    expect(sizes).toEqual([1, 1]);
  });

  it('does not deadlock with a change that updated the entity and then asks for the row', async () => {
    const { t, db, ctx, unit, main } = await fresh();
    const input = { orgUnitId: unit.id, legalEntityId: main, allowNegative: false };
    await saveWarehouse(ctx, input);
    let started: () => void = () => {};
    const entityHeld = new Promise<void>((resolve) => {
      started = resolve;
    });
    let go: () => void = () => {};
    const saveUnderWay = new Promise<void>((resolve) => {
      go = resolve;
    });
    const posting = refusalOf(
      inChange(db, async (tx) => {
        await lockEntityCurrency(tx, main);
        started();
        await saveUnderWay;
        const found = await warehouseSettings(tx, [unit.id], { lock: 'share' });
        expect(found.get(unit.id)).toMatchObject({ allowNegative: true });
      }),
    ).finally(started);
    await entityHeld;
    // A third transaction holds the unit, so the save stops where it has the settings row and has
    // not read the entity yet.
    const held = await inChange(db, async (gate) => {
      await gate.query(
        `select 1 from tenant.org_units where tenant_id = $1::uuid and id = $2::uuid for update`,
        [gate.tenantId, unit.id],
      );
      const save = refusalOf(
        saveWarehouse(ctx, { ...input, allowNegative: true, expectedVersion: 1 }),
      );
      await waitForBlocked(t, await pidOf(gate));
      return { save };
    }).finally(go);
    expect(await held.save).toBe('no error was thrown');
    expect(await posting).toBe('no error was thrown');
    expect(await storedRow(t, unit.id)).toMatchObject({ allow_negative: true, version: 2 });
  });

  it('waits for an archive of the entity or the unit in flight and refuses it', async () => {
    const { t, db, ctx, unit, second } = await fresh();
    const cases = [
      ['legal_entities', second, 'legalEntityId', 'archived_entity'],
      ['org_units', unit.id, 'orgUnitId', 'archived_unit'],
    ] as const;
    for (const [table, id, path, code] of cases) {
      const held = await inChange(db, async (tx) => {
        // `setEntityArchived` takes the entity `for update` before it writes; `saveOrgUnit` only
        // updates the unit.
        if (table === 'legal_entities') {
          await tx.query(
            `select 1 from tenant.legal_entities
              where tenant_id = $1::uuid and id = $2::uuid for update`,
            [tx.tenantId, id],
          );
        }
        await tx.query(
          `update tenant.${table} set archived_at = now()
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, id],
        );
        const save = refusalOf(
          saveWarehouse(ctx, { orgUnitId: unit.id, legalEntityId: second, allowNegative: false }),
        );
        await waitForBlocked(t, await pidOf(tx));
        return { save };
      });
      expect(await held.save).toEqual([{ path, code }]);
    }
    expect(await trace(t)).toEqual({ rows: 0, audit: 0, events: 0 });
  });

  const inUse = [{ path: 'kind', code: 'warehouse_in_use' }];

  it('refuses another kind to a unit whose first save was still open, and sees its row', async () => {
    const { t, db, ctx, unit, main } = await fresh();
    // The first save as `saveWarehouse` runs it: the unit `for share`, then the row, not committed.
    const held = await inChange(db, async (tx) => {
      await tx.query(
        `select 1 from tenant.org_units where tenant_id = $1::uuid and id = $2::uuid for share`,
        [tx.tenantId, unit.id],
      );
      const change = refusalOf(saveUnit(db, { ...unit, kind: 'branch' }));
      await waitForBlocked(t, await pidOf(tx));
      await tx.query(
        `insert into tenant.inventory_warehouses (tenant_id, org_unit_id, legal_entity_id)
         values ($1::uuid, $2::uuid, $3::uuid)`,
        [tx.tenantId, unit.id, main],
      );
      return { change };
    });
    expect(await held.change).toEqual(inUse);
    expect(await listWarehouses(ctx.db)).toEqual([
      expect.objectContaining({ orgUnitId: unit.id, legalEntityId: main, version: 1 }),
    ]);
  });

  it('refuses a first save that waited for a change of kind', async () => {
    const { t, db, ctx, unit, main } = await fresh();
    // The change of kind as `saveOrgUnit` runs it: the unit `for update`, the look, the update.
    const held = await inChange(db, async (tx) => {
      await tx.query(
        `select 1 from tenant.org_units where tenant_id = $1::uuid and id = $2::uuid for update`,
        [tx.tenantId, unit.id],
      );
      const save = refusalOf(
        saveWarehouse(ctx, { orgUnitId: unit.id, legalEntityId: main, allowNegative: false }),
      );
      await waitForBlocked(t, await pidOf(tx));
      await tx.query(
        `update tenant.org_units set kind = 'branch' where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, unit.id],
      );
      return { save };
    });
    expect(await held.save).toEqual(notWarehouse);
    expect(await trace(t)).toEqual({ rows: 0, audit: 0, events: 0 });
  });

  it('ends a first save beside a change of kind with one of them refused, never both done', async () => {
    const { t, db, ctx, main } = await fresh();
    for (let round = 0; round < 8; round += 1) {
      const unit = await saveUnit(db);
      const [save, change] = await Promise.all([
        refusalOf(
          saveWarehouse(ctx, { orgUnitId: unit.id, legalEntityId: main, allowNegative: false }),
        ),
        refusalOf(saveUnit(db, { ...unit, kind: 'branch' })),
      ]);
      const done = 'no error was thrown';
      expect([
        [done, inUse],
        [notWarehouse, done],
      ]).toContainEqual([save, change]);
      expect((await storedRow(t, unit.id)) !== undefined).toBe(save === done);
    }
  });
});
