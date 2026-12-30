// `BlockRuntime.invoicing` (docs/design/part-15.md 4.6): when it is there, what each read and call
// sends, one command per intent, what is read again after a change, and a text in the catalog for
// every code the server can answer.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { schemas } from '@erp/api-contract';
import {
  type InvoicingCalculation,
  type InvoicingPayment,
  type InvoicingRuntime,
  type InvoicingSettingsInfo,
  type InvoicingTaxCode,
  type InvoicingWaiting,
  useAction,
  useInvoicing,
  useRecord,
  useRecords,
} from '@erp/blocks';
import { act, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InvoicingApi } from '../../src/data/invoicing.ts';
import { calculationKey, paymentsKey, recordKey, taxCodesKey } from '../../src/data/keys.ts';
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

// The types of `@erp/blocks` are those of the contract, both ways: `pnpm typecheck` fails on a drift.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const MATCHES: [
  Same<InvoicingCalculation, schemas.InvoicingCalculationJson>,
  Same<InvoicingPayment, schemas.InvoicingPaymentJson>,
  Same<InvoicingSettingsInfo, schemas.InvoicingSettingsJson>,
  Same<InvoicingTaxCode, schemas.TaxCodesList['codes'][number]>,
  Same<InvoicingWaiting, schemas.InvoicingWaitingJson>,
  // What a posting answers, both forms: a cast in the runtime would hide a third.
  Same<
    Awaited<ReturnType<InvoicingRuntime['post']>>,
    Awaited<ReturnType<InvoicingApi['documents']['post']>>
  >,
] = [true, true, true, true, true, true];

const CALCULATION: InvoicingCalculation = {
  currency: 'SEK',
  taxPoint: '2026-06-01',
  lines: [],
  breakdown: [],
  netTotal: null,
  taxTotal: null,
  total: null,
  issues: [{ path: 'lines', code: 'no_lines' }],
};
const QUOTE: InvoicingCalculation = {
  ...CALCULATION,
  taxPending: false,
  jurisdictions: [],
  currency: 'USD',
  netTotal: 10_000,
  taxTotal: 725,
  total: 10_725,
  issues: [],
};
const PAYMENT: InvoicingPayment = {
  id: 'p1',
  documentId: 'inv',
  paidOn: '2026-06-20',
  amount: { amount: 100, currency: 'SEK' },
  method: 'bank',
  reference: '',
  note: '',
  voidedAt: null,
  voidReason: null,
  createdAt: '2026-06-20T10:00:00.000Z',
  createdBy: 'u1',
};
const SETTINGS: InvoicingSettingsInfo = {
  legalEntityId: 'e1',
  paymentTermsDays: 30,
  accounts: [],
  ocr: false,
  peppolId: '',
  printPageId: null,
  emailPageId: null,
  footer: {},
  version: 0,
  updatedAt: null,
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ALL = ['core', 'invoicing.core', 'finance.tax'];

let mounted: Mounted | undefined;
beforeEach(() => vi.useFakeTimers());
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  vi.useRealTimers();
});

function withInvoicing(features: string[] = ALL) {
  const fake = fakeApi([row('inv', { title: 'Invoice' })]);
  fake.me.mockResolvedValue({ ...meOf(), features });
  // biome-ignore lint/suspicious/noExplicitAny: a fake is loosely typed
  const answers = (value: unknown): Fn => vi.fn(async (_input?: any) => value);
  const calls = {
    calculate: answers(CALCULATION),
    quote: answers(QUOTE),
    post: answers(row('inv', {}, 2)),
    credit: answers({ id: 'note' }),
    list: answers({ payments: [PAYMENT] }),
    record: answers(PAYMENT),
    void: answers({ ...PAYMENT, voidedAt: '2026-06-21T10:00:00.000Z', voidReason: 'x' }),
    settings: answers(SETTINGS),
    codes: answers({ packId: 'se', packVersion: '1', day: '2026-06-01', codes: [] }),
  };
  const invoicing = {
    documents: {
      calculate: calls.calculate,
      quote: calls.quote,
      post: calls.post,
      credit: calls.credit,
    },
    payments: { list: calls.list, record: calls.record, void: calls.void },
    settings: { get: calls.settings },
  };
  const finance = { tax: { codes: { list: calls.codes } } };
  const api = { ...fake.api, invoicing, finance } as unknown as RuntimeApi;
  return { fake, api, calls };
}

let member: InvoicingRuntime | null | undefined;
let change: ReturnType<typeof useAction> | undefined;
function Probe({ children }: { children?: ReactNode }) {
  member = useInvoicing();
  change = useAction();
  return children;
}
const invoicing = (): InvoicingRuntime => {
  if (!member) throw new Error('the runtime offers no invoices');
  return member;
};

/** Everything the reads gave last. */
let reads: {
  calculation: ReturnType<InvoicingRuntime['useCalculation']>;
  payments: ReturnType<InvoicingRuntime['usePayments']>;
  codes: ReturnType<InvoicingRuntime['useTaxCodes']>;
  settings: ReturnType<InvoicingRuntime['useSettings']>;
};
function Reads({ id = 'inv', entity = 'e1', day }: ReadIds) {
  const use = useInvoicing() as InvoicingRuntime;
  reads = {
    calculation: use.useCalculation(id),
    payments: use.usePayments(id),
    codes: use.useTaxCodes(entity, day),
    settings: use.useSettings(entity),
  };
  return null;
}
interface ReadIds {
  id?: string | null;
  entity?: string | null;
  day?: string;
}
/** The record of the invoice and a list of its type, on screen beside the reads. */
function Row() {
  useRecord('task', 'inv');
  useRecords({ typeId: 'task' });
  return null;
}
const counts = (calls: Record<string, Fn>) =>
  Object.fromEntries(Object.entries(calls).map(([name, call]) => [name, call.mock.calls.length]));
const sent = (call: Fn) => call.mock.calls.map(([input]) => input);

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

describe('the member', () => {
  it('has the types of the contract', () => {
    expect(MATCHES).toEqual(Array(6).fill(true));
  });

  it('is there with the feature and the client, and asks nothing by itself', async () => {
    const { api, calls } = withInvoicing();
    mounted = await mountRuntime(api, <Probe />);
    expect(member).not.toBeNull();
    expect(Object.values(counts(calls))).toEqual(Object.values(calls).map(() => 0));
  });

  it('is absent without the feature, and without the client', async () => {
    mounted = await mountRuntime(withInvoicing(['core', 'finance.tax']).api, <Probe />);
    expect(member).toBeNull();
    await mounted.unmount();
    const fake = fakeApi();
    fake.me.mockResolvedValue({ ...meOf(), features: ALL });
    mounted = await mountRuntime(fake.api, <Probe />);
    expect(member).toBeNull();
  });

  it('stays the same object over renders, so that no effect of a block runs again', async () => {
    const { api } = withInvoicing();
    mounted = await mountRuntime(api, <Probe />);
    const first = member;
    // `me.get` is read again meanwhile.
    await tick(65_000);
    expect(member).toBe(first);
  });
});

describe('the reads', () => {
  it('send their ids and give what came', async () => {
    const { api, calls } = withInvoicing();
    mounted = await mountRuntime(api, <Reads day="2026-06-01" />);
    expect(sent(calls.calculate)).toEqual([{ id: 'inv' }]);
    expect(sent(calls.list)).toEqual([{ documentId: 'inv' }]);
    expect(sent(calls.codes)).toEqual([{ legalEntityId: 'e1', day: '2026-06-01' }]);
    expect(sent(calls.settings)).toEqual([{ legalEntityId: 'e1' }]);
    const ready = { status: 'success', error: null };
    expect(reads.calculation).toMatchObject({ ...ready, calculation: CALCULATION });
    expect(reads.payments).toMatchObject({ ...ready, payments: [PAYMENT] });
    expect(reads.codes).toMatchObject({ ...ready, codes: [] });
    expect(reads.settings).toMatchObject({ ...ready, settings: SETTINGS });
  });

  it('ask nothing for a null id, and leave out a day that is not given', async () => {
    const { api, calls } = withInvoicing();
    mounted = await mountRuntime(api, <Reads id={null} entity={null} />);
    expect(Object.values(counts(calls)).every((n) => n === 0)).toBe(true);
    expect(reads.calculation).toMatchObject({ status: 'success', calculation: null, error: null });
    expect(reads.payments).toMatchObject({ status: 'success', payments: [] });
    await mounted.unmount();
    mounted = await mountRuntime(api, <Reads />);
    expect(sent(calls.codes)).toEqual([{ legalEntityId: 'e1' }]);
  });

  it('give no tax codes, and ask for none, without finance.tax', async () => {
    const { api, calls } = withInvoicing(['core', 'invoicing.core']);
    mounted = await mountRuntime(api, <Reads />);
    expect(calls.codes).not.toHaveBeenCalled();
    expect(reads.codes).toMatchObject({ status: 'success', codes: [], error: null });
    expect(reads.settings.settings).toEqual(SETTINGS);
  });

  it('give the error of a refusal', async () => {
    const { api, calls } = withInvoicing();
    calls.calculate.mockRejectedValue(new FakeApiError('FORBIDDEN'));
    mounted = await mountRuntime(api, <Reads />);
    expect(reads.calculation).toMatchObject({
      status: 'error',
      calculation: null,
      error: { code: 'FORBIDDEN' },
    });
  });

  it('give no payments to who may pay but not see the paid amount; they can still pay', async () => {
    const { api, calls } = withInvoicing();
    calls.list.mockRejectedValue(new FakeApiError('FORBIDDEN'));
    mounted = await mountRuntime(
      api,
      <Probe>
        <Reads />
      </Probe>,
    );
    const hidden = { status: 'error', payments: [], error: { code: 'FORBIDDEN' } };
    expect(reads.payments).toMatchObject(hidden);
    const pay = {
      documentId: 'inv',
      paidOn: '2026-06-20',
      amount: { amount: 100, currency: 'SEK' },
      method: 'bank' as const,
    };
    expect((await settle(() => invoicing().recordPayment(pay))).value).toEqual(PAYMENT);
    expect(reads.payments).toMatchObject(hidden);
    // The figures are another right: that refusal leaves them on screen.
    expect(reads.calculation).toMatchObject({ status: 'success', calculation: CALCULATION });
  });

  it('are kept under the tenant and away from the records, which the device copy stores', async () => {
    const { api } = withInvoicing();
    mounted = await mountRuntime(api, <Reads />);
    const keys = mounted.client
      .getQueryCache()
      .getAll()
      .map((query) => query.queryKey)
      .filter((key) => key[0] !== 'me');
    expect(keys).toHaveLength(4);
    for (const key of keys) expect(key.slice(0, 2)).toEqual(['invoicing', 't1']);
  });
});

describe('the quote of a tax provider', () => {
  it('is asked once per call, never by a read, a save, the poll or itself', async () => {
    const { api, calls } = withInvoicing();
    mounted = await mountRuntime(
      api,
      <Probe>
        <Reads />
      </Probe>,
    );
    await settle(() => invoicing().credit({ id: 'inv' }));
    await tick(200_000);
    // The figures were read again and again meanwhile.
    expect(calls.calculate.mock.calls.length).toBeGreaterThan(2);
    expect(calls.quote).not.toHaveBeenCalled();
    expect((await settle(() => invoicing().quoteTax('inv'))).value).toEqual(QUOTE);
    expect(sent(calls.quote)).toEqual([{ id: 'inv' }]);
    // What `useCalculation` gives stays what the server says without a question.
    expect(reads.calculation.calculation).toEqual(CALCULATION);
    await tick(200_000);
    await settle(() => invoicing().credit({ id: 'inv' }));
    expect(calls.quote).toHaveBeenCalledTimes(1);
    await settle(() => invoicing().quoteTax('inv'));
    expect(calls.quote).toHaveBeenCalledTimes(2);
  });

  it('is one question for a click repeated while it is under way, and one more for another draft', async () => {
    const { api, calls } = withInvoicing();
    mounted = await mountRuntime(api, <Probe />);
    const answer = deferred<InvoicingCalculation>();
    calls.quote.mockImplementation(() => answer.promise);
    const all = Promise.all([
      invoicing().quoteTax('inv'),
      invoicing().quoteTax('inv'),
      invoicing().quoteTax('other'),
    ]);
    expect(sent(calls.quote)).toEqual([{ id: 'inv' }, { id: 'other' }]);
    answer.resolve(QUOTE);
    expect((await settle(() => all)).value).toEqual([QUOTE, QUOTE, QUOTE]);
  });

  it('that fails or is refused is not sent again by itself, and gives the reason', async () => {
    const { api, calls } = withInvoicing();
    mounted = await mountRuntime(api, <Probe />);
    calls.quote.mockRejectedValue(new TypeError('Failed to fetch'));
    expect((await settle(() => invoicing().quoteTax('inv'))).error).toBeDefined();
    expect(calls.quote).toHaveBeenCalledTimes(1);
    const issues = [{ path: 'quote', code: 'too_many' }];
    calls.quote.mockRejectedValue(new FakeApiError('VALIDATION', { issues }));
    const { error } = await settle(() => invoicing().quoteTax('inv'));
    expect(error).toMatchObject({ code: 'VALIDATION', issues });
    expect(calls.quote).toHaveBeenCalledTimes(2);
  });

  it('is posted with its total; without one the call says so and names none', async () => {
    const { api, calls } = withInvoicing();
    mounted = await mountRuntime(api, <Probe />);
    const { value } = await settle(() => invoicing().quoteTax('inv'));
    const shown = value as InvoicingCalculation;
    const expectedTotal = { amount: shown.total as number, currency: shown.currency };
    await settle(() => invoicing().post({ id: 'inv', expectedVersion: 1, expectedTotal }));
    await settle(() => invoicing().post({ id: 'inv', expectedVersion: 1, expectedTotal: null }));
    const [quoted, blind] = sent(calls.post);
    expect(quoted).toMatchObject({ expectedTotal: { amount: 10_725, currency: 'USD' } });
    expect(blind).not.toHaveProperty('expectedTotal');
  });
});

describe('the calls', () => {
  const PAY = {
    documentId: 'inv',
    paidOn: '2026-06-20',
    amount: { amount: 100, currency: 'SEK' },
    method: 'bank' as const,
  };

  it('send their input with a command id, a void without one, and answer the result', async () => {
    const { api, calls } = withInvoicing();
    mounted = await mountRuntime(api, <Probe />);
    const commandId = expect.stringMatching(UUID);
    const draft = {
      id: 'inv',
      expectedVersion: 1,
      exchangeRate: '11.5',
      expectedTotal: { amount: 12_500, currency: 'EUR' },
    };
    expect((await settle(() => invoicing().post(draft))).value).toMatchObject({ version: 2 });
    expect(sent(calls.post)).toEqual([{ ...draft, commandId }]);
    expect((await settle(() => invoicing().credit({ id: 'inv' }))).value).toEqual({ id: 'note' });
    expect(sent(calls.credit)).toEqual([{ id: 'inv', commandId }]);
    expect((await settle(() => invoicing().recordPayment(PAY))).value).toEqual(PAYMENT);
    expect(sent(calls.record)).toEqual([{ ...PAY, commandId }]);
    const gone = await settle(() => invoicing().voidPayment({ id: 'p1', reason: 'x' }));
    expect(gone.value).toMatchObject({ voidReason: 'x' });
    expect(sent(calls.void)).toEqual([{ id: 'p1', reason: 'x' }]);
  });

  it('repeat a call without an answer as the same command; a new intent is a new one', async () => {
    const { api, calls } = withInvoicing();
    mounted = await mountRuntime(api, <Probe />);
    const ids = () => sent(calls.record).map((input) => (input as { commandId: string }).commandId);
    calls.record.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect((await settle(() => invoicing().recordPayment(PAY))).value).toEqual(PAYMENT);
    expect(ids()).toHaveLength(2);
    expect(new Set(ids()).size).toBe(1);
    // It succeeded: the same payment once more is a second payment.
    await settle(() => invoicing().recordPayment(PAY));
    expect(ids()).toHaveLength(3);
    expect(new Set(ids()).size).toBe(2);
  });

  it('send the same command when the person asks again after no answer, or presses twice', async () => {
    const { api, calls } = withInvoicing();
    mounted = await mountRuntime(api, <Probe />);
    const ids = () =>
      new Set(sent(calls.record).map((input) => (input as { commandId: string }).commandId));
    calls.record.mockRejectedValue(new TypeError('Failed to fetch'));
    expect((await settle(() => invoicing().recordPayment(PAY))).error).toMatchObject({
      code: 'UNKNOWN',
    });
    calls.record.mockResolvedValue(PAYMENT);
    const { method, ...others } = PAY;
    const turned = { method, ...others };
    await settle(() =>
      Promise.all([
        invoicing().recordPayment(PAY),
        // The same payment, whatever the order of its members.
        invoicing().recordPayment(turned),
      ]),
    );
    expect(ids().size).toBe(1);
    // Another amount is another intent.
    await settle(() =>
      invoicing().recordPayment({ ...PAY, amount: { amount: 200, currency: 'SEK' } }),
    );
    expect(ids().size).toBe(2);
  });

  it.each([
    ['no answer', new TypeError('Failed to fetch')],
    ['a failure on the way', Object.assign(new Error('Bad gateway'), { status: 502, code: 'X' })],
  ])('say after %s that the payment may be the earlier one, once', async (_name, lost) => {
    const { api, calls } = withInvoicing();
    mounted = await mountRuntime(api, <Probe />);
    const ids = () => sent(calls.record).map((input) => (input as { commandId: string }).commandId);
    calls.record.mockRejectedValue(lost);
    expect((await settle(() => invoicing().recordPayment(PAY))).error).toBeDefined();
    calls.record.mockResolvedValue(PAYMENT);
    const again = await settle(() => invoicing().recordPayment(PAY));
    expect(again.value).toEqual({ ...PAYMENT, maybeEarlier: true });
    expect(new Set(ids()).size).toBe(1);
    // Told so, the person asks once more: that is a second payment, and nothing is unsure.
    expect((await settle(() => invoicing().recordPayment(PAY))).value).toEqual(PAYMENT);
    expect(new Set(ids()).size).toBe(2);
  });

  it('say nothing of an earlier payment after a refusal, nor after their own repeat', async () => {
    const { api, calls } = withInvoicing();
    mounted = await mountRuntime(api, <Probe />);
    calls.record.mockRejectedValueOnce(new FakeApiError('VALIDATION', { issues: [] }));
    expect((await settle(() => invoicing().recordPayment(PAY))).error).toBeDefined();
    expect((await settle(() => invoicing().recordPayment(PAY))).value).toEqual(PAYMENT);
    calls.record.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect((await settle(() => invoicing().recordPayment(PAY))).value).toEqual(PAYMENT);
  });

  it('are one ask when pressed twice, so no second answer can be lost', async () => {
    const { api, calls } = withInvoicing();
    mounted = await mountRuntime(api, <Probe />);
    const both = await settle(() =>
      Promise.all([invoicing().recordPayment(PAY), invoicing().recordPayment(PAY)]),
    );
    expect(both.value).toEqual([PAYMENT, PAYMENT]);
    expect(calls.record).toHaveBeenCalledTimes(1);
  });

  it('a posting that waits for the tax provider is answered as it is, and is no carried out command', async () => {
    const { api, calls } = withInvoicing();
    mounted = await mountRuntime(api, <Probe />);
    const waiting: InvoicingWaiting = {
      status: 'waiting_tax_provider',
      version: 2,
      nextAttemptAt: '2026-06-15T12:05:00.000Z',
    };
    calls.post.mockResolvedValue(waiting);
    const draft = { id: 'inv', expectedVersion: 1, expectedTotal: null };
    const press = async () => (await settle(() => invoicing().post(draft))).value;
    expect(await press()).toEqual(waiting);
    // The server knows the wait by its command: another one would be another request.
    calls.post.mockResolvedValue(row('inv', {}, 3));
    expect(await press()).toMatchObject({ id: 'inv', version: 3 });
    const ids = sent(calls.post).map((input) => (input as { commandId: string }).commandId);
    expect(new Set(ids).size).toBe(1);
    // Posted now: the next press is a new one.
    await press();
    const all = sent(calls.post).map((input) => (input as { commandId: string }).commandId);
    expect(all).toHaveLength(3);
    expect(new Set(all).size).toBe(2);
  });

  it('never repeat a void on their own: its answer would be that of another void', async () => {
    const { api, calls } = withInvoicing();
    mounted = await mountRuntime(api, <Probe />);
    calls.void.mockRejectedValue(new TypeError('Failed to fetch'));
    const { error } = await settle(() => invoicing().voidPayment({ id: 'p1', reason: 'x' }));
    expect(error).toMatchObject({ code: 'UNKNOWN' });
    expect(calls.void).toHaveBeenCalledTimes(1);
  });

  it('reject with every issue of a refusal, without a repeat', async () => {
    const { api, calls } = withInvoicing();
    mounted = await mountRuntime(api, <Probe />);
    const issues = [
      { path: 'buyer_name', code: 'required' },
      { path: 'lines.l1', code: 'quantity_zero' },
    ];
    calls.post.mockRejectedValue(new FakeApiError('VALIDATION', { issues }));
    const { error } = await settle(() =>
      invoicing().post({ id: 'inv', expectedVersion: 1, expectedTotal: null }),
    );
    expect(error).toMatchObject({ code: 'VALIDATION', issues });
    expect(calls.post).toHaveBeenCalledTimes(1);
    calls.post.mockRejectedValue(new FakeApiError('CONFLICT', { reason: 'stale_version' }));
    const stale = await settle(() =>
      invoicing().post({ id: 'inv', expectedVersion: 1, expectedTotal: null }),
    );
    expect(stale.error).toMatchObject({ code: 'CONFLICT', reason: 'stale_version' });
  });
});

describe('another user, and a refusal', () => {
  it('a change is given up once somebody else is signed in: not sent, and its answer not given', async () => {
    const { api, calls, fake } = withInvoicing();
    mounted = await mountRuntime(
      api,
      <Probe>
        <Reads />
      </Probe>,
    );
    const mine = invoicing();
    const late = deferred<{ id: string }>();
    calls.credit.mockReturnValueOnce(late.promise);
    const credit = vi.fn();
    const voided = vi.fn();
    void mine.credit({ id: 'inv' }).then(credit, credit);
    await flush();
    expect(calls.credit).toHaveBeenCalledTimes(1);
    fake.me.mockResolvedValue({ ...meOf({ user: 'u2' }), features: ALL });
    await tick(35_000);
    const before = counts(calls);
    late.resolve({ id: 'note' });
    void mine.voidPayment({ id: 'p1', reason: 'x' }).then(voided, voided);
    await flush();
    const givenUp = expect.objectContaining({ code: 'UNAUTHENTICATED' });
    expect(credit.mock.calls).toEqual([[givenUp]]);
    expect(voided.mock.calls).toEqual([[givenUp]]);
    expect(calls.void).not.toHaveBeenCalled();
    // Nor is anything of the new user read again for it.
    expect(counts(calls)).toEqual(before);
  });

  /** Only the figures are on screen. */
  function Figures() {
    (useInvoicing() as InvoicingRuntime).useCalculation('inv');
    return null;
  }
  it.each([
    ['the record', <Row key="row" />, recordKey('t1', 'task', 'inv')],
    ['the figures', <Figures key="figures" />, calculationKey('t1', 'inv')],
  ])(
    'a refusal of %s takes along what was read of that document, and of no other',
    async (_name, node, key) => {
      const { api, calls, fake } = withInvoicing();
      mounted = await mountRuntime(api, node);
      const { client } = mounted;
      const kept = [
        calculationKey('t1', 'other'),
        paymentsKey('t1', 'other'),
        taxCodesKey('t1', 'e1', null),
      ];
      for (const one of [calculationKey('t1', 'inv'), paymentsKey('t1', 'inv'), ...kept]) {
        client.setQueryData(one, { read: 'before' });
      }
      fake.get.mockRejectedValue(new FakeApiError('FORBIDDEN'));
      calls.calculate.mockRejectedValue(new FakeApiError('FORBIDDEN'));
      await act(async () => void client.refetchQueries({ queryKey: key }));
      await flush();
      expect(client.getQueryData(calculationKey('t1', 'inv'))).toBeUndefined();
      expect(client.getQueryData(paymentsKey('t1', 'inv'))).toBeUndefined();
      for (const one of kept) expect(client.getQueryData(one), String(one)).toBeDefined();
    },
  );
});

describe('what is read again', () => {
  const screen = (
    <Probe>
      <Reads />
      <Row />
    </Probe>
  );

  it.each([
    ['a posting', () => invoicing().post({ id: 'inv', expectedVersion: 1, expectedTotal: null })],
    ['a credit note', () => invoicing().credit({ id: 'inv' })],
    [
      'a payment',
      () =>
        invoicing().recordPayment({
          documentId: 'inv',
          paidOn: '2026-06-20',
          amount: { amount: 100, currency: 'SEK' },
          method: 'bank',
        }),
    ],
    ['a void', () => invoicing().voidPayment({ id: 'p1', reason: 'x' })],
  ])('after %s: the figures, the payments, the record and its list', async (_name, run) => {
    const { api, calls, fake } = withInvoicing();
    mounted = await mountRuntime(api, screen);
    const records = () => [fake.get.mock.calls.length, fake.list.mock.calls.length];
    expect(counts(calls)).toMatchObject({ calculate: 1, list: 1, settings: 1, codes: 1 });
    expect(records()).toEqual([1, 1]);
    await settle<unknown>(run);
    expect(counts(calls)).toMatchObject({ calculate: 2, list: 2, settings: 1, codes: 1 });
    expect(records()).toEqual([2, 2]);
  });

  it('after a failure too, as the change may have been carried out', async () => {
    const { api, calls, fake } = withInvoicing();
    mounted = await mountRuntime(api, screen);
    calls.void.mockRejectedValue(new TypeError('Failed to fetch'));
    await settle(() => invoicing().voidPayment({ id: 'p1', reason: 'x' }));
    expect([calls.calculate, calls.list, fake.get].map((c) => c.mock.calls.length)).toEqual([
      2, 2, 2,
    ]);
  });

  it('after an own change of a record: the figures, which are made of records', async () => {
    const { api, calls } = withInvoicing();
    mounted = await mountRuntime(api, screen);
    await settle(async () => change?.updateRecord('task', 'line', 1, { quantity: 2 }));
    expect(counts(calls)).toMatchObject({ calculate: 2, list: 1 });
  });
});

// ---------- the catalog ----------

const SERVER = 'packages/server/src';
/** A source file without its comments, whose words are no codes. */
const source = (path: string): string =>
  readFileSync(path, 'utf8').replace(/^\s*(\/\/|\/?\*).*$/gm, '');
const allOf = (text: string, pattern: RegExp): string[] =>
  [...text.matchAll(pattern)].map((found) => found[1] as string);

/** The keys and columns of the template's objects: names of fields, never codes. */
function fieldNames(): Set<string> {
  const names = new Set<string>();
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (typeof value === 'object' && value !== null) {
      for (const [key, member] of Object.entries(value)) {
        if ((key === 'key' || key === 'column') && typeof member === 'string') names.add(member);
        walk(member);
      }
    }
  };
  const folder = 'templates/crm/objects';
  for (const file of readdirSync(folder)) {
    if (file.endsWith('.json')) walk(JSON.parse(readFileSync(join(folder, file), 'utf8')));
  }
  return names;
}

/** Names with an underscore in the invoicing code that nobody is ever answered. */
const NO_CODES = new Set([
  'credit_note',
  'email_page_id',
  'print_page_id',
  'updated_by',
  'invoicing_settings',
  'rt_invoice',
  'rt_invoice_line',
  'rt_invoice_tax',
  // A column of the line table that the template has no field on: copied where a tenant has one.
  'service_place',
  // The configuration of a tenant without one: read as no pages.
  'not_provisioned',
  // Of a VAT number without its prefix, which is then read with the buyer's country.
  'unknown_country',
  // The engine that did not ask the tax provider: a wait, answered as `tax_waiting`.
  'ask_first',
  // The answer of a posting that waits, which is no refusal.
  'waiting_tax_provider',
  // What the tax provider's adapter says; the engine answers a code of its own for it.
  'not_registered',
  'tax_date_window',
  // The scheme of a registration, and the reasons of a line, whose texts are `taxReason`.
  'us_sales_tax',
  'us_destination',
  'us_export',
  'us_no_sales_tax',
  'us_not_registered',
  // What does not add up in a document of the tax provider: answered as `answer_mismatch`.
  'line_tax',
  'line_rows',
  'untaxed_row',
  'taxable_above_net',
  'base_total',
]);
/** Texts of T15DS11, beside `id_taken`. */
const RECORD_CODES = [
  'document_posted',
  'document_parent',
  'number_taken',
  'period_locked',
  'system_column',
];
const REASONS = ['stale_version', 'invoicing_not_installed'];

const INVOICING = join(SERVER, 'invoicing');
/**
 * Records a posted invoice at the tax provider, for a job: its codes end in the failure of that job,
 * and no procedure uses the file.
 */
const FOR_THE_JOB = 'tax-transaction.ts';
/** The files beside each other in the folder of the server's invoicing. */
const ownFiles = (): string[] =>
  readdirSync(INVOICING, { withFileTypes: true }).flatMap((e) => (e.isFile() ? [e.name] : []));
/** The rules of the tax provider, in a folder of their own. */
const RULES = 'us-tax';
/** The files of `us-tax/` that the answering files use, themselves or through another of them. */
function usedRules(answering: readonly string[]): string[] {
  const used = new Set<string>();
  const follow = (path: string, imported: RegExp): void => {
    for (const name of allOf(source(join(INVOICING, path)), imported)) {
      if (used.has(name)) continue;
      used.add(name);
      follow(join(RULES, name), /from '\.\/([a-z-]+\.ts)'/g);
    }
  };
  for (const file of answering) follow(file, /from '\.\/us-tax\/([a-z-]+\.ts)'/g);
  return [...used].sort();
}

/** Every code a caller of `invoicing.*` can be answered, as the sources write them. */
function serverCodes(): Set<string> {
  const names = fieldNames();
  const answering = ownFiles().filter((file) => file !== FOR_THE_JOB);
  const rules = usedRules(answering).map((file) => join(RULES, file));
  const own = [...answering, ...rules].flatMap((file) => {
    const text = source(join(INVOICING, file));
    return [
      // Any name with an underscore that is no field: a new code cannot be missed.
      ...allOf(text, /'([a-z]+(?:_[a-z0-9]+)+)'/g).filter((name) => !names.has(name)),
      ...allOf(text, /(?:issue|refused)\([^,()]*, '([a-z_]+)'/g),
      ...allOf(text, /refuse\('([a-z_]+)'/g),
      ...allOf(text, /(?<![a-z_])code: '([a-z_]+)' ?[},]/g),
    ];
  });
  const tax = ['sale', 'determine', 'calculate'].flatMap((file) =>
    allOf(source(`packages/tax/src/${file}.ts`), /(?:issue: |TaxCalcError\()'([a-z_]+)'/g),
  );
  const packs = source(join(SERVER, 'packs/index.ts'));
  // What a field does not take: a credit note is refused with it at the column (`unfit`), and so is a
  // posting. The record store has these codes in one type.
  const values = /type ValueIssueCode =([^;]+);/.exec(source('packages/records/src/contract.ts'));
  return new Set([
    ...own,
    ...tax,
    ...allOf(packs, /refusal\('([a-z_]+)'/g),
    ...allOf(packs, /'(entity_country_missing)'/g),
    ...allOf(packs, /'(no_country_pack)'/g),
    ...allOf(source('packages/db/src/command-log.ts'), /code: '([a-z_]+)'/g),
    ...allOf(values?.[1] ?? '', /'([a-z_]+)'/g),
  ]);
}

describe('the catalog', () => {
  const { invoicing: texts } = JSON.parse(
    readFileSync('packages/i18n/locales/en.json', 'utf8'),
  ) as { invoicing: Record<string, Record<string, string>> };

  it('has a text for every code the server can answer, and for no other', () => {
    const codes = serverCodes();
    // Kinds of what is searched, so that a search that finds nothing is seen.
    for (const known of [
      'hidden_field',
      'in_future',
      'credit_mismatch',
      'vat_number_invalid',
      'pack_not_applied',
      'too_precise',
      'key_reused',
      'required',
      'unknown_option',
      'tax_facts_hidden',
      'unknown_tax_class',
    ]) {
      expect(codes, known).toContain(known);
    }
    // An invoice without lines is `no_lines`: the arithmetic is never asked about none.
    const answered = [...codes].filter((code) => !NO_CODES.has(code) && code !== 'empty');
    const has = [...Object.keys(texts.issue ?? {}), ...Object.keys(texts.reason ?? {})];
    expect(has.sort()).toEqual(answered.sort());
    expect(Object.keys(texts.reason ?? {}).sort()).toEqual([...REASONS].sort());
  });

  it('says the true limit for the lines of an invoice and for those the tax provider takes', () => {
    const limit = (file: string, name: string): string | undefined => {
      const [found] = allOf(
        source(join(SERVER, file)),
        new RegExp(`const ${name} = ([\\d_]+);`, 'g'),
      );
      return found && Number(found.replaceAll('_', '')).toLocaleString('en');
    };
    const every = limit('invoicing/compute.ts', 'MAX_LINES');
    const provider = limit('adapters/tax-provider.ts', 'TAX_MAX_LINES');
    expect([every, provider]).toEqual(['1,000', '100']);
    expect(texts.issue?.too_many_lines).toContain(`at most ${every} lines`);
    expect(texts.issue?.too_many_taxed_lines).toContain(`at most ${provider} lines`);
  });

  // What only the job's file uses, or nobody yet, answers nobody. The step that lets a calculation
  // or a posting use it finds its codes above, without a text; so did the rules of a credit note.
  it('leaves out only what no procedure uses', () => {
    const using = (pattern: RegExp) =>
      ownFiles().filter((file) => pattern.test(source(join(INVOICING, file))));
    expect(using(/from '\.\/tax-transaction\.ts'/)).toEqual([]);
    const procedures = source(join(SERVER, 'procedures/invoicing.ts'));
    expect(procedures).not.toMatch(/tax-transaction|us-tax/);
    const used = usedRules(ownFiles().filter((file) => file !== FOR_THE_JOB));
    expect(used).toEqual([
      'amounts.ts',
      'answer.ts',
      'credit-note.ts',
      'credit.ts',
      'keys.ts',
      'plan.ts',
      'request.ts',
      'ship-to.ts',
      'totals.ts',
    ]);
    const others = readdirSync(join(INVOICING, RULES)).filter((file) => !used.includes(file));
    expect(others.sort()).toEqual([]);
  });

  it('leaves the codes of the record store to the record store', () => {
    for (const code of RECORD_CODES) expect(texts.issue, code).not.toHaveProperty(code);
  });

  it('has a text for every reason a line can have its tax for, and for no other', () => {
    // The answers of the rules, and the types that name the others (`DetermineResult`, `noTax`).
    const reasons = ['determine', 'sale'].flatMap((file) =>
      allOf(
        source(`packages/tax/src/${file}.ts`),
        /((?:\breason:|\|)[\s|]*'[a-z_]+'(?:\s*\|\s*'[a-z_]+')*)/g,
      )
        .filter((found) => found.startsWith('reason:'))
        .flatMap((found) => allOf(found, /'([a-z_]+)'/g)),
    );
    expect(reasons).toContain('reverse_charge');
    expect(Object.keys(texts.taxReason ?? {}).sort()).toEqual([...new Set(reasons)].sort());
  });

  it('names the states of the template', () => {
    const { objects } = JSON.parse(readFileSync('templates/crm/objects/invoice.json', 'utf8')) as {
      objects: { key: string; body: { options?: { id: string }[] } }[];
    };
    const options = (key: string) =>
      objects.find((object) => object.key === key)?.body.options?.map((option) => option.id);
    expect(Object.keys(texts.status ?? {})).toEqual(options('status'));
    expect(Object.keys(texts.paymentState ?? {})).toEqual(options('payment_state'));
  });
});
