// `useInvoicing` (docs/design/part-15.md 4.6): the runtime's member as it is, or null.
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import {
  type BlockRuntime,
  BlockRuntimeContext,
  type InvoicingRuntime,
  useInvoicing,
} from '../../src';
import { fakeRuntime } from '../contract/helpers.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function seenBy(runtime: BlockRuntime): (InvoicingRuntime | null)[] {
  const seen: (InvoicingRuntime | null)[] = [];
  const Probe = () => {
    seen.push(useInvoicing());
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

describe('useInvoicing', () => {
  it('is null when the runtime offers no invoices, whatever its features say', () => {
    expect(seenBy(fakeRuntime(['core']))).toEqual([null]);
    expect(seenBy(fakeRuntime(['core', 'invoicing.core']))).toEqual([null]);
  });

  it("is the runtime's own member", () => {
    const unused = (): never => {
      throw new Error('not used by this test');
    };
    const invoicing: InvoicingRuntime = {
      useCalculation: unused,
      quoteTax: unused,
      usePayments: unused,
      useTaxCodes: unused,
      useSettings: unused,
      post: unused,
      credit: unused,
      recordPayment: unused,
      voidPayment: unused,
    };
    const [seen] = seenBy({ ...fakeRuntime(['core', 'invoicing.core']), invoicing });
    expect(seen).toBe(invoicing);
  });
});
