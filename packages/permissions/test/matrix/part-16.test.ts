// K2, part 16 (docs/design/part-16.md section 5, "K2 cases"). Case 1: `inventory.warehouses.set`
// called by a member without `customize` is FORBIDDEN and answers the admin; every `inventory.*`
// procedure with the feature off is NOT_FOUND, for an admin too; the member procedures answer a
// plain member. The steps of part 16 that add procedures add a row to `ADMIN_ROWS` or
// `MEMBER_ROWS`. Two workspaces on the CRM template, each with a default legal entity and one
// warehouse not set up: `granted`, with `inventory.core` on through an override, and `bare`,
// without it (the key is in no plan). The server's test helpers are imported by relative path.
import { saveOrgUnit } from '@erp/permissions/server';
import { ensureDefaultEntity } from '@erp/records/entities';
import { beforeAll, describe, expect, it } from 'vitest';
import { listWarehouses } from '../../../server/src/inventory/warehouses.ts';
import { testApp } from '../../../server/src/testing.ts';
import { overrideFeatures } from '../../../server/test/permissions/support.ts';
import {
  answer,
  crmWorkspace,
  type Member,
  ROLE_NAMES,
  type Workspace,
} from '../../../server/test/procedures/support.ts';

/** A workspace of this file and the ids a valid call needs. */
interface K2Workspace extends Workspace {
  entityId: string;
  warehouseId: string;
}
interface Row {
  path: string;
  /** A call the admin of the workspace may make (valid in `granted`). */
  input?: (ws: K2Workspace) => unknown;
}

/** The stored version of the workspace's warehouse; undefined while it is not set up. */
const versionOf = async (ws: K2Workspace): Promise<number | undefined> =>
  (await listWarehouses(ws.db)).find((x) => x.orgUnitId === ws.warehouseId)?.version ?? undefined;

/** The procedures behind `customize` (design 4.3, "admin"). */
const ADMIN_ROWS: Row[] = [
  {
    path: 'inventory.warehouses.set',
    input: async (ws) => ({
      orgUnitId: ws.warehouseId,
      legalEntityId: ws.entityId,
      allowNegative: true,
      expectedVersion: await versionOf(ws),
    }),
  },
];

/** The procedures every member may call (design 4.3, "member"). */
const MEMBER_ROWS: Row[] = [{ path: 'inventory.warehouses.list' }];

const app = testApp();
const seedActor = { userId: null, staffId: null, requestId: 'k2-part-16-seed' };
let granted: K2Workspace;
let bare: K2Workspace;

async function workspace(on: boolean): Promise<K2Workspace> {
  const ws = await crmWorkspace();
  if (on) await overrideFeatures(ws.tenantId, { 'inventory.core': true });
  const entity = await ensureDefaultEntity(ws.db, seedActor, { name: 'K2 company' });
  const unit = await saveOrgUnit(ws.db, seedActor, {
    parentId: null,
    kind: 'warehouse',
    code: 'K2',
    name: { en: 'K2 warehouse' },
  });
  return { ...ws, entityId: entity.id, warehouseId: unit.id };
}

beforeAll(async () => {
  [granted, bare] = await Promise.all([workspace(true), workspace(false)]);
}, 180_000);

const call = async (ws: K2Workspace, m: Member, row: Row) =>
  answer<{ code?: string }>(app.as(m.session, ws.host).call(row.path, await row.input?.(ws)));

/** The members of a workspace whose roles do not hold `customize`. */
const plainMembers = (ws: K2Workspace): Member[] =>
  ROLE_NAMES.filter((r) => r !== 'admin').map((r) => ws.members[r]);

describe('part 16 K2 case 1: who may call the stock procedures', () => {
  it.each(ADMIN_ROWS.map((r) => [r.path, r] as const))(
    'part 16 K2 case 1: %s without customize is FORBIDDEN, with it it answers',
    async (_path, row) => {
      const before = await listWarehouses(granted.db);
      for (const m of plainMembers(granted)) {
        const res = await call(granted, m, row);
        expect(res.status, `${m.role} ${JSON.stringify(res.data)}`).toBe(403);
        expect(res.data.code, m.role).toBe('FORBIDDEN');
      }
      expect(await listWarehouses(granted.db), 'a refusal writes nothing').toEqual(before);
      const own = await call(granted, granted.members.admin, row);
      expect(own.status, JSON.stringify(own.data)).toBe(200);
    },
  );

  it.each([...ADMIN_ROWS, ...MEMBER_ROWS].map((r) => [r.path, r] as const))(
    'part 16 K2 case 1: %s with inventory.core off is NOT_FOUND, for an admin too',
    async (_path, row) => {
      for (const m of [bare.members.admin, ...plainMembers(bare)]) {
        const res = await call(bare, m, row);
        expect(res.status, `${m.role} ${JSON.stringify(res.data)}`).toBe(404);
        expect(res.data.code, m.role).toBe('NOT_FOUND');
      }
    },
  );

  it.each(MEMBER_ROWS.map((r) => [r.path, r] as const))(
    'part 16 K2 case 1: %s answers a plain member',
    async (_path, row) => {
      for (const m of plainMembers(granted)) {
        const res = await call(granted, m, row);
        expect(res.status, `${m.role} ${JSON.stringify(res.data)}`).toBe(200);
      }
    },
  );
});
