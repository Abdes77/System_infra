// The money data of the runtime (docs/design/part-14.md 4.4 "Runtime"): the context is asked when
// a block first calls `useMoney` and not before, the rates only with `rates: true` and the feature
// `money.currencies`, a `money.*` change invalidates both, and `useTotals` sends `convert` only
// with the feature.
import { hasMoneyRates, type MoneyState, useMoney, useTotals } from '@erp/blocks';
import { act, type ReactNode, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { moneyContextKey, moneyRatesKey } from '../../src/data/keys.ts';
import { invalidateMoney, type RuntimeApi } from '../../src/index.ts';
import {
  type Fn,
  fakeApi,
  flush,
  type Mounted,
  meOf,
  mountRuntime,
  seen,
  tick,
} from '../data/helpers.tsx';

let mounted: Mounted | undefined;
beforeEach(() => vi.useFakeTimers());
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  vi.useRealTimers();
});

const CONTEXT = {
  entities: [],
  defaultEntityId: null,
  baseCurrency: 'EUR',
  currencies: ['EUR', 'USD'],
};
const TABLE = {
  base: 'EUR',
  day: '2026-12-18',
  rateType: 'spot',
  rates: { USD: { rate: '0.9', day: '2026-12-09', source: 'ecb' as const, stale: true } },
  missing: [],
};

function withMoney(features: string[]) {
  const fake = fakeApi();
  fake.me.mockResolvedValue({ ...meOf(), features });
  const context = vi.fn(async () => CONTEXT);
  const table = vi.fn(async (_input?: unknown) => TABLE);
  const api = { ...fake.api, money: { context, rates: { table } } } as unknown as RuntimeApi;
  return { fake, api, context, table };
}

/** The first argument of the first call of the fake `records.totals`. */
const sentTotals = (totals: unknown): unknown => (totals as Fn).mock.calls[0]?.[0];

let money: MoneyState | undefined;
function MoneyProbe({ rates = false }: { rates?: boolean }) {
  money = useMoney({ rates });
  return null;
}
function Toggle({ show }: { show: boolean }) {
  return show ? <MoneyProbe /> : null;
}
const mount = (api: RuntimeApi, node: ReactNode) => mountRuntime(api, node);

describe('money.context', () => {
  it('is not asked by the runtime itself, only once a block calls useMoney', async () => {
    const { api, context, table } = withMoney(['core', 'money.currencies']);
    mounted = await mount(api, <Toggle show={false} />);
    expect(context).not.toHaveBeenCalled();
    expect(table).not.toHaveBeenCalled();
    expect(mounted.client.getQueryData(moneyContextKey('t1'))).toBeUndefined();
  });

  it('is asked once on first use, shared by every caller, and mapped onto the state', async () => {
    const { api, context, table } = withMoney(['core']);
    function Two() {
      useMoney();
      return <MoneyProbe />;
    }
    mounted = await mount(api, <Two />);
    expect(context).toHaveBeenCalledTimes(1);
    expect(table).not.toHaveBeenCalled();
    expect(money).toEqual({ status: 'ready', context: CONTEXT, rates: null });
  });

  it('answers error with no context when the call fails', async () => {
    const { api, context } = withMoney(['core']);
    context.mockRejectedValue(new Error('down'));
    mounted = await mount(api, <MoneyProbe />);
    expect(money?.status).toBe('error');
    expect(money?.context).toBeNull();
  });

  it('stays fresh for five minutes', async () => {
    const { api, context } = withMoney(['core']);
    mounted = await mount(api, <MoneyProbe />);
    const { client } = mounted;
    expect(client.getQueryState(moneyContextKey('t1'))?.dataUpdatedAt).toBeGreaterThan(0);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4 * 60_000);
    });
    expect(context).toHaveBeenCalledTimes(1);
  });

  it('is not asked again by a later caller within five minutes, and is after them', async () => {
    const { api, context } = withMoney(['core']);
    mounted = await mount(api, <Later />);
    expect(context).toHaveBeenCalledTimes(1);
    await tick(4 * 60_000);
    await act(async () => addCaller());
    await flush();
    expect(context).toHaveBeenCalledTimes(1);
    await act(async () => dropCaller());
    await tick(2 * 60_000);
    await act(async () => addCaller());
    await flush();
    expect(context).toHaveBeenCalledTimes(2);
  });
});

let addCaller: () => void = () => {};
let dropCaller: () => void = () => {};
/** One block that reads money (with rates) from the start, and a second one mounted on demand. */
function Later() {
  const [second, setSecond] = useState(false);
  addCaller = () => setSecond(true);
  dropCaller = () => setSecond(false);
  return (
    <>
      <MoneyProbe rates />
      {second ? <MoneyProbe rates /> : null}
    </>
  );
}

describe('money.rates.table', () => {
  it('is asked only with rates: true and the feature money.currencies', async () => {
    const without = withMoney(['core']);
    mounted = await mount(without.api, <MoneyProbe rates />);
    expect(without.table).not.toHaveBeenCalled();
    expect(money?.rates).toBeNull();
    await mounted.unmount();

    const noOption = withMoney(['core', 'money.currencies']);
    mounted = await mount(noOption.api, <MoneyProbe />);
    expect(noOption.table).not.toHaveBeenCalled();
    await mounted.unmount();

    const both = withMoney(['core', 'money.currencies']);
    mounted = await mount(both.api, <MoneyProbe rates />);
    expect(both.table).toHaveBeenCalledTimes(1);
    expect(money).toEqual({
      status: 'ready',
      context: CONTEXT,
      rates: {
        base: 'EUR',
        day: '2026-12-18',
        // The day of the rate itself, not the table's.
        rates: { USD: { rate: '0.9', stale: true, day: '2026-12-09' } },
      },
    });
  });

  it('stays fresh for one hour for a later caller, and is asked again after it', async () => {
    const { api, table } = withMoney(['core', 'money.currencies']);
    mounted = await mount(api, <Later />);
    expect(table).toHaveBeenCalledTimes(1);
    await tick(59 * 60_000);
    await act(async () => addCaller());
    await flush();
    expect(table).toHaveBeenCalledTimes(1);
    await act(async () => dropCaller());
    await tick(2 * 60_000);
    await act(async () => addCaller());
    await flush();
    expect(table).toHaveBeenCalledTimes(2);
  });
});

describe('hasMoneyRates', () => {
  let has: boolean | undefined;
  function HasProbe() {
    has = hasMoneyRates();
    return null;
  }

  it.each([
    { features: ['core'], expected: false },
    { features: ['core', 'money.entities'], expected: false },
    { features: ['core', 'money.currencies'], expected: true },
  ])('is $expected with the features $features and asks nothing', async (c) => {
    const { api, context, table } = withMoney(c.features);
    has = undefined;
    mounted = await mount(api, <HasProbe />);
    expect(has).toBe(c.expected);
    expect(context).not.toHaveBeenCalled();
    expect(table).not.toHaveBeenCalled();
  });
});

describe('a money.* change', () => {
  it('invalidates both queries when a mutation named money succeeds', async () => {
    const { api, context, table } = withMoney(['core', 'money.currencies']);
    mounted = await mount(api, <MoneyProbe rates />);
    const { client } = mounted;
    expect([context.mock.calls.length, table.mock.calls.length]).toEqual([1, 1]);
    const other = client.getMutationCache().build(client, {
      mutationKey: ['records', 'create'],
      mutationFn: async () => 1,
    });
    await act(async () => {
      await other.execute(undefined);
    });
    await flush();
    expect([context.mock.calls.length, table.mock.calls.length]).toEqual([1, 1]);

    const change = client.getMutationCache().build(client, {
      mutationKey: ['money', 'rates', 'set'],
      mutationFn: async () => 1,
    });
    await act(async () => {
      await change.execute(undefined);
    });
    await flush();
    expect([context.mock.calls.length, table.mock.calls.length]).toEqual([2, 2]);
  });

  it('invalidateMoney reads both queries again', async () => {
    const { api } = withMoney(['core', 'money.currencies']);
    mounted = await mount(api, <MoneyProbe rates />);
    const { client } = mounted;
    expect(client.getQueryState(moneyContextKey('t1'))?.isInvalidated).toBe(false);
    await act(async () => invalidateMoney(client, 't1'));
    await flush();
    // Both are read again at once: the probe still observes them.
    expect(client.getQueryState(moneyRatesKey('t1'))?.dataUpdateCount).toBe(2);
    expect(client.getQueryState(moneyContextKey('t1'))?.dataUpdateCount).toBe(2);
  });
});

describe('useTotals with convert', () => {
  function TotalsConvert() {
    seen.totals = useTotals({
      typeId: 'task',
      measures: [{ fn: 'count' }],
      convert: { currency: 'EUR' },
    });
    return null;
  }

  it('drops convert without the feature and sends it with the feature', async () => {
    const without = withMoney(['core']);
    mounted = await mount(without.api, <TotalsConvert />);
    expect(without.fake.totals).toHaveBeenCalledTimes(1);
    expect(sentTotals(without.fake.totals)).not.toHaveProperty('convert');
    await mounted.unmount();

    const conversion = {
      currency: 'EUR',
      day: '2026-12-18',
      rateType: 'spot',
      rates: {},
      missing: [],
    };
    const withFeature = withMoney(['core', 'money.currencies']);
    (withFeature.fake.totals as Fn).mockResolvedValue({
      groups: [{ key: null, values: [3] }],
      truncated: false,
      conversion,
    });
    mounted = await mount(withFeature.api, <TotalsConvert />);
    expect(sentTotals(withFeature.fake.totals)).toMatchObject({
      convert: { currency: 'EUR' },
    });
    expect(seen.totals?.conversion).toEqual(conversion);
  });

  it('keeps a total without convert on the key and call it had', async () => {
    const { api, fake } = withMoney(['core', 'money.currencies']);
    function Plain() {
      useTotals({ typeId: 'task', measures: [{ fn: 'count' }] });
      return null;
    }
    mounted = await mount(api, <Plain />);
    expect(sentTotals(fake.totals)).not.toHaveProperty('convert');
    expect(
      mounted.client
        .getQueryCache()
        .getAll()
        .some((q) => q.queryKey[3] === 'totals' && 'convert' in (q.queryKey[4] as object)),
    ).toBe(false);
  });
});
