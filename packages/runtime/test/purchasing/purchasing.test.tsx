// `BlockRuntime.purchasing` (docs/design/part-17.md 4.5): when it is there, what the read and each
// change send, one command per intent, how a refusal reaches the caller, and what is read again.
import type { schemas } from '@erp/api-contract';
import {
  type OrderCalculation,
  type PurchasingRuntime,
  useAction,
  usePurchasing,
  useRecord,
  useRecords,
} from '@erp/blocks';
import { act, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { calculationKey, orderCalculationKey, recordKey } from '../../src/data/keys.ts';
import type { RuntimeApi } from '../../src/index.ts';
import {
  deferred,
  FakeApiError,
  type Fn,
  fakeApi,
  flush,
  type Mounted,
  meOf,
  mountRuntime,
  row,
  tick,
} from '../data/helpers.tsx';

// The types of `@erp/blocks` are those of the contract, both ways: `pnpm typecheck` fails on a
// drift. The command id is the runtime's own.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Sends<
  K extends Exclude<keyof PurchasingRuntime, 'useOrderCalculation'>,
  Input extends { commandId: string },
> = Same<Parameters<PurchasingRuntime[K]>[0], Omit<Input, 'commandId'>>;
const MATCHES: [
  Same<OrderCalculation, schemas.PurchasingOrdersCalculateOutput>,
  Sends<'placeOrder', schemas.PurchasingOrdersPlaceInput>,
  Sends<'closeOrder', schemas.PurchasingOrdersCloseInput>,
  Sends<'cancelOrder', schemas.PurchasingOrdersCancelInput>,
  Sends<'receiptFromOrder', schemas.PurchasingReceiptsFromOrderInput>,
  Sends<'postReceipt', schemas.PurchasingReceiptsPostInput>,
  Sends<'reverseReceipt', schemas.PurchasingReceiptsReverseInput>,
] = [true, true, true, true, true, true, true];

const SEK = (amount: number) => ({ amount, currency: 'SEK' });
const CALCULATION: OrderCalculation = {
  lines: [{ id: 'l1', net: SEK(60_000), issue: null }],
  netTotal: SEK(60_000),
  issues: [],
};
/** The lines a screen shows of a receipt; the quantity is text, as the contract takes it. */
const SHOWN = [
  { id: 'r1', orderLineId: 'l1', quantity: '4' },
  { id: 'r2', orderLineId: 'l2', quantity: '1.5' },
];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ALL = ['core', 'purchasing.orders'];

let mounted: Mounted | undefined;
beforeEach(() => vi.useFakeTimers());
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  vi.useRealTimers();
});

function withPurchasing(features: string[] = ALL) {
  const fake = fakeApi([row('po', { title: 'Order' })]);
  fake.me.mockResolvedValue({ ...meOf(), features });
  // biome-ignore lint/suspicious/noExplicitAny: a fake is loosely typed
  const answers = (value: unknown): Fn => vi.fn(async (_input?: any) => value);
  const calls = {
    calculate: answers(CALCULATION),
    place: answers(row('po', {}, 2)),
    close: answers(row('po', {}, 3)),
    cancel: answers(row('po', {}, 4)),
    fromOrder: answers({ id: 'gr' }),
    post: answers(row('gr', {}, 2)),
    reverse: answers(row('gr', {}, 3)),
  };
  const purchasing = {
    orders: {
      calculate: calls.calculate,
      place: calls.place,
      close: calls.close,
      cancel: calls.cancel,
    },
    receipts: { fromOrder: calls.fromOrder, post: calls.post, reverse: calls.reverse },
  };
  const api = { ...fake.api, purchasing } as unknown as RuntimeApi;
  return { fake, api, calls };
}

let member: PurchasingRuntime | null | undefined;
let change: ReturnType<typeof useAction> | undefined;
function Probe({ children }: { children?: ReactNode }) {
  member = usePurchasing();
  change = useAction();
  return children;
}
const purchasing = (): PurchasingRuntime => {
  if (!member) throw new Error('the runtime offers no purchasing');
  return member;
};

/** What the read gave last. */
let read: ReturnType<PurchasingRuntime['useOrderCalculation']>;
function Figures({ id = 'po' }: { id?: string | null }) {
  read = (usePurchasing() as PurchasingRuntime).useOrderCalculation(id);
  return null;
}
/** The record of the order and a list of its type, on screen beside the figures. */
function Row() {
  useRecord('task', 'po');
  useRecords({ typeId: 'task' });
  return null;
}
const counts = (calls: Record<string, Fn>) =>
  Object.fromEntries(Object.entries(calls).map(([name, call]) => [name, call.mock.calls.length]));
const sent = (call: Fn) => call.mock.calls.map(([input]) => input);
const ids = (call: Fn) => sent(call).map((input) => (input as { commandId: string }).commandId);

/** Lets the call and its repeats run to the end. */
async function settle<T>(run: () => Promise<T>): Promise<{ value?: T; error?: unknown }> {
  let result: { value?: T; error?: unknown } = {};
  await act(async () => {
    void run().then(
      (value) => {
        result = { value };
      },
      (error: unknown) => {
        result = { error };
      },
    );
    await vi.advanceTimersByTimeAsync(5_000);
  });
  await flush();
  return result;
}

/** Each change with an input, the call it makes and what it answers. */
const CHANGES = [
  {
    name: 'placeOrder',
    call: 'place',
    input: { id: 'po', expectedVersion: 1, expectedTotal: SEK(60_000) },
    answer: { id: 'po', version: 2 },
    run: () =>
      purchasing().placeOrder({ id: 'po', expectedVersion: 1, expectedTotal: SEK(60_000) }),
  },
  {
    name: 'closeOrder',
    call: 'close',
    input: { id: 'po', lineIds: ['l1'] },
    answer: { id: 'po', version: 3 },
    run: () => purchasing().closeOrder({ id: 'po', lineIds: ['l1'] }),
  },
  {
    name: 'cancelOrder',
    call: 'cancel',
    input: { id: 'po' },
    answer: { id: 'po', version: 4 },
    run: () => purchasing().cancelOrder({ id: 'po' }),
  },
  {
    name: 'receiptFromOrder',
    call: 'fromOrder',
    input: { orderId: 'po' },
    answer: { id: 'gr' },
    run: () => purchasing().receiptFromOrder({ orderId: 'po' }),
  },
  {
    name: 'postReceipt',
    call: 'post',
    input: { id: 'gr', expectedVersion: 1, expectedLines: SHOWN, exchangeRate: '11.5' },
    answer: { id: 'gr', version: 2 },
    run: () =>
      purchasing().postReceipt({
        id: 'gr',
        expectedVersion: 1,
        expectedLines: SHOWN,
        exchangeRate: '11.5',
      }),
  },
  {
    name: 'reverseReceipt',
    call: 'reverse',
    input: { id: 'gr' },
    answer: { id: 'gr', version: 3 },
    run: () => purchasing().reverseReceipt({ id: 'gr' }),
  },
] as const;

describe('the member', () => {
  it('has the types of the contract', () => {
    expect(MATCHES).toEqual([true, true, true, true, true, true, true]);
  });

  it('is there with the feature and the client, and asks nothing by itself', async () => {
    const { api, calls } = withPurchasing();
    mounted = await mountRuntime(api, <Probe />);
    expect(Object.keys(purchasing()).sort()).toEqual(
      ['useOrderCalculation', ...CHANGES.map(({ name }) => name)].sort(),
    );
    expect(Object.values(counts(calls))).toEqual(Object.values(calls).map(() => 0));
  });

  it('is absent without the feature, and without the client', async () => {
    mounted = await mountRuntime(withPurchasing(['core', 'invoicing.core']).api, <Probe />);
    expect(member).toBeNull();
    await mounted.unmount();
    const fake = fakeApi();
    fake.me.mockResolvedValue({ ...meOf(), features: ALL });
    mounted = await mountRuntime(fake.api, <Probe />);
    expect(member).toBeNull();
  });

  it('stays the same object over renders, so that no effect of a block runs again', async () => {
    const { api } = withPurchasing();
    mounted = await mountRuntime(api, <Probe />);
    const first = member;
    // `me.get` is read again meanwhile.
    await tick(65_000);
    expect(member).toBe(first);
  });
});

describe('the figures of an order', () => {
  it('are asked by its id and given as they came', async () => {
    const { api, calls } = withPurchasing();
    mounted = await mountRuntime(api, <Figures />);
    expect(sent(calls.calculate)).toEqual([{ id: 'po' }]);
    expect(read).toMatchObject({ status: 'success', error: null, calculation: CALCULATION });
  });

  it('are asked again on demand, and every half minute, for a line saved by somebody else', async () => {
    const { api, calls } = withPurchasing();
    mounted = await mountRuntime(api, <Figures />);
    await act(async () => read.refetch());
    await flush();
    expect(calls.calculate).toHaveBeenCalledTimes(2);
    const later = { ...CALCULATION, netTotal: SEK(1) };
    calls.calculate.mockResolvedValue(later);
    await tick(35_000);
    expect(read.calculation).toEqual(later);
  });

  it('ask nothing for a null id', async () => {
    const { api, calls } = withPurchasing();
    mounted = await mountRuntime(api, <Figures id={null} />);
    await act(async () => read.refetch());
    expect(calls.calculate).not.toHaveBeenCalled();
    expect(read).toMatchObject({ status: 'success', error: null, calculation: null });
  });

  it.each([
    ['FORBIDDEN', undefined, {}],
    ['NOT_FOUND', { reason: 'purchasing_not_installed' }, { reason: 'purchasing_not_installed' }],
  ])('give the error of a refusal: %s', async (code, data, more) => {
    const { api, calls } = withPurchasing();
    calls.calculate.mockRejectedValue(new FakeApiError(code, data));
    mounted = await mountRuntime(api, <Figures />);
    expect(read).toMatchObject({ status: 'error', calculation: null, error: { code, ...more } });
  });

  it('are kept under the tenant and away from the records, which the device copy stores', async () => {
    const { api } = withPurchasing();
    mounted = await mountRuntime(api, <Figures />);
    const keys = mounted.client
      .getQueryCache()
      .getAll()
      .map((query) => query.queryKey)
      .filter((key) => key[0] !== 'me');
    expect(keys).toEqual([['purchasing', 't1', 'calculation', 'po']]);
  });
});

describe('the changes', () => {
  it.each(CHANGES)(
    '$name sends its input with a command id and answers the result',
    async ({ call, input, answer, run }) => {
      const { api, calls } = withPurchasing();
      mounted = await mountRuntime(api, <Probe />);
      expect((await settle<unknown>(run)).value).toMatchObject(answer);
      expect(sent(calls[call])).toEqual([{ ...input, commandId: expect.stringMatching(UUID) }]);
      const others = { ...counts(calls), [call]: 0 };
      expect(Object.values(others)).toEqual(Object.values(calls).map(() => 0));
    },
  );

  it.each(CHANGES)(
    '$name: a call without an answer is repeated as the same command; done, the next is a new one',
    async ({ call, run }) => {
      const { api, calls } = withPurchasing();
      mounted = await mountRuntime(api, <Probe />);
      calls[call].mockRejectedValueOnce(new TypeError('Failed to fetch'));
      expect((await settle<unknown>(run)).error).toBeUndefined();
      expect(ids(calls[call])).toHaveLength(2);
      expect(new Set(ids(calls[call])).size).toBe(1);
      await settle<unknown>(run);
      expect(ids(calls[call])).toHaveLength(3);
      expect(new Set(ids(calls[call])).size).toBe(2);
    },
  );

  it('send the same command when the person asks again after no answer; another input is another', async () => {
    const { api, calls } = withPurchasing();
    mounted = await mountRuntime(api, <Probe />);
    calls.post.mockRejectedValue(new TypeError('Failed to fetch'));
    const post = (input: { id: string; expectedVersion: number }) =>
      settle(() => purchasing().postReceipt(input));
    expect((await post({ id: 'gr', expectedVersion: 1 })).error).toMatchObject({ code: 'UNKNOWN' });
    calls.post.mockResolvedValue(row('gr', {}, 2));
    // The same receipt, whatever the order of its members.
    expect((await post({ expectedVersion: 1, id: 'gr' })).error).toBeUndefined();
    expect(new Set(ids(calls.post)).size).toBe(1);
    await post({ id: 'other', expectedVersion: 1 });
    expect(new Set(ids(calls.post)).size).toBe(2);
    // Two changes of one document are two commands, though their input is the same.
    await settle(() => purchasing().closeOrder({ id: 'po' }));
    await settle(() => purchasing().cancelOrder({ id: 'po' }));
    expect(ids(calls.close)).not.toEqual(ids(calls.cancel));
  });

  it('a receipt refused because other lines stand there now is not posted again by itself', async () => {
    const { api, calls } = withPurchasing();
    mounted = await mountRuntime(api, <Probe />);
    const post = (expectedLines: typeof SHOWN) =>
      settle(() => purchasing().postReceipt({ id: 'gr', expectedVersion: 1, expectedLines }));
    calls.post.mockRejectedValueOnce(new FakeApiError('CONFLICT', { reason: 'stale_version' }));
    const refused = await post(SHOWN);
    expect(refused.error).toMatchObject({ code: 'CONFLICT', reason: 'stale_version' });
    expect(calls.post).toHaveBeenCalledTimes(1);
    // The version is the same, for a line does not raise it; other lines are another command,
    // also where only the goods of one are others.
    const now = SHOWN.map((line) => (line.id === 'r2' ? { ...line, orderLineId: 'l3' } : line));
    expect((await post(now)).error).toBeUndefined();
    expect(
      sent(calls.post).map((input) => (input as { expectedLines: unknown }).expectedLines),
    ).toEqual([SHOWN, now]);
    expect(new Set(ids(calls.post)).size).toBe(2);
  });

  it('are one ask when pressed twice, so no second answer can be lost', async () => {
    const { api, calls } = withPurchasing();
    mounted = await mountRuntime(api, <Probe />);
    const receive = () => purchasing().receiptFromOrder({ orderId: 'po' });
    const both = await settle(() => Promise.all([receive(), receive()]));
    expect(both.value).toEqual([{ id: 'gr' }, { id: 'gr' }]);
    expect(calls.fromOrder).toHaveBeenCalledTimes(1);
  });

  it('reject with every issue of a refusal, with what is available, and without a repeat', async () => {
    const { api, calls } = withPurchasing();
    mounted = await mountRuntime(api, <Probe />);
    const issues = [
      { path: 'lines.l1.quantity', code: 'over_receipt', available: '4.5' },
      { path: 'receipt_date', code: 'receipt_date_required' },
    ];
    calls.post.mockRejectedValue(new FakeApiError('VALIDATION', { issues }));
    const refused = await settle(() => purchasing().postReceipt({ id: 'gr', expectedVersion: 1 }));
    expect(refused.error).toMatchObject({ code: 'VALIDATION', issues });
    expect(calls.post).toHaveBeenCalledTimes(1);
    calls.place.mockRejectedValue(new FakeApiError('CONFLICT', { reason: 'stale_version' }));
    const stale = await settle(() => purchasing().placeOrder({ id: 'po', expectedVersion: 1 }));
    expect(stale.error).toMatchObject({ code: 'CONFLICT', reason: 'stale_version' });
    expect(calls.place).toHaveBeenCalledTimes(1);
  });
});

describe('another user, and a refusal', () => {
  it('a change is given up once somebody else is signed in: not sent, and its answer not given', async () => {
    const { api, calls, fake } = withPurchasing();
    mounted = await mountRuntime(
      api,
      <Probe>
        <Figures />
      </Probe>,
    );
    const mine = purchasing();
    const late = deferred<{ id: string }>();
    calls.fromOrder.mockReturnValueOnce(late.promise);
    const made = vi.fn();
    const closed = vi.fn();
    void mine.receiptFromOrder({ orderId: 'po' }).then(made, made);
    await flush();
    expect(calls.fromOrder).toHaveBeenCalledTimes(1);
    fake.me.mockResolvedValue({ ...meOf({ user: 'u2' }), features: ALL });
    await tick(35_000);
    const before = counts(calls);
    late.resolve({ id: 'gr' });
    void mine.closeOrder({ id: 'po' }).then(closed, closed);
    await flush();
    const givenUp = expect.objectContaining({ code: 'UNAUTHENTICATED' });
    expect(made.mock.calls).toEqual([[givenUp]]);
    expect(closed.mock.calls).toEqual([[givenUp]]);
    // Nor is anything of the new user read again for it.
    expect(counts(calls)).toEqual(before);
  });

  it.each([
    ['the record', <Row key="row" />, recordKey('t1', 'task', 'po')],
    ['the figures', <Figures key="figures" />, orderCalculationKey('t1', 'po')],
  ])(
    'a refusal of %s takes along the figures of that order, and of no other',
    async (_name, node, key) => {
      const { api, calls, fake } = withPurchasing();
      mounted = await mountRuntime(api, node);
      const { client } = mounted;
      const kept = [orderCalculationKey('t1', 'other'), calculationKey('t1', 'invoice')];
      for (const one of [orderCalculationKey('t1', 'po'), ...kept]) {
        client.setQueryData(one, { read: 'before' });
      }
      fake.get.mockRejectedValue(new FakeApiError('FORBIDDEN'));
      calls.calculate.mockRejectedValue(new FakeApiError('FORBIDDEN'));
      await act(async () => void client.refetchQueries({ queryKey: key }));
      await flush();
      expect(client.getQueryData(orderCalculationKey('t1', 'po'))).toBeUndefined();
      for (const one of kept) expect(client.getQueryData(one), String(one)).toBeDefined();
    },
  );
});

describe('what is read again', () => {
  const screen = (
    <Probe>
      <Figures />
      <Row />
    </Probe>
  );
  const reads = ({ calls, fake }: ReturnType<typeof withPurchasing>) =>
    [calls.calculate, fake.get, fake.list].map((call) => call.mock.calls.length);

  // The record on screen is of another type than the one changed: a receipt moves its order.
  it.each(CHANGES)('after $name: the figures, the record and its list', async ({ run }) => {
    const made = withPurchasing();
    mounted = await mountRuntime(made.api, screen);
    expect(reads(made)).toEqual([1, 1, 1]);
    await settle<unknown>(run);
    expect(reads(made)).toEqual([2, 2, 2]);
  });

  it.each(CHANGES)(
    'after a failed $name too, as it may have been carried out',
    async ({ call, run }) => {
      const made = withPurchasing();
      mounted = await mountRuntime(made.api, screen);
      made.calls[call].mockRejectedValue(new FakeApiError('CONFLICT', { reason: 'stale_version' }));
      expect((await settle<unknown>(run)).error).toMatchObject({ code: 'CONFLICT' });
      expect(reads(made)).toEqual([2, 2, 2]);
    },
  );

  it('after an own change of a record: the figures, which are made of records', async () => {
    const made = withPurchasing();
    mounted = await mountRuntime(made.api, screen);
    await settle(async () => change?.updateRecord('task', 'line', 1, { quantity: 2 }));
    expect(made.calls.calculate).toHaveBeenCalledTimes(2);
  });
});
