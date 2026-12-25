// The shared cases of the tax-provider adapter: data plus one runner that every driver must pass (the
// fake, T15PS02; Stripe Tax, T15PS03 and T15PS04). The cases are frozen for the Stripe steps: a driver
// is fixed to them, never the other way round.
//
// This file imports only types (from src) and vitest, so node reads its data by type stripping
// (`autobuild/steps/t15p-cases.mjs` does). The figures are the fake's, from its invented fixture
// (`src/adapters/fixtures/tax-provider-fake.json`): no tax data.
//
// A case is a list of calls on one fresh driver. An `input` may name an earlier call by its index
// (`calculationOf`, `transactionOf`). `expect` is the answer in `TaxCalcAnswer` or
// `TaxTransactionAnswer` shape; the provider's own values in it (`calculationId`, `expiresAt`,
// `transactionId`) are placeholders, checked by shape and by relation: a new id differs from every
// earlier id of the case unless the call names `sameAs` (the index of the call whose id it repeats).
// A failure's `detail` in `expect` is what the fake says; only its being non-empty and free of the
// case's planted values (address, postal code, account, references) is checked, since each driver
// words its own.
import { expect } from 'vitest';
import type {
  TaxBreakdownEntry,
  TaxCalcAnswer,
  TaxCalcLine,
  TaxCalcRequest,
  TaxProvider,
  TaxTransactionAnswer,
} from '../../src/adapters/tax-provider.ts';

/** The `now` every harness passes its driver: the cases use fixed dates. */
export const TAX_CASES_NOW = '2026-12-20T12:00:00.000Z';
const TAX_DATE = '2026-12-20';

type Base = { account: string; down?: true; sameAs?: number };
export type TaxCaseCall =
  | (Base & { call: 'calculate'; input: TaxCalcRequest; expect: TaxCalcAnswer })
  | (Base & {
      call: 'recordTransaction';
      input:
        | { calculationOf: number; reference: string }
        | { calculationId: string; reference: string };
      expect: TaxTransactionAnswer;
    })
  | (Base & {
      call: 'reverseTransaction';
      input:
        | {
            transactionOf: number;
            reference: string;
            lines?: { reference: string; amount: number }[];
          }
        | {
            transactionId: string;
            reference: string;
            lines?: { reference: string; amount: number }[];
          };
      expect: TaxTransactionAnswer;
    });

export interface TaxCase {
  id: string;
  kind: 'calc' | 'transaction';
  calls: readonly TaxCaseCall[];
}

/** What a driver's test file gives the runner: a fresh driver, and a way to make its next call fail. */
export interface TaxCaseHarness {
  make(): TaxProvider | Promise<TaxProvider>;
  /** Makes the driver's next call answer `unavailable` (the fake: `unavailable_n = 1`). */
  down(): void | Promise<void>;
}

// ---------- the data ----------

/** Listed in the fixture: collects in CA and WA. */
const WEST = 'acct_fakeWestCoast01';
/** Listed in the fixture: collects in NY only. */
const EAST = 'acct_fakeEastCoast01';
/** Not listed: collects in the fixture's default states (CA, NY, WA, TX). */
const UNLISTED = 'acct_fakeUnlisted01';

type Customer = TaxCalcRequest['customer'];
const customer = (
  line1: string,
  city: string,
  region: string,
  postalCode: string,
  extra: Partial<Customer> = {},
): Customer => ({ line1, city, region, postalCode, country: 'US', exempt: false, ...extra });

const CA_BAYSIDE = customer('100 Invented Way', 'Bayside Harbor', 'CA', '94105');
const CA_SOUTHFIELD = customer('200 Sample Street', 'Southfield', 'CA', '90012');
const NY_METRO = customer('300 Example Avenue', 'Fake Metro', 'NY', '10001');
const WA_RAINPORT = customer('400 Placeholder Road', 'Rainport', 'WA', '98101');
const TX_CAPITOL = customer('500 Fixture Lane', 'Capitol Fake City', 'TX', '78701');
const FL_PALMTOWN = customer('600 Nowhere Boulevard', 'Palmtown', 'FL', '33101');

const GOODS = 'txcd_99999999';
const NONTAXABLE = 'txcd_00000000';
/** An invented exempt class of the fixture's `exemptTaxCodes`. */
const EXEMPT_CLASS = 'txcd_90000001';

type Line = TaxCalcRequest['lines'][number];
const line = (reference: string, amount: number, taxCode = GOODS, quantity = '1'): Line => ({
  reference,
  amount,
  quantity,
  taxCode,
});

const request = (c: Customer, lines: Line[], taxDate = TAX_DATE): TaxCalcRequest => ({
  currency: 'USD',
  taxDate,
  customer: c,
  lines,
});

type Level = TaxBreakdownEntry['level'];
const entry = (
  level: Level,
  region: string,
  name: string,
  rate: string,
  taxable: number,
  tax: number,
): TaxBreakdownEntry => ({
  level,
  country: 'US',
  region,
  name,
  code: null,
  rate,
  taxable,
  tax,
  reason: 'standard_rated',
});
/** An entry that carries no tax, for `reason`. */
const none = (level: Level, region: string, name: string, reason: string): TaxBreakdownEntry => ({
  level,
  country: 'US',
  region,
  name,
  code: null,
  rate: '0',
  taxable: 0,
  tax: 0,
  reason,
});

const taxLine = (reference: string, breakdown: TaxBreakdownEntry[]): TaxCalcLine => ({
  reference,
  tax: breakdown.reduce((sum, e) => sum + e.tax, 0),
  breakdown,
});

const calcOk = (lines: TaxCalcLine[]): TaxCalcAnswer => ({
  ok: true,
  calculationId: 'taxcalc_(provider)',
  expiresAt: '(provider)',
  totalTax: lines.reduce((sum, l) => sum + l.tax, 0),
  lines,
});
const txOk: TaxTransactionAnswer = { ok: true, transactionId: 'tax_(provider)' };
const fails = (
  kind: 'unavailable' | 'invalid_address' | 'not_registered' | 'rejected',
  detail: string,
): { ok: false; kind: typeof kind; detail: string } => ({ ok: false, kind, detail });

// Bayside Harbor, CA 94105: the longest prefix 9410 (state 6, county 1.25, city 1).
const caLine = (reference: string, amount: number, state: number, county: number, city: number) =>
  taxLine(reference, [
    entry('state', 'CA', 'California', '6', amount, state),
    entry('county', 'CA', 'Bayside County', '1.25', amount, county),
    entry('city', 'CA', 'Bayside Harbor', '1', amount, city),
  ]);
// 10000 × 6 % = 600, × 1.25 % = 125, × 1 % = 100.
const CA_10000 = () => caLine('ca-line-1', 10000, 600, 125, 100);
// 2550 × 6 % = 153, × 1.25 % = 31.875 → 32, × 1 % = 25.5 → 26.
const CA_2550 = (reference = 'ca-line-2') => caLine(reference, 2550, 153, 32, 26);

// Fake Metro, NY 10001 (state 4, county 4.5, city 0.375): 12345 → 493.8 → 494, 555.525 → 556,
// 46.29375 → 46.
const NY_CALC = calcOk([
  taxLine('ny-line-1', [
    entry('state', 'NY', 'New York', '4', 12345, 494),
    entry('county', 'NY', 'Hudson Fake County', '4.5', 12345, 556),
    entry('city', 'NY', 'Fake Metro', '0.375', 12345, 46),
  ]),
]);

export const TAX_PROVIDER_CASES: readonly TaxCase[] = [
  {
    id: 'state-ca',
    kind: 'calc',
    calls: [
      {
        call: 'calculate',
        account: WEST,
        input: request(CA_BAYSIDE, [line('ca-line-1', 10000), line('ca-line-2', 2550, GOODS, '3')]),
        expect: calcOk([CA_10000(), CA_2550()]),
      },
    ],
  },
  {
    id: 'state-ny',
    kind: 'calc',
    calls: [
      {
        call: 'calculate',
        account: EAST,
        input: request(NY_METRO, [line('ny-line-1', 12345)]),
        expect: NY_CALC,
      },
    ],
  },
  {
    id: 'state-wa',
    kind: 'calc',
    calls: [
      {
        // Rainport, WA 98101: the prefix 981 wins over 98 (state 6.5, county 0.3, city 2.9,
        // district 1.4).
        call: 'calculate',
        account: WEST,
        input: request(WA_RAINPORT, [line('wa-line-1', 20000)]),
        expect: calcOk([
          taxLine('wa-line-1', [
            entry('state', 'WA', 'Washington', '6.5', 20000, 1300),
            entry('county', 'WA', 'Sound County', '0.3', 20000, 60),
            entry('city', 'WA', 'Rainport', '2.9', 20000, 580),
            entry('district', 'WA', 'Rainport Transit District', '1.4', 20000, 280),
          ]),
        ]),
      },
    ],
  },
  {
    id: 'exempt-tax-code',
    kind: 'calc',
    calls: [
      {
        call: 'calculate',
        account: WEST,
        input: request(CA_BAYSIDE, [
          line('ex-line-1', 5000, EXEMPT_CLASS),
          line('ex-line-2', 1000),
        ]),
        expect: calcOk([
          taxLine('ex-line-1', [
            none('state', 'CA', 'California', 'product_exempt'),
            none('county', 'CA', 'Bayside County', 'product_exempt'),
            none('city', 'CA', 'Bayside Harbor', 'product_exempt'),
          ]),
          // 1000 × 1.25 % = 12.5 → 13.
          caLine('ex-line-2', 1000, 60, 13, 10),
        ]),
      },
    ],
  },
  {
    id: 'nontaxable-code',
    kind: 'calc',
    calls: [
      {
        // Southfield, CA 90012: prefix 900 has a county only (state 6, county 2).
        call: 'calculate',
        account: UNLISTED,
        input: request(CA_SOUTHFIELD, [
          line('nt-line-1', 4000, NONTAXABLE),
          line('nt-line-2', 1000),
        ]),
        expect: calcOk([
          taxLine('nt-line-1', [
            none('state', 'CA', 'California', 'not_subject_to_tax'),
            none('county', 'CA', 'Southfield County', 'not_subject_to_tax'),
          ]),
          taxLine('nt-line-2', [
            entry('state', 'CA', 'California', '6', 1000, 60),
            entry('county', 'CA', 'Southfield County', '2', 1000, 20),
          ]),
        ]),
      },
    ],
  },
  {
    id: 'exempt-customer',
    kind: 'calc',
    calls: [
      {
        call: 'calculate',
        account: WEST,
        input: request({ ...WA_RAINPORT, exempt: true }, [line('ec-line-1', 7000)]),
        expect: calcOk([
          taxLine('ec-line-1', [
            none('state', 'WA', 'Washington', 'customer_exempt'),
            none('county', 'WA', 'Sound County', 'customer_exempt'),
            none('city', 'WA', 'Rainport', 'customer_exempt'),
            none('district', 'WA', 'Rainport Transit District', 'customer_exempt'),
          ]),
        ]),
      },
    ],
  },
  {
    id: 'rounding-half-away',
    kind: 'calc',
    calls: [
      {
        // Capitol Fake City, TX 78701 (state 5, county 4.9999, city 0.25). 10 × 5 % = 0.5, exactly
        // half a minor unit → 1; 10 × 4.9999 % = 0.49999, just below → 0; 30 × 5 % = 1.5 → 2;
        // 30 × 4.9999 % = 1.49997 → 1.
        call: 'calculate',
        account: UNLISTED,
        input: request(TX_CAPITOL, [line('rd-line-1', 10), line('rd-line-2', 30)]),
        expect: calcOk([
          taxLine('rd-line-1', [
            entry('state', 'TX', 'Texas', '5', 10, 1),
            entry('county', 'TX', 'Hill Fake County', '4.9999', 10, 0),
            entry('city', 'TX', 'Capitol Fake City', '0.25', 10, 0),
          ]),
          taxLine('rd-line-2', [
            entry('state', 'TX', 'Texas', '5', 30, 2),
            entry('county', 'TX', 'Hill Fake County', '4.9999', 30, 1),
            entry('city', 'TX', 'Capitol Fake City', '0.25', 30, 0),
          ]),
        ]),
      },
    ],
  },
  {
    id: 'invalid-address',
    kind: 'calc',
    calls: [
      {
        call: 'calculate',
        account: WEST,
        input: request({ ...CA_BAYSIDE, postalCode: '00000' }, [line('ia-line-1', 10000)]),
        expect: fails('invalid_address', 'address_invalid'),
      },
    ],
  },
  {
    id: 'not-registered',
    kind: 'calc',
    calls: [
      {
        // FL is in no account's list and not in the default list.
        call: 'calculate',
        account: UNLISTED,
        input: request(FL_PALMTOWN, [line('nr-line-1', 10000)]),
        expect: fails('not_registered', 'not_collecting'),
      },
      {
        // A country other than US.
        call: 'calculate',
        account: UNLISTED,
        input: request(
          { ...customer('700 Abroad Street', 'Elsewhere', 'ON', 'K1A 0B1'), country: 'CA' },
          [line('nr-line-2', 10000)],
        ),
        expect: fails('not_registered', 'not_collecting'),
      },
    ],
  },
  {
    id: 'account-registrations',
    kind: 'calc',
    calls: [
      {
        call: 'calculate',
        account: EAST,
        input: request(NY_METRO, [line('ny-line-1', 12345)]),
        expect: NY_CALC,
      },
      {
        call: 'calculate',
        account: WEST,
        input: request(NY_METRO, [line('ny-line-1', 12345)]),
        expect: fails('not_registered', 'not_collecting'),
      },
    ],
  },
  {
    id: 'tax-date-window',
    kind: 'calc',
    calls: [
      {
        // 40 days before TAX_CASES_NOW.
        call: 'calculate',
        account: WEST,
        input: request(CA_BAYSIDE, [line('ca-line-1', 10000)], '2026-11-10'),
        expect: fails('rejected', 'tax_date_window'),
      },
    ],
  },
  {
    id: 'unavailable-recovery',
    kind: 'calc',
    calls: [
      {
        call: 'calculate',
        account: WEST,
        down: true,
        input: request(CA_BAYSIDE, [line('ca-line-1', 10000)]),
        expect: fails('unavailable', 'fake_unavailable'),
      },
      {
        call: 'calculate',
        account: WEST,
        input: request(CA_BAYSIDE, [line('ca-line-1', 10000)]),
        expect: calcOk([CA_10000()]),
      },
    ],
  },
  {
    id: 'bad-account',
    kind: 'calc',
    calls: [
      {
        call: 'calculate',
        account: 'acct_bad!PLANTED',
        input: request(CA_BAYSIDE, [line('ba-line-1', 10000)]),
        expect: fails('rejected', 'bad_input'),
      },
      {
        call: 'calculate',
        account: WEST,
        input: request({ ...CA_BAYSIDE, postalCode: '94105#PLANTED' }, [line('ba-line-2', 10000)]),
        expect: fails('rejected', 'bad_input'),
      },
    ],
  },
  {
    id: 'record-repeat',
    kind: 'transaction',
    calls: [
      {
        call: 'calculate',
        account: WEST,
        input: request(CA_BAYSIDE, [line('ca-line-1', 10000)]),
        expect: calcOk([CA_10000()]),
      },
      {
        call: 'calculate',
        account: WEST,
        input: request(CA_BAYSIDE, [line('ca-line-1', 10000)]),
        expect: calcOk([CA_10000()]),
      },
      {
        call: 'recordTransaction',
        account: WEST,
        input: { calculationOf: 0, reference: 'inv-rr-1001' },
        expect: txOk,
      },
      {
        call: 'recordTransaction',
        account: WEST,
        input: { calculationOf: 0, reference: 'inv-rr-1001' },
        expect: txOk,
        sameAs: 2,
      },
      {
        call: 'recordTransaction',
        account: WEST,
        input: { calculationOf: 1, reference: 'inv-rr-1001' },
        expect: fails('rejected', 'reference_reused'),
      },
    ],
  },
  {
    id: 'record-other-account',
    kind: 'transaction',
    calls: [
      {
        call: 'calculate',
        account: WEST,
        input: request(CA_BAYSIDE, [line('ca-line-1', 10000)]),
        expect: calcOk([CA_10000()]),
      },
      {
        call: 'recordTransaction',
        account: EAST,
        input: { calculationOf: 0, reference: 'inv-ro-1001' },
        expect: fails('rejected', 'calculation_unknown'),
      },
      {
        // The refused record changed nothing: the owner of the calculation records it.
        call: 'recordTransaction',
        account: WEST,
        input: { calculationOf: 0, reference: 'inv-ro-1001' },
        expect: txOk,
      },
    ],
  },
  {
    id: 'reverse-full-repeat',
    kind: 'transaction',
    calls: [
      {
        call: 'calculate',
        account: WEST,
        input: request(CA_BAYSIDE, [line('ca-line-1', 10000)]),
        expect: calcOk([CA_10000()]),
      },
      {
        call: 'recordTransaction',
        account: WEST,
        input: { calculationOf: 0, reference: 'inv-rf-1001' },
        expect: txOk,
      },
      {
        call: 'reverseTransaction',
        account: WEST,
        input: { transactionOf: 1, reference: 'cn-rf-2001' },
        expect: txOk,
      },
      {
        call: 'reverseTransaction',
        account: WEST,
        input: { transactionOf: 1, reference: 'cn-rf-2001' },
        expect: txOk,
        sameAs: 2,
      },
    ],
  },
  {
    id: 'reverse-partial',
    kind: 'transaction',
    calls: [
      {
        call: 'calculate',
        account: WEST,
        input: request(CA_BAYSIDE, [line('rp-line-1', 10000), line('rp-line-2', 2550)]),
        expect: calcOk([caLine('rp-line-1', 10000, 600, 125, 100), CA_2550('rp-line-2')]),
      },
      {
        call: 'recordTransaction',
        account: WEST,
        input: { calculationOf: 0, reference: 'inv-rp-1001' },
        expect: txOk,
      },
      {
        call: 'reverseTransaction',
        account: WEST,
        input: {
          transactionOf: 1,
          reference: 'cn-rp-2001',
          lines: [{ reference: 'rp-line-1', amount: 4000 }],
        },
        expect: txOk,
      },
      {
        // 6000 of the line are left.
        call: 'reverseTransaction',
        account: WEST,
        input: {
          transactionOf: 1,
          reference: 'cn-rp-2002',
          lines: [{ reference: 'rp-line-1', amount: 6001 }],
        },
        expect: fails('rejected', 'amount_exceeds_line'),
      },
      {
        // A full reversal after a partial one is refused.
        call: 'reverseTransaction',
        account: WEST,
        input: { transactionOf: 1, reference: 'cn-rp-2003' },
        expect: fails('rejected', 'already_reversed'),
      },
      {
        call: 'reverseTransaction',
        account: WEST,
        input: {
          transactionOf: 1,
          reference: 'cn-rp-2004',
          lines: [
            { reference: 'rp-line-1', amount: 6000 },
            { reference: 'rp-line-2', amount: 2550 },
          ],
        },
        expect: txOk,
      },
    ],
  },
];

// ---------- the runner ----------

type Answer = TaxCalcAnswer | TaxTransactionAnswer;

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

/** The values a failure detail must never hold: addresses, postal codes, accounts, references. */
function plantedValues(c: TaxCase): string[] {
  const out = new Set<string>();
  for (const call of c.calls) {
    out.add(call.account);
    if (call.call === 'calculate') {
      const { line1, city, postalCode } = call.input.customer;
      for (const v of [line1, city, postalCode]) out.add(v);
      for (const l of call.input.lines) out.add(l.reference);
    } else {
      out.add(call.input.reference);
      if ('calculationId' in call.input) out.add(call.input.calculationId);
      if ('transactionId' in call.input) out.add(call.input.transactionId);
      if (call.call === 'reverseTransaction') {
        for (const l of call.input.lines ?? []) out.add(l.reference);
      }
    }
  }
  out.delete('');
  return [...out];
}

function idOf(answers: readonly Answer[], at: number, field: 'calculationId' | 'transactionId') {
  const a = answers[at] as Record<string, unknown> | undefined;
  const id = a?.[field];
  if (a?.ok !== true || typeof id !== 'string') {
    throw new Error(`the case names call ${at} for its ${field}, which gave none`);
  }
  return id;
}

async function invoke(driver: TaxProvider, call: TaxCaseCall, answers: readonly Answer[]) {
  switch (call.call) {
    case 'calculate':
      return driver.calculate(call.account, call.input);
    case 'recordTransaction': {
      const { reference } = call.input;
      const calculationId =
        'calculationOf' in call.input
          ? idOf(answers, call.input.calculationOf, 'calculationId')
          : call.input.calculationId;
      return driver.recordTransaction(call.account, { calculationId, reference });
    }
    case 'reverseTransaction': {
      const { reference, lines } = call.input;
      const transactionId =
        'transactionOf' in call.input
          ? idOf(answers, call.input.transactionOf, 'transactionId')
          : call.input.transactionId;
      return driver.reverseTransaction(call.account, {
        transactionId,
        reference,
        ...(lines ? { lines } : {}),
      });
    }
  }
}

/** Runs case `c` on one fresh driver of `harness`, each call in order, and checks every answer. */
export async function runSharedCase(harness: TaxCaseHarness, c: TaxCase): Promise<void> {
  const driver = await harness.make();
  const planted = plantedValues(c);
  const answers: Answer[] = [];
  const ids: (string | null)[] = [];
  for (const [i, call] of c.calls.entries()) {
    if (call.down) await harness.down();
    const answer: Answer = await invoke(driver, call, answers);
    answers.push(answer);
    const where = `${c.id}, call ${i} (${call.call})`;
    if (!call.expect.ok) {
      expect(answer.ok, `${where} must fail`).toBe(false);
      if (answer.ok) continue;
      expect(answer.kind, `${where}: ${answer.detail}`).toBe(call.expect.kind);
      expect(typeof answer.detail, where).toBe('string');
      expect(answer.detail.length, `${where}: an empty detail`).toBeGreaterThan(0);
      for (const value of planted) {
        expect(answer.detail.includes(value), `${where}: the detail holds a planted value`).toBe(
          false,
        );
      }
      ids.push(null);
      continue;
    }
    expect(answer.ok, `${where}: ${answer.ok ? '' : `${answer.kind} ${answer.detail}`}`).toBe(true);
    if (!answer.ok) continue;
    let id: string;
    if (call.call === 'calculate') {
      expect('calculationId' in answer, where).toBe(true);
      const calc = answer as Extract<TaxCalcAnswer, { ok: true }>;
      id = calc.calculationId;
      expect(id, where).toMatch(/^taxcalc_/);
      expect(calc.expiresAt, where).toMatch(ISO_TIME);
      expect(Date.parse(calc.expiresAt), `${where}: expiresAt after the tax date`).toBeGreaterThan(
        Date.parse(`${call.input.taxDate}T00:00:00Z`),
      );
      expect(calc, where).toEqual({ ...call.expect, calculationId: id, expiresAt: calc.expiresAt });
    } else {
      expect('transactionId' in answer, where).toBe(true);
      id = (answer as { transactionId: string }).transactionId;
      expect(id, where).toMatch(/^tax_/);
      expect(answer, where).toEqual({ ...call.expect, transactionId: id });
    }
    if (call.sameAs !== undefined) {
      expect(id, `${where}: the id of call ${call.sameAs}`).toBe(ids[call.sameAs]);
    } else {
      for (const [j, earlier] of ids.entries()) {
        if (earlier !== null) expect(id, `${where}: a new id, not call ${j}'s`).not.toBe(earlier);
      }
    }
    ids.push(id);
  }
}
