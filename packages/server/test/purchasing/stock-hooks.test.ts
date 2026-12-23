import { describe, expect, it } from 'vitest';
import {
  checkOrderStock,
  type PurchasingChangeCtx,
  receiptStock,
  reverseReceiptStock,
  stockItems,
} from '../../src/purchasing/stock-hooks.ts';

/** A value whose every member throws when touched. */
function untouchable<T>(): T {
  const touched = (): never => {
    throw new Error('the neutral hook touched its input');
  };
  return new Proxy(
    {},
    { get: touched, set: touched, has: touched, ownKeys: touched, getPrototypeOf: touched },
  ) as T;
}

const ctx = untouchable<PurchasingChangeCtx>();

describe('the neutral stock hooks of purchasing', () => {
  it('refuse nothing when an order is placed', async () => {
    const run = () => checkOrderStock(ctx, untouchable(), untouchable());
    const first = await run();
    expect(first).toEqual([]);
    expect(await run()).not.toBe(first);
  });

  it('make no move for a receipt', async () => {
    const run = () => receiptStock(ctx, untouchable());
    const first = await run();
    expect(first).toEqual({ moveId: null, values: new Map(), events: [] });
    const second = await run();
    expect(second.values).not.toBe(first.values);
    expect(second.events).not.toBe(first.events);
  });

  it('take nothing out for a reversed receipt', async () => {
    const run = () => reverseReceiptStock(ctx, untouchable());
    const first = await run();
    expect(first).toEqual({ values: new Map(), events: [] });
    const second = await run();
    expect(second.values).not.toBe(first.values);
    expect(second.events).not.toBe(first.events);
  });

  it('name no stock item', async () => {
    const run = () => stockItems(ctx, untouchable());
    const first = await run();
    expect(first).toEqual(new Set());
    expect(await run()).not.toBe(first);
  });
});
