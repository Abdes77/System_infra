// The client side of money (docs/design/part-14.md 4.4): `useMoney` falls back to a ready state
// without a context when the runtime has none, `minorDigits` is `currencyDigits` for every code,
// `hasMoneyRates` is false without the runtime's member, and `TotalsState` carries the server's `conversion`.
import { CURRENCY_CODES, currencyDigits } from '@erp/money';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import {
  type BlockRuntime,
  BlockRuntimeContext,
  hasMoneyRates,
  type MoneyState,
  type TotalsQuery,
  type TotalsState,
  useMoney,
  useTotals,
} from '../../src';
import { minorDigits } from '../../src/fields/format.ts';
import { fakeRuntime } from '../contract/helpers.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function render<T>(runtime: BlockRuntime, read: () => T): T[] {
  const seen: T[] = [];
  const Probe = () => {
    seen.push(read());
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

describe('useMoney', () => {
  it('is ready with no context and no rates when the runtime has no useMoney', () => {
    const [state] = render(fakeRuntime(['core']), () => useMoney());
    expect(state).toEqual({ status: 'ready', context: null, rates: null });
    expect(render(fakeRuntime(['core']), () => useMoney({ rates: true }))[0]).toEqual(state);
  });

  it("gives the runtime's state and passes the options on", () => {
    const state: MoneyState = {
      status: 'ready',
      context: {
        entities: [],
        defaultEntityId: null,
        baseCurrency: 'EUR',
        currencies: ['EUR', 'USD'],
      },
      rates: { base: 'EUR', day: '2026-12-18', rates: { USD: { rate: '0.9', stale: false } } },
    };
    const useMoneyOf = vi.fn<NonNullable<BlockRuntime['useMoney']>>(() => state);
    const runtime: BlockRuntime = { ...fakeRuntime(['core']), useMoney: useMoneyOf };
    expect(render(runtime, () => useMoney({ rates: true }))[0]).toBe(state);
    expect(useMoneyOf).toHaveBeenCalledWith({ rates: true });
  });
});

describe('hasMoneyRates', () => {
  it("is the runtime's member, false without it, and never calls useMoney", () => {
    const useMoneyOf = vi.fn<NonNullable<BlockRuntime['useMoney']>>();
    const runtime: BlockRuntime = { ...fakeRuntime(['core']), useMoney: useMoneyOf };
    expect(render(runtime, hasMoneyRates)).toEqual([false]);
    expect(render({ ...runtime, hasMoneyRates: false }, hasMoneyRates)).toEqual([false]);
    expect(render({ ...runtime, hasMoneyRates: true }, hasMoneyRates)).toEqual([true]);
    expect(useMoneyOf).not.toHaveBeenCalled();
  });
});

describe('minorDigits', () => {
  it('equals currencyDigits of @erp/money for every currency code', () => {
    for (const code of CURRENCY_CODES) expect(minorDigits(code), code).toBe(currencyDigits(code));
    expect(minorDigits('JPY')).toBe(0);
    expect(minorDigits('KWD')).toBe(3);
    expect(minorDigits('EUR')).toBe(2);
  });
});

describe('TotalsState.conversion', () => {
  it('is carried from the runtime, and the query may ask for convert', () => {
    const conversion: NonNullable<TotalsState['conversion']> = {
      currency: 'EUR',
      day: '2026-12-18',
      rateType: 'spot',
      rates: { USD: { rate: '0.9', day: '2026-12-18', source: 'ecb', stale: false } },
      missing: ['XAU'],
    };
    const totals: TotalsState = {
      status: 'success',
      groups: [{ key: null, values: [[{ currency: 'EUR', amount: 900 }]] }],
      truncated: false,
      conversion,
      error: null,
    };
    const query: TotalsQuery = {
      typeId: 'invoice',
      measures: [{ fn: 'sum', field: 'amount' }],
      convert: { currency: 'EUR' },
    };
    const useTotalsOf = vi.fn<BlockRuntime['useTotals']>(() => totals);
    const runtime: BlockRuntime = { ...fakeRuntime(['core']), useTotals: useTotalsOf };
    expect(render(runtime, () => useTotals(query))[0]?.conversion).toEqual(conversion);
    expect(useTotalsOf).toHaveBeenCalledWith(query);
  });
});
