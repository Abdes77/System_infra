// The threats of purchase orders and goods receipts that no test of one command holds (step
// T17OS17; docs/THREAT_MODEL.md, "Purchase orders and goods receipts (track T17O)"): the largest
// amounts through the whole life of an order, callers who pass anything as an id or a command, a
// right, a feature or a period that is taken away while a call waits, and what the job costs. What
// fails in the middle of a change, and the texts of people, are in `hardening-faults.test.ts`.
import type { JsonObject } from '@erp/db';
import { commitChange, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import type { SystemCtx } from '@erp/records/system';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { PurchasingContext } from '../../src/purchasing/context.ts';
import {
  calculateOrder,
  cancelOrder,
  closeOrder,
  lockOrders,
  placeOrder,
} from '../../src/purchasing/orders.ts';
import { PURCHASING_RECALC_JOB, recalcOrders } from '../../src/purchasing/recalc.ts';
import { postReceipt, receiptFromOrder, reverseReceipt } from '../../src/purchasing/receipts.ts';
import { testApp } from '../../src/testing.ts';
import { errorOf, refusal, whileHeld } from '../invoicing/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { objectOf, ROLE_IDS } from '../procedures/support.ts';
import { statementTexts } from '../support/statements.ts';
import {
  asOwner,
  type DocumentMaker,
  documentMaker,
  expectConsistentOrders,
  fromOrder,
  leftIn,
  type Planted,
  type PurchasingWorkspace,
  place,
  placeBySystem,
  plantOrders,
  postDraft,
  purchasingAudit,
  purchasingWorkspace,
  reversed,
  storedLines,
  storedOrder,
  storedReceipt,
  traces,
} from './support.ts';

let w: PurchasingWorkspace;
let to: DocumentMaker;
let tenantId = '';
beforeAll(async () => {
  w = await purchasingWorkspace();
  to = documentMaker(w);
  tenantId = w.ws.tenantId;
}, 120_000);
afterEach(async () => {
  await expectConsistentOrders(tenantId);
});
afterAll(async () => {
  await purgeTenant(tenantId);
}, 60_000);

const SEK = (amount: number) => ({ amount, currency: 'SEK' });
const issue = (path: string, code: string) => [{ path, code }];
const refusedOf = async (fn: () => Promise<unknown>) => refusal(await errorOf(fn));
const only = <T>(found: readonly T[]): T => {
  const [one, ...more] = found;
  if (one === undefined || more.length > 0) throw new Error(`${found.length} found, not one`);
  return one;
};
/** Received, cancelled and open of each line, by position. */
const counters = async (order: string) =>
  (await storedLines(tenantId, order)).map((line) =>
    [line.received_quantity, line.cancelled_quantity, line.open_quantity].map(Number),
  );

// ---------- the edges ----------

describe('the largest numbers', () => {
  const MOST = 999_999_999.999999;
  const LARGEST = Number.MAX_SAFE_INTEGER;

  it('go through the whole life of an order without losing a unit', async () => {
    // The most a total holds, in one line; and a millionth of that price, 9,007,199,254.74 öre.
    const dear = await to.order({}, [{ quantity: 1, unit_price: SEK(LARGEST) }]);
    const placed = await place(w.admin, dear.id, { expectedTotal: SEK(LARGEST) });
    expect((await calculateOrder(w.admin, placed.id)).netTotal).toEqual(SEK(LARGEST));
    expect(Number((await storedOrder(tenantId, dear.id)).net_total)).toBe(LARGEST);
    const part = await to.order({}, [{ quantity: 0.000001, unit_price: SEK(LARGEST) }]);
    await place(w.admin, part.id, { expectedTotal: SEK(9_007_199_255) });

    // The most of a quantity, at one öre: a thousand million of them, for the last millionth rounds.
    const order = await to.order({}, [{ quantity: MOST, unit_price: SEK(1) }]);
    const line = only(order.lines);
    await place(w.admin, order.id, { expectedTotal: SEK(1_000_000_000) });
    expect(await counters(order.id)).toEqual([[0, 0, MOST]]);
    const receipt = await to.receipt(order.id, [[line, 999_999_999.999998]]);
    await postDraft(w.admin, receipt.id);
    expect(await counters(order.id)).toEqual([[999_999_999.999998, 0, 0.000001]]);
    expect((await storedOrder(tenantId, order.id)).receipt_state).toBe('partial');
    await closeOrder(w.admin, { id: order.id, commandId: newId() });
    expect(await counters(order.id)).toEqual([[999_999_999.999998, 0.000001, 0]]);
    expect((await storedOrder(tenantId, order.id)).receipt_state).toBe('full');
    await reversed(w.admin, receipt.id);
    expect(await counters(order.id)).toEqual([[0, MOST, 0]]);
    expect((await storedOrder(tenantId, order.id)).receipt_state).toBe('none');
  });

  it('are 1,000 lines received in one receipt, and all of them reversed', async () => {
    const { id } = only(
      await plantOrders(
        w,
        1,
        Array.from({ length: 1_000 }, () => 2),
      ),
    );
    await placeBySystem(w, id);
    const receipt = await fromOrder(w.admin, id);
    await postDraft(w.admin, receipt);
    expect(new Set((await counters(id)).map(String))).toEqual(new Set(['2,0,0']));
    await reversed(w.admin, receipt);
    const back = await counters(id);
    expect(back).toHaveLength(1_000);
    expect(new Set(back.map(String))).toEqual(new Set(['0,0,2']));
    const kept = await storedReceipt(tenantId, receipt);
    expect([kept.header.status, kept.lines.length]).toEqual(['reversed', 1_000]);
  }, 60_000);

  it('are refused for a draft far beyond 1,000 lines without reading all of them', async () => {
    const lines = Array.from({ length: 2_500 }, () => 1);
    const { id } = only(await plantOrders(w, 1, lines));
    let pages = 0;
    let read = 0;
    const list: typeof w.admin.store.list = async (query) => {
      const page = await w.admin.store.list(query);
      pages += 1;
      read += page.rows.length;
      return page;
    };
    const counted = { ...w.admin, store: { ...w.admin.store, list } };
    expect(await calculateOrder(counted, id)).toEqual({
      lines: [],
      netTotal: null,
      issues: issue('lines', 'too_many_lines'),
    });
    // Six pages of 200 are the first to pass 1,000; all of them would be thirteen.
    expect([pages, read]).toEqual([6, 1_200]);
  });
});

// ---------- careless callers ----------

type Call = (ctx: PurchasingContext, id: string, commandId?: string) => Promise<unknown>;
/** Every function a procedure calls, by the kind of the document whose id it takes. */
const ON_ORDER: Record<string, Call> = {
  calculateOrder: (ctx, id) => calculateOrder(ctx, id),
  placeOrder: (ctx, id, commandId = newId()) =>
    placeOrder(ctx, { id, expectedVersion: 1, commandId }),
  closeOrder: (ctx, id, commandId = newId()) => closeOrder(ctx, { id, commandId }),
  cancelOrder: (ctx, id, commandId = newId()) => cancelOrder(ctx, { id, commandId }),
  receiptFromOrder: (ctx, orderId, commandId = newId()) =>
    receiptFromOrder(ctx, { orderId, commandId }),
};
const ON_RECEIPT: Record<string, Call> = {
  postReceipt: (ctx, id, commandId = newId()) =>
    postReceipt(ctx, { id, expectedVersion: 1, commandId }),
  reverseReceipt: (ctx, id, commandId = newId()) => reverseReceipt(ctx, { id, commandId }),
};
const NOT_IDS = ['', ' ', 'x', 'null', '%', "' or 1=1", '00000000-0000-0000-0000-000000000000'];

describe('a careless caller', () => {
  it('with an id that names no such document gets NOT_FOUND from every function, and nothing is written', async () => {
    const { id, lines } = await to.order();
    await place(w.admin, id);
    const receipt = await to.receipt(id, [[only(lines), 1]]);
    const removed = await to.order();
    await to.remove('order', removed.id);
    const removedReceipt = await to.receipt(id, [[only(lines), 1]]);
    await to.remove('receipt', removedReceipt.id);
    const others = [...NOT_IDS, newId(), w.supplier, w.products[0], w.entity.id, w.ws.tenantId];
    const ids = {
      order: [...others, only(lines), receipt.id, only(receipt.lines), removed.id],
      receipt: [...others, only(lines), id, only(receipt.lines), removedReceipt.id],
    };
    const before = { left: await leftIn(tenantId), of: await traces(tenantId, id) };
    for (const [calls, wrong] of [
      [ON_ORDER, ids.order],
      [ON_RECEIPT, ids.receipt],
    ] as const) {
      for (const [name, call] of Object.entries(calls)) {
        for (const one of wrong) {
          expect(await refusedOf(() => call(w.admin, one)), `${name} ${one}`).toBe('NOT_FOUND');
        }
      }
    }
    expect({ left: await leftIn(tenantId), of: await traces(tenantId, id) }).toEqual(before);
  });

  it('of `lockOrders` gets no order for an id that names none, and each order once', async () => {
    const { id } = await to.order();
    const found: string[][] = [];
    const error = await errorOf(() =>
      commitChange(w.ws.db, {
        actor: w.admin.actor,
        action: 'test.lock',
        object: { kind: 'record', id },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          const c: SystemCtx = { tx, schema: w.admin.schema, actor: w.admin.actor };
          const locked = await lockOrders(c, [...NOT_IDS, newId(), w.supplier, id, id]);
          found.push([...locked.keys()]);
          // Nothing is to be written.
          throw new Error('seen');
        },
        audit: () => ({}),
        events: () => [{ topic: 'test.lock', payload: {} }],
      }),
    );
    expect(error).toEqual(new Error('seen'));
    expect(found).toEqual([[id]]);
  });

  it('with no command id, or a version nobody saw, is refused before anything is written', async () => {
    const draft = await to.order();
    const placed = await to.order();
    await place(w.admin, placed.id);
    const receipt = await to.receipt(placed.id, [[only(placed.lines), 1]]);
    const on = {
      placeOrder: draft.id,
      closeOrder: placed.id,
      cancelOrder: placed.id,
      receiptFromOrder: placed.id,
      postReceipt: receipt.id,
      reverseReceipt: receipt.id,
    };
    const before = [await traces(tenantId, draft.id), await traces(tenantId, placed.id)];
    const calls = { ...ON_ORDER, ...ON_RECEIPT };
    for (const [name, id] of Object.entries(on)) {
      for (const commandId of ['', 'x', w.supplier.toUpperCase()]) {
        const error = await errorOf(async () => calls[name]?.(w.admin, id, commandId));
        expect(error, `${name} ${commandId}`).toBeInstanceOf(ValidationError);
        expect(refusal(error), `${name} ${commandId}`).toEqual(
          issue('commandId', 'invalid_format'),
        );
      }
    }
    for (const expectedVersion of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      for (const run of [
        () => placeOrder(w.admin, { id: draft.id, expectedVersion, commandId: newId() }),
        () => postReceipt(w.admin, { id: receipt.id, expectedVersion, commandId: newId() }),
      ]) {
        expect(await refusedOf(run), String(expectedVersion)).toEqual({
          conflict: 'stale_version',
        });
      }
    }
    expect([await traces(tenantId, draft.id), await traces(tenantId, placed.id)]).toEqual(before);
  });

  it('who sends a command again with other input gets what the first did, and changes nothing', async () => {
    const { id, lines } = await to.order({}, [{}, {}]);
    const [a = '', b = ''] = lines;
    const commandId = newId();
    await place(w.admin, id, { commandId });
    const receipt = await to.receipt(id, [[a, 2]]);
    const posting = newId();
    await postDraft(w.admin, receipt.id, { commandId: posting });
    const closing = newId();
    await closeOrder(w.admin, { id, commandId: closing, lineIds: [a] });
    const before = await traces(tenantId, id);
    const order = only(await w.admin.store.getMany(w.types.order.id, [id]));
    const posted = only(await w.admin.store.getMany(w.types.receipt.id, [receipt.id]));
    // Another version, total, line, quantity or rate than the first call named: it is not judged.
    expect(
      await placeOrder(w.admin, { id, commandId, expectedVersion: 99, expectedTotal: SEK(1) }),
    ).toEqual(order);
    expect(await closeOrder(w.admin, { id, commandId: closing, lineIds: [b] })).toEqual(order);
    expect(await closeOrder(w.admin, { id, commandId: closing })).toEqual(order);
    expect(
      await postReceipt(w.admin, {
        id: receipt.id,
        commandId: posting,
        expectedVersion: 99,
        expectedLines: [{ id: newId(), orderLineId: b, quantity: '7' }],
        exchangeRate: '11.5',
      }),
    ).toEqual(posted);
    expect(await traces(tenantId, id)).toEqual(before);
  });

  it('who sends the command id of somebody else is refused, by every command, and learns nothing', async () => {
    const other: PurchasingContext = {
      ...w.admin,
      actor: { ...w.admin.actor, userId: w.ws.mover.userId },
    };
    const { id, lines } = await to.order();
    const spent = await to.order();
    const used: [string, string, string][] = [];
    const run = async (name: string, on: string) => {
      const commandId = newId();
      const call = { ...ON_ORDER, ...ON_RECEIPT }[name] as Call;
      const answer = await call(w.admin, on, commandId);
      used.push([name, on, commandId]);
      return answer;
    };
    await run('placeOrder', id);
    await run('receiptFromOrder', id);
    const receipt = await to.receipt(id, [[only(lines), 1]]);
    await run('postReceipt', receipt.id);
    await run('reverseReceipt', receipt.id);
    await run('closeOrder', id);
    await place(w.admin, spent.id);
    await run('cancelOrder', spent.id);
    const before = [await traces(tenantId, id), await traces(tenantId, spent.id)];
    for (const [name, on, commandId] of used) {
      const call = { ...ON_ORDER, ...ON_RECEIPT }[name] as Call;
      expect(await refusedOf(() => call(other, on, commandId)), name).toEqual(
        issue('commandId', 'key_reused'),
      );
    }
    expect([await traces(tenantId, id), await traces(tenantId, spent.id)]).toEqual(before);
  });
});

// ---------- between the first look and the commit ----------

describe('what is taken away while a call waits', () => {
  it('the period of a receipt: it is refused, and uses no number up', async () => {
    const own = await w.addEntity();
    const { id, lines } = await to.order({ legal_entity: own.id });
    await place(w.admin, id);
    const receipt = await to.receipt(id, [[only(lines), 1]]);
    const before = await traces(tenantId, id);
    let posting: Promise<unknown> = Promise.resolve();
    // As `lockPeriod` does it: the row of the company first, then the lock.
    await whileHeld(
      tenantId,
      `with e as (select tenant_id, id from tenant.legal_entities where id = $1::uuid for update)
       insert into tenant.period_locks (tenant_id, legal_entity_id, area, locked_through)
       select tenant_id, id, 'purchases', '2026-06-30' from e returning legal_entity_id`,
      [own.id],
      async ({ waiter }) => {
        posting = errorOf(() => postDraft(w.admin, receipt.id));
        await waiter();
      },
      true,
    );
    expect(refusal(await posting)).toEqual(issue('receipt_date', 'period_locked'));
    expect(await traces(tenantId, id)).toEqual(before);
  });

  it('the role and the feature: the call that is under way ends whole, and the next is refused', async () => {
    const member = w.ws.members.limited;
    const roles = (roleId: string) => setUserRoles(w.ws.db, w.admin.actor, member.userId, [roleId]);
    const { id } = await to.order();
    const { version } = await storedOrder(tenantId, id);
    const next = await to.order();
    // As a new server each time: one that was asked before keeps the roles of a member for 30 s
    // (docs/contracts/permissions.md §7.5).
    const placing = (order: string) =>
      testApp({ roles: createRoleCache({ ttlMs: 0 }) })
        .as(member.session, w.ws.host)
        .call('purchasing.orders.place', {
          id: order,
          expectedVersion: version,
          commandId: newId(),
        });
    await roles(objectOf('role', 'purchasing').id);
    let waiting: ReturnType<typeof placing> | undefined;
    try {
      await whileHeld(
        tenantId,
        `select id from tenant.rt_purchase_order where tenant_id = $1::uuid and id = $2::uuid
          for update`,
        [tenantId, id],
        async ({ waiter }) => {
          waiting = placing(id);
          await waiter();
          await roles(ROLE_IDS.viewer);
          await overrideFeatures(tenantId, { 'purchasing.orders': false });
        },
      );
      // A request is judged by the rights it began with, as every one of the product.
      expect((await waiting)?.status).toBe(200);
      expect((await storedOrder(tenantId, id)).status).toBe('posted');
      expect(await purchasingAudit(tenantId, id)).toHaveLength(1);
      expect((await placing(next.id)).status).toBe(404);
    } finally {
      await overrideFeatures(tenantId, { 'purchasing.orders': true });
    }
    expect((await placing(next.id)).status).toBe(403);
    expect((await storedOrder(tenantId, next.id)).status).toBe('draft');
    expect(await purchasingAudit(tenantId, next.id)).toEqual([]);
  });
});

// ---------- the job ----------

/** Gives the handler one delivery, as the runner does. */
async function deliver(topic: string, payload: JsonObject): Promise<void> {
  const event = { id: newId(), topic, payload, createdAt: new Date() };
  const ctx: JobContext = {
    job: PURCHASING_RECALC_JOB,
    tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: w.ws.db,
    actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
    event,
    idempotencyKey: `${PURCHASING_RECALC_JOB}:${event.id}`,
    commit: (change) => commitChange(w.ws.db, change),
  };
  await recalcOrders(ctx);
}
/** How many changes of the job wrote the order. */
const runsOf = async (order: string): Promise<number> =>
  Number(
    only(
      await asOwner(tenantId, (c) =>
        c.query<{ n: number }>(
          `select count(*)::int as n
             from (select tenant_id, action, object_id from tenant.audit_log
                   union all
                   select tenant_id, action, object_id from tenant.audit_log_v2) a
            where tenant_id = $1::uuid and action = $2 and object_id = $3`,
          [tenantId, PURCHASING_RECALC_JOB, order],
        ),
      ),
    ).n,
  );

describe('the job purchasing.recalc under many events', () => {
  it('writes once for 100 line events of one order, and not at all for the events of its own writes', async () => {
    const { id, lines } = await to.order(
      {},
      Array.from({ length: 100 }, () => ({})),
    );
    /** Every line's event of `version`, five at a time, as the queue may run them. */
    const tell = async (topic: string, version: number) => {
      const left = [...lines];
      await Promise.all(
        Array.from({ length: 5 }, async () => {
          for (let line = left.pop(); line !== undefined; line = left.pop()) {
            await deliver(topic, { typeId: w.types.orderLine.id, id: line, version });
          }
        }),
      );
    };
    await tell('record.created', 1);
    expect(await runsOf(id)).toBe(1);
    const header = await storedOrder(tenantId, id);
    expect([Number(header.net_total), header.version]).toEqual([100 * 10 * 6_000, 2]);
    expect(new Set((await storedLines(tenantId, id)).map(({ version }) => version))).toEqual(
      new Set([2]),
    );
    const before = await leftIn(tenantId);
    await tell('record.updated', 2);
    await deliver('record.updated', { typeId: w.types.order.id, id, version: 2 });
    expect(await runsOf(id)).toBe(1);
    expect(await leftIn(tenantId)).toEqual(before);
  }, 60_000);

  it('asks the database as often for 1,000 lines as for 100, but for two statements an event', async () => {
    /** The two the write path sends for each event of a change (`packages/db`). */
    const OF_EVENT = /^\s*insert\s+into\s+(tenant\.outbox(_v2)?|jobs\.due)\b/i;
    const drafts = (count: number, lines: number): Promise<Planted[]> =>
      plantOrders(
        w,
        count,
        Array.from({ length: lines }, () => 10),
      );
    const costOf = async ({ id }: Planted) => {
      const texts = await statementTexts(() =>
        deliver(`job.${PURCHASING_RECALC_JOB}`, { typeId: w.types.order.id, id }),
      );
      const others = texts.filter((text) => !OF_EVENT.test(text));
      return { events: (texts.length - others.length) / 2, others };
    };
    const RUNS = 3;
    const few = await drafts(RUNS + 1, 100);
    const many = await drafts(RUNS, 1_000);
    // The first of a process also reads what is kept afterwards.
    await costOf(few.pop() as Planted);
    const costs: Record<'few' | 'many', Awaited<ReturnType<typeof costOf>>[]> = {
      few: [],
      many: [],
    };
    for (const order of few) costs.few.push(await costOf(order));
    for (const order of many) costs.many.push(await costOf(order));
    // Each line and the header: every one of them was written, and each is told once.
    expect(costs.few.map(({ events }) => events)).toEqual(few.map(() => 101));
    expect(costs.many.map(({ events }) => events)).toEqual(many.map(() => 1_001));
    // The leanest run of each: a cache that runs out by the clock adds a statement to one of them.
    const least = (runs: { others: string[] }[]) =>
      [...runs].sort((x, y) => x.others.length - y.others.length)[0]?.others ?? [];
    expect(least(costs.few).length).toBeGreaterThan(3);
    expect(least(costs.many)).toEqual(least(costs.few));
  }, 60_000);
});
