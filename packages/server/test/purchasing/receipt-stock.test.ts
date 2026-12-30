// The stock hooks of a goods receipt (step T17OS10; design part 17, D4 and 4.3): `receiptStock` and
// `reverseReceiptStock` are called once each, inside the change, with the locked rows; the values they
// answer are written on the receipt's and the order's lines, their events go out with the change, and
// an error of theirs undoes all of it, the number too. T17S replaces their bodies, so here spies
// stand in their place.
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { postReceipt, reverseReceipt } from '../../src/purchasing/receipts.ts';
import * as hooks from '../../src/purchasing/stock-hooks.ts';
import { errorOf } from '../invoicing/support.ts';
import {
  asOwner,
  type DocumentMaker,
  documentMaker,
  expectConsistentOrders,
  expectEventPerVersion,
  type PurchasingWorkspace,
  place,
  postDraft,
  purchasingWorkspace,
  reversed,
  storedLines,
  storedReceipt,
  traces,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

let w: PurchasingWorkspace;
let to: DocumentMaker;
let tenantId = '';
beforeAll(async () => {
  w = await purchasingWorkspace();
  to = documentMaker(w);
  tenantId = w.ws.tenantId;
}, 120_000);
afterEach(async () => {
  vi.restoreAllMocks();
  await expectConsistentOrders(tenantId);
});
afterAll(async () => {
  await purgeTenant(tenantId);
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
}, 60_000);

/** A placed order of 10 and 4, and a draft receipt with 6 and 4 of them. */
async function drafted() {
  const order = await to.order({}, [{}, { quantity: 4 }]);
  await place(w.admin, order.id);
  const [a, b] = order.lines as [string, string];
  const receipt = await to.receipt(order.id, [
    [a, 6],
    [b, 4],
  ]);
  return { order, receipt, lines: receipt.lines as [string, string] };
}
const nothing = () => ({ moveId: null, values: new Map<string, number>(), events: [] });
/** What the lines of an order are worth, in minor units and their currency. */
const worth = async (order: string) =>
  (await storedLines(tenantId, order)).map((line) => [
    line.received_value_base === null ? null : Number(line.received_value_base),
    line.received_value_base_currency,
  ]);
const stockEvents = (receipt: string) =>
  asOwner(tenantId, (c) =>
    c.query<{ topic: string; payload: unknown }>(
      `select topic, payload from tenant.outbox
        where tenant_id = $1::uuid and topic like 'test.stock.%' and payload ->> 'receipt' = $2
        order by created_at, id`,
      [tenantId, receipt],
    ),
  );

describe('receiptStock', () => {
  it('is called once, inside the change, with the locked rows, the number and the rate', async () => {
    const { order, receipt, lines } = await drafted();
    let inside: unknown;
    const spy = vi.spyOn(hooks, 'receiptStock').mockImplementation(async (c, i) => {
      const [own] = await c.tx.query<{ n: number }>(
        'select count(*)::int as n from tenant.command_log where object_id = $1',
        [receipt.id],
      );
      inside = {
        claimed: own?.n,
        tenant: c.tenantId,
        request: c.requestId,
        receipt: i.receipt.id,
        lines: i.lines.map((line) => line.id),
        orderLines: [...i.orderLines.keys()].sort(),
        order: i.order.id,
        number: i.number,
        rate: i.exchangeRate,
      };
      return nothing();
    });
    const { version } = (await storedReceipt(tenantId, receipt.id)).header;
    const input = {
      id: receipt.id,
      expectedVersion: version,
      commandId: newId(),
      exchangeRate: '11.25',
    };
    await postReceipt(w.admin, input);
    const { header } = await storedReceipt(tenantId, receipt.id);
    expect(inside).toEqual({
      claimed: 1,
      tenant: tenantId,
      request: w.admin.actor.requestId,
      receipt: receipt.id,
      lines,
      orderLines: [...order.lines].sort(),
      order: order.id,
      number: header.number,
      rate: '11.25',
    });
    // A command sent again moves no stock.
    await postReceipt(w.admin, input);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('gets no rate when none was sent, and is not asked for a refused receipt', async () => {
    const spy = vi.spyOn(hooks, 'receiptStock');
    const { order, receipt } = await drafted();
    const over = await to.receipt(order.id, [[order.lines[0] as string, 11]]);
    expect(await errorOf(() => postDraft(w.admin, over.id))).toBeInstanceOf(Error);
    expect(spy).not.toHaveBeenCalled();
    await postDraft(w.admin, receipt.id);
    expect(spy.mock.calls.map(([, i]) => 'exchangeRate' in i)).toEqual([false]);
  });

  it('gives the lines their values and the receipt its move, and its events go out with it', async () => {
    const { order, receipt, lines } = await drafted();
    const moveId = newId();
    vi.spyOn(hooks, 'receiptStock').mockResolvedValue({
      moveId,
      values: new Map([[lines[0], 60_000]]),
      events: [{ topic: 'test.stock.in', payload: { receipt: receipt.id } }],
    });
    await postDraft(w.admin, receipt.id);
    const stored = await storedReceipt(tenantId, receipt.id);
    const currency = w.entity.baseCurrency;
    expect(stored.header.stock_move_id).toBe(moveId);
    expect(
      stored.lines.map((line) => [
        line.stock_value === null ? null : Number(line.stock_value),
        line.stock_value_currency,
      ]),
    ).toEqual([
      [60_000, currency],
      [null, null],
    ]);
    expect(await worth(order.id)).toEqual([
      [60_000, currency],
      [null, null],
    ]);
    expect(await stockEvents(receipt.id)).toEqual([
      { topic: 'test.stock.in', payload: { receipt: receipt.id } },
    ]);
    await expectEventPerVersion(tenantId, order.id);
  });

  it('that fails undoes everything, also the number', async () => {
    const { order, receipt } = await drafted();
    const spy = vi.spyOn(hooks, 'receiptStock').mockRejectedValue(new Error('no stock today'));
    const before = await traces(tenantId, order.id);
    expect(await errorOf(() => postDraft(w.admin, receipt.id))).toEqual(
      new Error('no stock today'),
    );
    expect(await traces(tenantId, order.id)).toEqual(before);
    spy.mockResolvedValue(nothing());
    await postDraft(w.admin, receipt.id);
  });
});

describe('reverseReceiptStock', () => {
  /** A posted receipt whose first line is worth 600.00, and a second one worth 100.00 more. */
  async function posted() {
    const made = await drafted();
    const spy = vi.spyOn(hooks, 'receiptStock');
    spy.mockResolvedValueOnce({ ...nothing(), values: new Map([[made.lines[0], 60_000]]) });
    await postDraft(w.admin, made.receipt.id);
    const more = await to.receipt(made.order.id, [[made.order.lines[0] as string, 1]]);
    spy.mockResolvedValueOnce({
      ...nothing(),
      values: new Map([[more.lines[0] as string, 10_000]]),
    });
    await postDraft(w.admin, more.id);
    return made;
  }

  it('is called once with the locked receipt, and what it took out leaves the worth of the order', async () => {
    const { order, receipt, lines } = await posted();
    const currency = w.entity.baseCurrency;
    expect(await worth(order.id)).toEqual([
      [70_000, currency],
      [null, null],
    ]);
    const spy = vi.spyOn(hooks, 'reverseReceiptStock').mockResolvedValue({
      values: new Map([[lines[0], 60_000]]),
      events: [{ topic: 'test.stock.out', payload: { receipt: receipt.id } }],
    });
    const input = { id: receipt.id, commandId: newId() };
    await reverseReceipt(w.admin, input);
    await reverseReceipt(w.admin, input);
    expect(spy).toHaveBeenCalledTimes(1);
    const given = spy.mock.calls[0]?.[1];
    expect(given?.receipt.id).toBe(receipt.id);
    expect(given?.lines.map((line) => line.id)).toEqual(lines);
    expect(await worth(order.id)).toEqual([
      [10_000, currency],
      [null, null],
    ]);
    // The receipt keeps what it was worth.
    const stored = await storedReceipt(tenantId, receipt.id);
    expect(Number(stored.lines[0]?.stock_value)).toBe(60_000);
    expect(await stockEvents(receipt.id)).toEqual([
      { topic: 'test.stock.out', payload: { receipt: receipt.id } },
    ]);
    await expectEventPerVersion(tenantId, order.id);
  });

  it('that fails undoes everything, and is not asked for a refused reversal', async () => {
    const { order, receipt } = await posted();
    const spy = vi
      .spyOn(hooks, 'reverseReceiptStock')
      .mockRejectedValue(new Error('no stock today'));
    const before = await traces(tenantId, order.id);
    expect(await errorOf(() => reversed(w.admin, receipt.id))).toEqual(new Error('no stock today'));
    expect(await traces(tenantId, order.id)).toEqual(before);
    spy.mockResolvedValue({ values: new Map(), events: [] });
    await reversed(w.admin, receipt.id);
    expect(await errorOf(() => reversed(w.admin, receipt.id))).toBeInstanceOf(Error);
    expect(spy).toHaveBeenCalledTimes(2);
  });
});
