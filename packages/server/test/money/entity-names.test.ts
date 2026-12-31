// `entityNames` (step T14FS03): the names of a tenant's companies for paper and workflow texts.
// Read through the tenant's own handle, so another tenant's id is as unknown as a random one; an
// entity without a name of its own has the workspace's name, which is read only then; nothing is
// read without ids. `money/entities.ts` shows an unnamed entity by the same rule.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEntity, listEntitiesFor, type MoneyCallContext } from '../../src/money/entities.ts';
import { entityName, entityNames } from '../../src/money/entity-names.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const workspaceReads: string[] = [];
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    platformApi: (...args: Parameters<typeof real.platformApi>) => {
      const api = real.platformApi(...args);
      return {
        ...api,
        email_tenant_info: (tenantId: string) => {
          workspaceReads.push(tenantId);
          return api.email_tenant_info(tenantId);
        },
      };
    },
  };
});

const tenants: TestTenant[] = [];
const actor = { userId: newId(), staffId: null, requestId: 'test.money.entity-names' };

async function fresh() {
  const t = await createTestTenant();
  tenants.push(t);
  const db = getTenantDb(t.tenantId);
  const ctx: MoneyCallContext = {
    db,
    actor,
    tenant: { id: t.tenantId, name: `Test ${t.subdomain}` },
    limits: {},
  };
  const add = async (code: string, name: string) =>
    (await createEntity(ctx, { code, name, baseCurrency: 'EUR' })).id;
  /** An entity stored without a name of its own, as provisioning leaves the default one. */
  const unname = (id: string) =>
    withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      await c.query(`update tenant.legal_entities set name = '' where id = $1::uuid`, [id]);
      await c.query('commit');
    });
  return { t, db, ctx, add, unname, workspace: `Test ${t.subdomain}` };
}

beforeEach(() => {
  workspaceReads.length = 0;
});
afterAll(async () => {
  for (const t of tenants) await purgeTenant(t.tenantId);
}, 120_000);

describe('entityNames', () => {
  it('answers the names by id and does not read the workspace for named entities', async () => {
    const a = await fresh();
    const one = await a.add('ONE', 'Northwind BV');
    const two = await a.add('TWO', 'Globex GmbH');
    const names = await entityNames(a.db, a.t.tenantId, [one, two.toUpperCase(), one]);
    expect(names).toEqual(
      new Map([
        [one, 'Northwind BV'],
        [two, 'Globex GmbH'],
      ]),
    );
    expect(workspaceReads).toEqual([]);
  }, 60_000);

  it('leaves out a foreign, a random and a malformed id alike', async () => {
    const a = await fresh();
    const b = await fresh();
    const own = await a.add('ONE', 'Northwind BV');
    const foreign = await b.add('FOR', 'Secret of B');
    const names = await entityNames(a.db, a.t.tenantId, [own, foreign, newId(), 'nope']);
    expect([...names]).toEqual([[own, 'Northwind BV']]);
  }, 60_000);

  it('gives an unnamed entity the workspace name, as money/entities does', async () => {
    const a = await fresh();
    const id = await a.add('MAIN', 'For now');
    await a.unname(id);
    expect([...(await entityNames(a.db, a.t.tenantId, [id]))]).toEqual([[id, a.workspace]]);
    expect(workspaceReads).toEqual([a.t.tenantId]);
    expect((await listEntitiesFor(a.ctx)).map((e) => e.name)).toEqual([a.workspace]);
    expect(entityName({ name: '' }, 'W')).toBe('W');
    expect(entityName({ name: 'Own' }, 'W')).toBe('Own');
  }, 60_000);

  it('reads nothing without ids, and refuses the handle of another tenant', async () => {
    const read = vi.fn();
    const db = { tenantId: newId(), read } as unknown as TenantDb;
    expect(await entityNames(db, db.tenantId, [])).toEqual(new Map());
    expect(read).not.toHaveBeenCalled();
    await expect(entityNames(db, newId(), [newId()])).rejects.toThrow(/another tenant/);
    expect(read).not.toHaveBeenCalled();
  });
});
