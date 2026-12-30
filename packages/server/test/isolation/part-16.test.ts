// K1, part 16 (docs/design/part-16.md section 5). Case 1: the tables of the stock core have row
// factories and row-level security, so the table-driven suite (tables.test.ts) proves A cannot
// read, insert, update or delete B's rows. Case 2: `inventory.warehouses.set` in A with B's org
// unit is `not_warehouse`, with B's legal entity `unknown_entity`, each the answer of an id nobody
// holds, and B's rows stay as they were; `inventory.warehouses.list` in A names no unit of B. The
// inputs of the generated suite are in packages/server/test/isolation-inputs/inventory.ts; later
// steps of part 16 add their cases here, on the same world.
import './faults.ts';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { listWarehouses, type Warehouse } from '../../src/inventory/warehouses.ts';
import { testApp } from '../../src/testing.ts';
import { callAs } from './api.ts';
import { tenantRows } from './registry.ts';
import { changed, createWorld, fingerprint, leaksOf, refresh, type World } from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

const app = testApp();
/** One world for the cases that need one, built once. */
let built: Promise<World> | undefined;
const theWorld = (): Promise<World> => {
  built ??= createWorld(app);
  return built;
};

const STOCK_TABLES = [
  'inventory_warehouses',
  'rt_stock_balance',
  'rt_stock_entry',
  'rt_stock_move',
  'rt_stock_move_line',
  'rt_stock_reorder',
];

describe('part 16: the tables of the stock core', () => {
  it('part 16 case 1: each has a row factory and row-level security, so the table suite covers it', async () => {
    for (const name of STOCK_TABLES) expect(tenantRows[name], name).toBeTypeOf('function');
    // tables.test.ts takes its tables from the catalog of schema `tenant`.
    const catalog = await withConn('migrator', 'tenant', (c) =>
      c.query(
        `select c.relname::text as name, c.relrowsecurity as rls
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'tenant' and c.relkind in ('r', 'p') and c.relname = any($1::text[])
          order by c.relname`,
        [STOCK_TABLES],
      ),
    );
    expect(catalog).toEqual(STOCK_TABLES.map((name) => ({ name, rls: true })));
  });
});

describe('part 16: the warehouse procedures with ids of another tenant', () => {
  let w: World;
  beforeAll(async () => {
    w = await theWorld();
  }, 180_000);

  /** A call as A's owner on A's host. */
  const asA = (path: string, input?: unknown) =>
    callAs(app, { host: w.a.ids.host, cookie: w.a.owner.cookie }, path, input);
  const setInput = (over: Record<string, unknown> = {}) => ({
    orgUnitId: w.a.ids.warehouseUnitId,
    legalEntityId: w.a.ids.entityId,
    allowNegative: true,
    address: 'k1 taken over',
    expectedVersion: w.a.ids.warehouseVersion,
    ...over,
  });

  it.each([
    ['org unit', 'orgUnitId', 'warehouseUnitId', 'not_warehouse'],
    ['legal entity', 'legalEntityId', 'entityId', 'unknown_entity'],
  ] as const)(
    "part 16 case 2: inventory.warehouses.set in A with B's %s is refused and B's rows are unchanged",
    async (_name, member, id, code) => {
      await refresh(w.a);
      await refresh(w.b);
      const before = await fingerprint(w.b);
      const listBefore = await listWarehouses(w.b.db);
      expect(listBefore.map((x) => x.orgUnitId)).toEqual([w.b.ids.warehouseUnitId]);
      const ownBefore = await listWarehouses(w.a.db);

      const sent = w.b.ids[id];
      const answer = await asA('inventory.warehouses.set', setInput({ [member]: sent }));
      expect(answer.status, JSON.stringify(answer.data)).toBe(422);
      expect(answer.data).toMatchObject({
        code: 'VALIDATION',
        data: { issues: [{ path: member, code }] },
      });
      expect(leaksOf(answer.data, w.b, [sent])).toEqual([]);
      // The answer of an id nobody holds is the same.
      const nobody = await asA('inventory.warehouses.set', setInput({ [member]: newId() }));
      expect(nobody).toEqual(answer);

      expect(await listWarehouses(w.b.db), "B's warehouses").toEqual(listBefore);
      expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
      expect(await listWarehouses(w.a.db), "A's warehouses").toEqual(ownBefore);

      // The control: the same call with A's own ids is answered, so the refusal above is the
      // tenant boundary's and not the input's.
      const own = await asA('inventory.warehouses.set', setInput());
      expect(own.status, JSON.stringify(own.data)).toBe(200);
      expect((own.data as Warehouse).orgUnitId).toBe(w.a.ids.warehouseUnitId);
    },
  );

  it('part 16 case 2: inventory.warehouses.list in A names no unit of B', async () => {
    const answer = await asA('inventory.warehouses.list');
    expect(answer.status, JSON.stringify(answer.data)).toBe(200);
    expect(leaksOf(answer.data, w.b), 'B in the answer').toEqual([]);
    // The control: A's own warehouse is there with its entity, and nothing else.
    const { warehouses } = answer.data as { warehouses: Warehouse[] };
    expect(warehouses.map((x) => [x.orgUnitId, x.legalEntityId])).toEqual([
      [w.a.ids.warehouseUnitId, w.a.ids.entityId],
    ]);
    expect(warehouses[0]?.name).toEqual({ en: `${w.a.sentinel} warehouse` });
  });
});
