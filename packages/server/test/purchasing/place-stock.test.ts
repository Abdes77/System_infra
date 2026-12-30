// The stock hook of a placing (step T17OS08; docs/design/part-17.md D4 and 4.3): `checkOrderStock`
// is asked once, inside the change and after every other refusal of the order's own values, with the
// locked order, all its lines and the caller's rights; what it answers refuses the placing. T17S
// replaces its body, so here a spy stands in its place.
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as hooks from '../../src/purchasing/stock-hooks.ts';
import { errorOf, refusal } from '../invoicing/support.ts';
import {
  type DocumentMaker,
  documentMaker,
  expectConsistentOrders,
  type PurchasingWorkspace,
  place,
  purchasingWorkspace,
  storedOrder,
  traces,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

let w: PurchasingWorkspace;
let to: DocumentMaker;
beforeAll(async () => {
  w = await purchasingWorkspace();
  to = documentMaker(w);
}, 120_000);
afterEach(async () => {
  vi.restoreAllMocks();
  await expectConsistentOrders(w.ws.tenantId);
});
afterAll(async () => {
  await purgeTenant(w.ws.tenantId);
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
}, 60_000);

describe('checkOrderStock', () => {
  it('is asked once, with the locked draft, its lines and the caller`s rights in the change', async () => {
    const spy = vi.spyOn(hooks, 'checkOrderStock');
    const { id, lines } = await to.order({}, [{}, { quantity: 3 }]);
    let inside: unknown;
    spy.mockImplementation(async (c, order, given) => {
      const [own] = await c.tx.query<{ n: number }>(
        'select count(*)::int as n from tenant.command_log where object_id = $1',
        [order.id],
      );
      inside = {
        claimed: own?.n,
        draft: order.version,
        lines: given.map((line) => line.id),
        // The store reads what the change sees, on its connection.
        read: (await c.store.getMany(w.types.order.id, [order.id])).length,
        tenant: c.tenantId,
        request: c.requestId,
        features: [...c.features],
      };
      return [];
    });
    const { version } = await storedOrder(w.ws.tenantId, id);
    const input = { commandId: newId(), expectedVersion: version };
    await place(w.admin, id, input);
    expect(inside).toEqual({
      claimed: 1,
      draft: version,
      lines,
      read: 1,
      tenant: w.ws.tenantId,
      request: w.admin.actor.requestId,
      features: [...w.admin.features],
    });
    // A command sent again is answered before it is judged.
    await place(w.admin, id, input);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('refuses with its issues, and no number is used up', async () => {
    const { id, lines } = await to.order();
    const issues = [{ path: `lines.${lines[0]}.product`, code: 'not_stocked' }];
    vi.spyOn(hooks, 'checkOrderStock').mockResolvedValue(issues);
    const before = await traces(w.ws.tenantId, id);
    expect(refusal(await errorOf(() => place(w.admin, id)))).toEqual(issues);
    expect(await traces(w.ws.tenantId, id)).toEqual(before);
  });

  it('is not asked about an order that is refused for itself', async () => {
    const spy = vi.spyOn(hooks, 'checkOrderStock');
    const { id } = await to.order({}, []);
    expect(refusal(await errorOf(() => place(w.admin, id)))).toEqual([
      { path: 'lines', code: 'no_lines' },
    ]);
    expect(spy).not.toHaveBeenCalled();
  });
});
