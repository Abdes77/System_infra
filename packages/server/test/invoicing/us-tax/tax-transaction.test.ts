// Recording and reversing at the provider (T15US04c): every case of the table of outcomes and every
// column of the table of delays, against the fake provider in a folder of this file's own, behind a
// wrapper that keeps the calls. No database; every case makes its own account and ids.
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newId } from '@erp/db/id';
import { afterAll, describe, expect, it } from 'vitest';
import type { TaxProvider, TaxProviderFailure } from '../../../src/adapters/tax-provider.ts';
import { fakeTaxProvider } from '../../../src/adapters/tax-provider-fake.ts';
import {
  followTransaction,
  retryDelaySeconds,
  type TransactionFacts,
} from '../../../src/invoicing/tax-transaction.ts';
import type { UsTaxCode } from '../../../src/invoicing/us-tax/answer.ts';

const dir = mkdtempSync(join(tmpdir(), 'erp-tax-transaction-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const NOW = new Date('2026-03-02T10:00:00.000Z');
const later = (seconds: number): Date => new Date(NOW.getTime() + seconds * 1000);
const HOUR = 3600;
const DAY = 24 * HOUR;
/** The times of a try `age` seconds after the event at `NOW`. */
const at = (age: number) => ({ eventAt: NOW, now: later(age) });

type Call =
  | { method: 'record'; account: string; request: Parameters<TaxProvider['recordTransaction']>[1] }
  | {
      method: 'reverse';
      account: string;
      request: Parameters<TaxProvider['reverseTransaction']>[1];
    };

/** The fake, with every call of a transaction kept. */
function counted() {
  const fake = fakeTaxProvider({ dir, now: () => NOW });
  const calls: Call[] = [];
  const provider: TaxProvider = {
    provider: fake.provider,
    calculate: (account, req) => fake.calculate(account, req),
    recordTransaction(account, request) {
      calls.push({ method: 'record', account, request });
      return fake.recordTransaction(account, request);
    },
    reverseTransaction(account, request) {
      calls.push({ method: 'reverse', account, request });
      return fake.reverseTransaction(account, request);
    },
  };
  return { fake, provider, calls };
}

/** A provider whose transaction calls answer `failure`; the calls are counted. */
function failing(failure: TaxProviderFailure) {
  const calls: string[] = [];
  const answer = async (account: string) => {
    calls.push(account);
    return failure;
  };
  const provider: TaxProvider = {
    provider: 'fake',
    calculate: async () => failure,
    recordTransaction: answer,
    reverseTransaction: answer,
  };
  return { provider, calls };
}

/** How many transactions the fake's store holds for the account. */
function stored(account: string): number {
  return readdirSync(join(dir, account, 'tx')).filter((name) => name.endsWith('.json')).length;
}

type Line = { lineId: string; taxCode: UsTaxCode; net: number; credited: number };
const line = (taxCode: UsTaxCode, net: number, lineId: string = newId()): Line => ({
  lineId,
  taxCode,
  net,
  credited: 0,
});

/** A new account, its calculation of the provider lines and the invoice's facts. */
async function calculated(lines: Line[] = [line('US_ST', 1000)]) {
  const account = `acct_${newId().replaceAll('-', '')}`;
  const { fake, provider, calls } = counted();
  const answer = await fake.calculate(account, {
    currency: 'USD',
    taxDate: '2026-03-02',
    customer: {
      line1: '1 Test Street',
      city: 'Bayside',
      region: 'CA',
      postalCode: '94105',
      country: 'US',
      exempt: false,
    },
    lines: lines
      .filter((l) => l.taxCode !== 'US_NT')
      .map((l) => ({
        reference: l.lineId,
        amount: l.net,
        quantity: '1',
        taxCode: l.taxCode === 'US_EX' ? 'txcd_90000001' : 'txcd_99999999',
      })),
  });
  if (!answer.ok) throw new Error(answer.detail);
  const facts: Extract<TransactionFacts, { kind: 'invoice' }> = {
    kind: 'invoice',
    id: newId(),
    accountRef: account,
    calculationRef: answer.calculationId,
    postedOn: null,
    transactionRef: null,
  };
  return { account, fake, provider, calls, facts, lines };
}

/** An invoice recorded at the fake; `credit` makes the facts of a credit note of it. */
async function recorded(lines?: Line[]) {
  const invoice = await calculated(lines);
  const outcome = await followTransaction(invoice.provider, invoice.facts, at(0));
  if (outcome.kind !== 'store') throw new Error(outcome.kind);
  invoice.calls.length = 0;
  const credit = (
    parts: { lineId: string; amount: number }[],
    credited: Record<string, number> = {},
  ): Extract<TransactionFacts, { kind: 'credit_note' }> => ({
    kind: 'credit_note',
    id: newId(),
    transactionRef: null,
    parts,
    invoice: {
      accountRef: invoice.account,
      calculationRef: invoice.facts.calculationRef,
      transactionRef: outcome.transactionRef,
      lines: invoice.lines.map((l) => ({ ...l, credited: credited[l.lineId] ?? 0 })),
    },
  });
  return { ...invoice, transactionRef: outcome.transactionRef, credit };
}

const requestOf = (call: Call | undefined) => {
  if (call?.method !== 'reverse') throw new Error('no reversal');
  return call.request;
};

describe('the table of outcomes', () => {
  it('own transaction reference set: done, no call (invoice)', async () => {
    const { provider, calls, facts } = await calculated();
    const outcome = await followTransaction(
      provider,
      { ...facts, transactionRef: 'tax_1', accountRef: null },
      at(0),
    );
    expect(outcome).toEqual({ kind: 'done' });
    expect(calls).toHaveLength(0);
  });

  it('own transaction reference set: done, no call (credit note)', async () => {
    const { provider, calls, credit, lines } = await recorded();
    const facts = credit([{ lineId: lines[0]?.lineId ?? '', amount: 100 }]);
    const outcome = await followTransaction(provider, { ...facts, transactionRef: 'tax_1' }, at(0));
    expect(outcome).toEqual({ kind: 'done' });
    expect(calls).toHaveLength(0);
  });

  it('no calculation reference: done, no call (invoice)', async () => {
    const { provider, calls, facts } = await calculated();
    const outcome = await followTransaction(
      provider,
      { ...facts, calculationRef: null, accountRef: null },
      at(0),
    );
    expect(outcome).toEqual({ kind: 'done' });
    expect(calls).toHaveLength(0);
  });

  it('no calculation reference of the invoice: done, no call (credit note)', async () => {
    const { provider, calls, credit, lines } = await recorded();
    const facts = credit([{ lineId: lines[0]?.lineId ?? '', amount: 100 }]);
    facts.invoice.calculationRef = null;
    facts.invoice.transactionRef = null;
    expect(await followTransaction(provider, facts, at(0))).toEqual({ kind: 'done' });
    expect(calls).toHaveLength(0);
  });

  it('nothing to reverse: done, no call, also before the invoice is recorded', async () => {
    const lines = [line('US_ST', 1000), line('US_NT', 500)];
    const { provider, calls, credit } = await recorded(lines);
    const facts = credit([{ lineId: lines[1]?.lineId ?? '', amount: 500 }]);
    facts.invoice.transactionRef = null;
    facts.invoice.accountRef = null;
    expect(await followTransaction(provider, facts, at(0))).toEqual({ kind: 'done' });
    expect(calls).toHaveLength(0);
  });

  it('nothing to reverse: provider lines of nothing only, done, no call', async () => {
    const lines = [line('US_ST', 0), line('US_NT', 500)];
    const { provider, calls, credit } = await recorded(lines);
    const facts = credit([{ lineId: lines[1]?.lineId ?? '', amount: 500 }]);
    expect(await followTransaction(provider, facts, at(0))).toEqual({ kind: 'done' });
    expect(calls).toHaveLength(0);
  });

  it('invoice not recorded yet: again, invoice_not_recorded, no call; at 10 days fail', async () => {
    const { provider, calls, credit, lines } = await recorded();
    const facts = credit([{ lineId: lines[0]?.lineId ?? '', amount: 100 }]);
    facts.invoice.transactionRef = null;
    facts.invoice.accountRef = null;
    expect(await followTransaction(provider, facts, at(600))).toEqual({
      kind: 'again',
      afterSeconds: 600,
      reason: 'invoice_not_recorded',
    });
    expect(await followTransaction(provider, facts, at(10 * DAY))).toEqual({
      kind: 'fail',
      code: 'invoice_not_recorded',
    });
    expect(calls).toHaveLength(0);
  });

  it('no account: fail account_missing, no call (invoice)', async () => {
    const { provider, calls, facts } = await calculated();
    const outcome = await followTransaction(provider, { ...facts, accountRef: null }, at(0));
    expect(outcome).toEqual({ kind: 'fail', code: 'account_missing' });
    expect(calls).toHaveLength(0);
  });

  it('no account: fail account_missing, no call (credit note)', async () => {
    const { provider, calls, credit, lines } = await recorded();
    const facts = credit([{ lineId: lines[0]?.lineId ?? '', amount: 100 }]);
    facts.invoice.accountRef = null;
    expect(await followTransaction(provider, facts, at(0))).toEqual({
      kind: 'fail',
      code: 'account_missing',
    });
    expect(calls).toHaveLength(0);
  });

  it('ok: store, with the invoice id as reference', async () => {
    const { account, provider, calls, facts } = await calculated();
    const outcome = await followTransaction(provider, facts, at(0));
    expect(outcome).toEqual({ kind: 'store', transactionRef: expect.stringMatching(/^tax_fake_/) });
    expect(calls).toEqual([
      {
        method: 'record',
        account,
        request: { calculationId: facts.calculationRef, reference: facts.id },
      },
    ]);
  });

  it('unavailable: again after the delay; 9 hours later stored', async () => {
    const { fake, provider, calls, facts } = await calculated();
    fake.switches.unavailable = true;
    expect(await followTransaction(provider, facts, at(0))).toEqual({
      kind: 'again',
      afterSeconds: 300,
      reason: 'unavailable',
    });
    expect(await followTransaction(provider, facts, at(9 * HOUR - 1))).toEqual({
      kind: 'again',
      afterSeconds: 21_600,
      reason: 'unavailable',
    });
    fake.switches.unavailable = false;
    expect(await followTransaction(provider, facts, at(9 * HOUR))).toMatchObject({
      kind: 'store',
    });
    expect(calls).toHaveLength(3);
  });

  it('unavailable at 10 days: fail; the call is still made at 11 days and stores', async () => {
    const { fake, provider, calls, facts } = await calculated();
    fake.switches.unavailable = true;
    expect(await followTransaction(provider, facts, at(10 * DAY))).toEqual({
      kind: 'fail',
      code: 'provider_unavailable',
    });
    expect(calls).toHaveLength(1);
    fake.switches.unavailable = false;
    expect(await followTransaction(provider, facts, at(11 * DAY))).toMatchObject({
      kind: 'store',
    });
    expect(calls).toHaveLength(2);
  });

  it('rejected: fail with the code only, without the account or the address of the detail', async () => {
    const { facts } = await calculated();
    const detail = `calculation_expired: ${facts.accountRef} at 1 Test Street, Bayside`;
    const { provider, calls } = failing({ ok: false, kind: 'rejected', detail });
    const outcome = await followTransaction(provider, facts, at(0));
    expect(outcome).toEqual({ kind: 'fail', code: 'calculation_expired' });
    expect(JSON.stringify(outcome)).not.toContain(facts.accountRef);
    expect(JSON.stringify(outcome)).not.toContain('Test Street');
    expect(calls).toHaveLength(1);
  });

  it.each([
    ['reference_reused (idempotency_error/idempotency_key_in_use)', 'reference_reused'],
    ['http_400 (invalid_request_error/parameter_invalid)', 'http_400'],
    ['unreadable_answer', 'unreadable_answer'],
    ['Account acct_12345678 is closed', 'provider_rejected'],
    ['acct_1AbCdEfG: closed', 'provider_rejected'],
    [`${'a'.repeat(101)}: too long`, 'provider_rejected'],
    [`${'a'.repeat(100)}: the longest`, 'a'.repeat(100)],
    ['', 'provider_rejected'],
  ])('rejected: the code of %j', async (detail, code) => {
    const { facts } = await calculated();
    const { provider } = failing({ ok: false, kind: 'rejected', detail });
    expect(await followTransaction(provider, facts, at(0))).toEqual({ kind: 'fail', code });
  });

  it.each(['invalid_address', 'not_registered'] as const)(
    '%s: fail with that kind',
    async (kind) => {
      const { facts } = await calculated();
      const { provider } = failing({ ok: false, kind, detail: 'word: 1 Test Street' });
      expect(await followTransaction(provider, facts, at(0))).toEqual({ kind: 'fail', code: kind });
    },
  );

  it('an adapter that throws: the error goes through', async () => {
    const { facts } = await calculated();
    const fault = new Error('fault of the program');
    const { provider } = failing({ ok: false, kind: 'unavailable', detail: '' });
    provider.recordTransaction = () => Promise.reject(fault);
    await expect(followTransaction(provider, facts, at(0))).rejects.toBe(fault);
  });
});

describe('a repeat before the reference is written', () => {
  it('records once: the same transaction, one in the store', async () => {
    const { account, provider, facts } = await calculated();
    const first = await followTransaction(provider, facts, at(0));
    const second = await followTransaction(provider, facts, at(600));
    expect(first).toMatchObject({ kind: 'store' });
    expect(second).toEqual(first);
    expect(stored(account)).toBe(1);
  });

  it('reverses once: the same transaction, one reversal in the store', async () => {
    const { account, provider, calls, credit, lines } = await recorded();
    const facts = credit([{ lineId: lines[0]?.lineId ?? '', amount: 400 }]);
    const first = await followTransaction(provider, facts, at(0));
    const second = await followTransaction(provider, facts, at(600));
    expect(first).toMatchObject({ kind: 'store' });
    expect(second).toEqual(first);
    expect(calls[1]).toEqual(calls[0]);
    expect(stored(account)).toBe(2);
  });
});

describe('reversals', () => {
  it('three credit notes, the last closes the invoice: three reversals by lines', async () => {
    const lines = [line('US_ST', 1000, 'line-b'), line('US_EX', 300, 'line-a')];
    const { account, transactionRef, provider, calls, credit } = await recorded(lines);
    const first = credit([{ lineId: 'line-b', amount: 400 }]);
    const second = credit(
      [
        { lineId: 'line-b', amount: 100 },
        { lineId: 'line-a', amount: 300 },
      ],
      { 'line-b': 400 },
    );
    const third = credit([{ lineId: 'line-b', amount: 500 }], { 'line-b': 500, 'line-a': 300 });
    for (const facts of [first, second, third]) {
      expect(await followTransaction(provider, facts, at(0))).toMatchObject({ kind: 'store' });
    }
    expect(calls.map((c) => c.account)).toEqual([account, account, account]);
    expect(calls.map((c) => c.request)).toEqual([
      {
        transactionId: transactionRef,
        reference: first.id,
        lines: [{ reference: 'line-b', amount: 400 }],
      },
      {
        transactionId: transactionRef,
        reference: second.id,
        lines: [
          { reference: 'line-a', amount: 300 },
          { reference: 'line-b', amount: 100 },
        ],
      },
      {
        transactionId: transactionRef,
        reference: third.id,
        lines: [{ reference: 'line-b', amount: 500 }],
      },
    ]);
    expect(stored(account)).toBe(4);
  });

  it('one full credit: a request without lines', async () => {
    const lines = [line('US_ST', 1000), line('US_EX', 300)];
    const { provider, calls, credit } = await recorded(lines);
    const facts = credit(lines.map((l) => ({ lineId: l.lineId, amount: l.net })));
    expect(await followTransaction(provider, facts, at(0))).toMatchObject({ kind: 'store' });
    expect(calls).toHaveLength(1);
    expect(requestOf(calls[0])).not.toHaveProperty('lines');
  });

  it('the first partial repeated after the second is posted: the same transaction', async () => {
    const { account, provider, calls, credit } = await recorded([line('US_ST', 1000, 'line-a')]);
    const first = credit([{ lineId: 'line-a', amount: 400 }]);
    const one = await followTransaction(provider, first, at(0));
    const second = credit([{ lineId: 'line-a', amount: 600 }], { 'line-a': 400 });
    await followTransaction(provider, second, at(0));
    const repeated = {
      ...first,
      invoice: {
        ...first.invoice,
        lines: first.invoice.lines.map((l) => ({ ...l, credited: 600 })),
      },
    };
    expect(await followTransaction(provider, repeated, at(600))).toEqual(one);
    expect(calls[2]).toEqual(calls[0]);
    expect(stored(account)).toBe(3);
  });

  it('the same parts in another order: the same request', async () => {
    const lines = [line('US_ST', 100, 'b'), line('US_ST', 100, 'a'), line('US_ST', 100, 'B')];
    const { provider, calls, credit } = await recorded(lines);
    const parts = [
      { lineId: 'b', amount: 10 },
      { lineId: 'B', amount: 20 },
      { lineId: 'a', amount: 30 },
    ];
    const facts = credit(parts);
    const first = await followTransaction(provider, facts, at(0));
    const turned = {
      ...facts,
      parts: [...parts].reverse(),
      invoice: { ...facts.invoice, lines: [...facts.invoice.lines].reverse() },
    };
    expect(await followTransaction(provider, turned, at(0))).toEqual(first);
    expect(calls[1]).toEqual(calls[0]);
    expect(requestOf(calls[0]).lines?.map((l) => l.reference)).toEqual(['B', 'a', 'b']);
  });

  it('all provider lines credited and the US_NT line not: a full reversal', async () => {
    const lines = [line('US_ST', 1000), line('US_NT', 500)];
    const { provider, calls, credit } = await recorded(lines);
    const facts = credit([{ lineId: lines[0]?.lineId ?? '', amount: 1000 }]);
    expect(await followTransaction(provider, facts, at(0))).toMatchObject({ kind: 'store' });
    expect(calls).toHaveLength(1);
    expect(requestOf(calls[0])).not.toHaveProperty('lines');
  });

  it('after a full reversal a later credit note makes no call and changes no request', async () => {
    const lines = [line('US_ST', 1000, 'line-a'), line('US_NT', 500, 'line-n')];
    const { account, provider, calls, credit } = await recorded(lines);
    const full = credit([{ lineId: 'line-a', amount: 1000 }]);
    const one = await followTransaction(provider, full, at(0));
    const rest = credit([{ lineId: 'line-n', amount: 500 }], { 'line-a': 1000 });
    expect(await followTransaction(provider, rest, at(0))).toEqual({ kind: 'done' });
    expect(calls).toHaveLength(1);
    const repeated = {
      ...full,
      invoice: {
        ...full.invoice,
        lines: full.invoice.lines.map((l) => ({ ...l, credited: l.lineId === 'line-n' ? 500 : 0 })),
      },
    };
    expect(await followTransaction(provider, repeated, at(600))).toEqual(one);
    expect(calls[1]).toEqual(calls[0]);
    expect(stored(account)).toBe(2);
  });
});

describe('the table of delays', () => {
  it.each([
    [0, 300],
    [299, 300],
    [300, 300],
    [600, 600],
    [9600, 9600],
    [21_600, 21_600],
    [60_000, 21_600],
    [863_999, 21_600],
    [864_000, null],
  ])('at the age of %i s: %s', (age, delay) => {
    expect(retryDelaySeconds(NOW, later(age))).toBe(delay);
  });

  it('counts whole seconds, and an event in the future as age 0', () => {
    expect(retryDelaySeconds(NOW, later(600.9))).toBe(600);
    expect(retryDelaySeconds(later(HOUR), NOW)).toBe(300);
  });

  it('tried on time: the ages double, then come every 6 hours, and end', () => {
    const ages = [0];
    for (;;) {
      const age = ages.at(-1) ?? 0;
      const delay = retryDelaySeconds(NOW, later(age));
      if (delay === null) break;
      ages.push(age + delay);
    }
    expect(ages.slice(0, 11)).toEqual([
      0, 300, 600, 1200, 2400, 4800, 9600, 19_200, 38_400, 60_000, 81_600,
    ]);
    expect(ages.at(-1)).toBeGreaterThanOrEqual(10 * DAY);
    expect(ages.at(-2)).toBeLessThan(10 * DAY);
  });
});
