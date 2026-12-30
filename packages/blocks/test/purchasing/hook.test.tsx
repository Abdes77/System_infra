// `usePurchasing` (docs/design/part-17.md 4.5): the runtime's member as it is, or null.
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import {
  type BlockRuntime,
  BlockRuntimeContext,
  type PurchasingRuntime,
  usePurchasing,
} from '../../src';
import { fakeRuntime } from '../contract/helpers.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function seenBy(runtime: BlockRuntime): (PurchasingRuntime | null)[] {
  const seen: (PurchasingRuntime | null)[] = [];
  const Probe = () => {
    seen.push(usePurchasing());
    return null;
  };
  const root = createRoot(document.createElement('div'));
  act(() =>
    root.render(
      <BlockRuntimeContext.Provider value={runtime}>
        <Probe />
      </BlockRuntimeContext.Provider>,
    ),
  );
  act(() => root.unmount());
  return seen;
}

/** The members, each named here: one more, or one that is optional, does not compile. */
const MEMBERS: Record<keyof PurchasingRuntime, true> = {
  useOrderCalculation: true,
  placeOrder: true,
  closeOrder: true,
  cancelOrder: true,
  receiptFromOrder: true,
  postReceipt: true,
  reverseReceipt: true,
};
/** Whether a runtime may leave the member out. */
type Optional = Omit<BlockRuntime, 'purchasing'> extends BlockRuntime ? true : false;
const optional: Optional = true;

describe('usePurchasing', () => {
  it('is null when the runtime offers no purchasing, whatever its features say', () => {
    expect(optional).toBe(true);
    expect(seenBy(fakeRuntime(['core']))).toEqual([null]);
    expect(seenBy(fakeRuntime(['core', 'purchasing.orders']))).toEqual([null]);
  });

  it("is the runtime's own member, with the seven functions", () => {
    const unused = (): never => {
      throw new Error('not used by this test');
    };
    const purchasing: PurchasingRuntime = {
      useOrderCalculation: unused,
      placeOrder: unused,
      closeOrder: unused,
      cancelOrder: unused,
      receiptFromOrder: unused,
      postReceipt: unused,
      reverseReceipt: unused,
    };
    const [seen] = seenBy({ ...fakeRuntime(['core', 'purchasing.orders']), purchasing });
    expect(seen).toBe(purchasing);
    expect(Object.keys(seen ?? {})).toEqual(Object.keys(MEMBERS));
  });
});
