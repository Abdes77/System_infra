// `inventory.warehouses.*` (step T16CS04b, docs/design/part-16.md 4.3) end to end through
// `testApp`: the answer of each procedure, a `VALIDATION` with its issues and a `CONFLICT` with
// its reason, as the client sees them. The rules themselves are tested with the server module
// (test/inventory/warehouses.test.ts), the grant and the feature key with the permission matrix
// (packages/permissions/test/matrix/part-16.test.ts).
import { saveOrgUnit } from '@erp/permissions/server';
import { ensureDefaultEntity } from '@erp/records/entities';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Warehouse } from '../../src/inventory/warehouses.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { answer, crmWorkspace, type Member, type Workspace } from './support.ts';

interface Refusal {
  code: string;
  data: unknown;
}

const seedActor = { userId: null, staffId: null, requestId: 'procedures-inventory-seed' };
const app = testApp();
let ws: Workspace;
let entityId: string;

beforeAll(async () => {
  ws = await crmWorkspace();
  await overrideFeatures(ws.tenantId, { 'inventory.core': true, 'org.units': true });
  entityId = (await ensureDefaultEntity(ws.db, seedActor, { name: 'Stock Co' })).id;
}, 180_000);

const call = <T>(m: Member, path: string, input?: unknown) =>
  answer<T>(app.as(m.session, ws.host).call(path, input));
const set = <T = Warehouse>(input: Record<string, unknown>) =>
  call<T>(ws.members.admin, 'inventory.warehouses.set', {
    legalEntityId: entityId,
    allowNegative: false,
    ...input,
  });
const list = async (m: Member): Promise<Warehouse[]> => {
  const res = await call<{ warehouses: Warehouse[] }>(m, 'inventory.warehouses.list');
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data.warehouses;
};
const unitOf = async (kind: string, code: string | null): Promise<string> =>
  (await saveOrgUnit(ws.db, seedActor, { parentId: null, kind, code, name: { en: 'North' } })).id;

describe('inventory.warehouses', () => {
  it('set answers the warehouse, and list shows it to a plain member before and after', async () => {
    const id = await unitOf('warehouse', 'N1');
    const bare = {
      orgUnitId: id,
      code: 'N1',
      name: { en: 'North' },
      archived: false,
      legalEntityId: null,
      allowNegative: false,
      address: '',
      version: null,
    };
    expect(await list(ws.members.viewer)).toContainEqual(bare);

    const first = await set({ orgUnitId: id, allowNegative: true, address: 'Dock 1' });
    expect(first.status, JSON.stringify(first.data)).toBe(200);
    const stored = { ...bare, legalEntityId: entityId, allowNegative: true, address: 'Dock 1' };
    expect(first.data).toEqual({ ...stored, version: 1 });

    // Without `address` the stored one stays.
    const second = await set({ orgUnitId: id, expectedVersion: 1 });
    expect(second.status, JSON.stringify(second.data)).toBe(200);
    expect(second.data).toEqual({ ...stored, allowNegative: false, version: 2 });
    expect(await list(ws.members.viewer)).toContainEqual(second.data);
  });

  it('list answers warehouses only, one without a code too', async () => {
    const plain = await unitOf('warehouse', null);
    const branch = await unitOf('branch', 'BR');
    const units = await list(ws.members.sales);
    expect(units.find((x) => x.orgUnitId === plain)?.code).toBeNull();
    expect(units.map((x) => x.orgUnitId)).not.toContain(branch);
  });

  it('set refuses with VALIDATION and the issues of the server, the length of the address too', async () => {
    const branch = await set<Refusal>({ orgUnitId: await unitOf('branch', 'BR2') });
    expect(branch.status).toBe(422);
    expect(branch.data.code).toBe('VALIDATION');
    expect(branch.data.data).toEqual({ issues: [{ path: 'orgUnitId', code: 'not_warehouse' }] });

    const orgUnitId = await unitOf('warehouse', 'LONG');
    const long = await set<Refusal>({ orgUnitId, address: 'x'.repeat(1001) });
    expect(long.status).toBe(422);
    expect(long.data.code).toBe('VALIDATION');
    expect(long.data.data).toEqual({ issues: [{ path: 'address', code: 'too_long' }] });
    const most = await set({ orgUnitId, address: 'x'.repeat(1000) });
    expect(most.status, JSON.stringify(most.data)).toBe(200);
  });

  it('set refuses a member it does not know, and writes nothing', async () => {
    const orgUnitId = await unitOf('warehouse', 'STRICT');
    // A misspelt `expectedVersion` must not pass as a first save.
    const res = await set<Refusal>({ orgUnitId, expectedversion: 1 });
    expect(res.status, JSON.stringify(res.data)).toBe(400);
    expect(res.data.code).toBe('BAD_REQUEST');
    expect((await list(ws.members.admin)).find((x) => x.orgUnitId === orgUnitId)?.version).toBe(
      null,
    );
  });

  it('org.unitSave refuses another kind for a warehouse that is set up', async () => {
    const orgUnitId = await unitOf('warehouse', 'KIND');
    expect((await set({ orgUnitId })).status).toBe(200);
    const res = await call<Refusal>(ws.members.admin, 'org.unitSave', {
      id: orgUnitId,
      parentId: null,
      kind: 'branch',
      name: { en: 'North' },
      version: 1,
    });
    expect(res.status, JSON.stringify(res.data)).toBe(422);
    expect(res.data.data).toEqual({ issues: [{ path: 'kind', code: 'warehouse_in_use' }] });
  });

  it('set refuses a stale version with CONFLICT and the reason version', async () => {
    const orgUnitId = await unitOf('warehouse', 'C1');
    expect((await set({ orgUnitId })).status).toBe(200);
    // Without a version (as for a first save) and with one the row does not hold.
    for (const expectedVersion of [undefined, 7]) {
      const res = await set<Refusal>({ orgUnitId, allowNegative: true, expectedVersion });
      expect(res.status).toBe(409);
      expect(res.data.code).toBe('CONFLICT');
      expect(res.data.data).toEqual({ reason: 'version' });
    }
    expect((await list(ws.members.admin)).find((x) => x.orgUnitId === orgUnitId)).toMatchObject({
      allowNegative: false,
      version: 1,
    });
  });
});
