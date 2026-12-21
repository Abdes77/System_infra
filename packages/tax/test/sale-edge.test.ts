// Edge probes of `src/sale.ts` and `src/nexus.ts` (T15JS06): inputs a JavaScript caller can really
// send (`NaN`, `-0`, `Infinity`, `2 ** 53`, numeric strings, odd white space and digits, other
// case, holes, extra properties, getters, a `find` that throws or answers oddly). Each answer is
// the one autobuild/steps/T15J-contract.md states; where it states none, the safe one (refuse
// rather than guess), named under `Settled details:` in the T15JS06 report. Runs in the `browser`
// project of vitest.config.ts (happy-dom).
import { describe, expect, it } from 'vitest';
import { determineTax } from '../src/determine.ts';
import { type NexusRuleInput, type NexusTotal, nexusPeriod, nexusStatus } from '../src/nexus.ts';
import { determineSaleTax, type SaleTaxInput, type SaleTaxResult } from '../src/sale.ts';
import { type CaseFindBy, codeById, findIn } from './determine-cases.ts';
import { SALE_CODES } from './sale-cases.ts';

type Obj = Record<string, unknown>;
type Call = [string, CaseFindBy];

const ST = codeById(SALE_CODES, 'US-US_ST');
const NT = codeById(SALE_CODES, 'US-US_NT');
const S25 = codeById(SALE_CODES, 'SE-S25');
const SE_K = codeById(SALE_CODES, 'SE-K');

function recording(answer: (country: string, by: CaseFindBy) => unknown = findIn(SALE_CODES)) {
  const calls: Call[] = [];
  const find = (country: string, by: CaseFindBy) => {
    calls.push([country, by]);
    return answer(country, by);
  };
  return { calls, find };
}

/** A US sale that goes to the provider: a California buyer of a seller registered there. */
function usInput(over: { seller?: Obj; buyer?: Obj; item?: Obj; rest?: Obj } = {}): SaleTaxInput {
  return {
    seller: {
      country: 'US',
      regime: 'us_sales_tax',
      registrations: [{ country: 'US', region: 'CA', scheme: 'us_sales_tax' }],
      ...over.seller,
    },
    buyer: {
      country: 'US',
      region: 'CA',
      postalCode: '94105',
      vatNumber: null,
      vatValid: null,
      ...over.buyer,
    },
    item: { supply: 'goods', taxClass: null, regionHasSalesTax: true, ...over.item },
    chosen: ST,
    find: findIn(SALE_CODES),
    ...over.rest,
  } as SaleTaxInput;
}

/** An EU sale: Swedish goods to a German business with a checked number (intra_eu_goods). */
function euInput(over: { seller?: Obj; buyer?: Obj; item?: Obj; rest?: Obj } = {}): SaleTaxInput {
  return {
    seller: {
      country: 'SE',
      regime: 'eu_vat',
      registrations: [{ country: 'SE', scheme: 'vat' }],
      ...over.seller,
    },
    buyer: {
      country: 'DE',
      region: null,
      postalCode: null,
      vatNumber: 'DE123456789',
      vatValid: true,
      ...over.buyer,
    },
    item: { supply: 'goods', taxClass: null, ...over.item },
    chosen: S25,
    find: findIn(SALE_CODES),
    ...over.rest,
  } as SaleTaxInput;
}

const PROVIDER: SaleTaxResult = {
  ok: true,
  engine: 'provider',
  jurisdiction: { country: 'US', region: 'CA', postalCode: '94105' },
  taxClass: null,
  reason: 'us_destination',
};

/** The error class `run` throws, or `'no error'`. */
function thrown(run: () => unknown): string {
  try {
    run();
    return 'no error';
  } catch (error) {
    return (error as Error).name;
  }
}

const RULE: NexusRuleInput = {
  salesThreshold: 10_000_000,
  transactionThreshold: 200,
  combine: 'or',
  period: 'previous_calendar_year',
};
const RANGE_2025 = { from: '2025-01-01', to: '2025-12-31' };
const total = (sales: unknown, transactions: unknown, range: unknown = RANGE_2025) =>
  ({ range, sales, transactions }) as NexusTotal;
const rule = (over: Obj) => ({ ...RULE, ...over }) as NexusRuleInput;

describe('nexusStatus: numbers a JavaScript caller can send', () => {
  it('refuses NaN as a threshold, sales or transactions (RangeError)', () => {
    expect(thrown(() => nexusStatus(rule({ salesThreshold: Number.NaN }), []))).toBe('RangeError');
    expect(thrown(() => nexusStatus(rule({ transactionThreshold: Number.NaN }), []))).toBe(
      'RangeError',
    );
    expect(thrown(() => nexusStatus(RULE, [total(Number.NaN, 0)]))).toBe('RangeError');
    expect(thrown(() => nexusStatus(RULE, [total(0, Number.NaN)]))).toBe('RangeError');
  });

  it('reads -0 as 0 in a threshold, sales and transactions', () => {
    const zero = nexusStatus(rule({ salesThreshold: 0, transactionThreshold: null }), [
      total(0, 0),
    ]);
    const negZero = nexusStatus(rule({ salesThreshold: -0, transactionThreshold: null }), [
      total(-0, -0),
    ]);
    expect(negZero).toEqual(zero);
    expect(negZero.reached).toBe(true);
    expect(
      nexusStatus(rule({ salesThreshold: null, transactionThreshold: -0 }), [total(5, -0)]).reached,
    ).toBe(true);
    expect(
      nexusStatus(rule({ salesThreshold: 1, transactionThreshold: null }), [total(-0, 0)]).reached,
    ).toBe(false);
  });

  it('refuses Infinity and -Infinity everywhere (RangeError)', () => {
    for (const v of [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(thrown(() => nexusStatus(rule({ salesThreshold: v }), []))).toBe('RangeError');
      expect(thrown(() => nexusStatus(rule({ transactionThreshold: v }), []))).toBe('RangeError');
      expect(thrown(() => nexusStatus(RULE, [total(v, 0)]))).toBe('RangeError');
      expect(thrown(() => nexusStatus(RULE, [total(0, v)]))).toBe('RangeError');
    }
  });

  it('refuses 2 ** 53 (not a safe integer) and accepts 2 ** 53 - 1', () => {
    const big = 2 ** 53;
    expect(thrown(() => nexusStatus(rule({ salesThreshold: big }), []))).toBe('RangeError');
    expect(thrown(() => nexusStatus(rule({ transactionThreshold: big }), []))).toBe('RangeError');
    expect(thrown(() => nexusStatus(RULE, [total(big, 0)]))).toBe('RangeError');
    expect(thrown(() => nexusStatus(RULE, [total(-big, 0)]))).toBe('RangeError');
    expect(thrown(() => nexusStatus(RULE, [total(0, big)]))).toBe('RangeError');
    const safe = Number.MAX_SAFE_INTEGER;
    expect(
      nexusStatus(rule({ salesThreshold: safe, transactionThreshold: null }), [total(safe, 0)])
        .reached,
    ).toBe(true);
  });

  it('refuses numeric strings as thresholds, sales and transactions (RangeError)', () => {
    for (const v of ['100', '0', ' 1 ', '1e3']) {
      expect(thrown(() => nexusStatus(rule({ salesThreshold: v }), []))).toBe('RangeError');
      expect(thrown(() => nexusStatus(rule({ transactionThreshold: v }), []))).toBe('RangeError');
      expect(thrown(() => nexusStatus(RULE, [total(v, 0)]))).toBe('RangeError');
      expect(thrown(() => nexusStatus(RULE, [total(0, v)]))).toBe('RangeError');
    }
  });

  it('counts -0 sales as reaching a sales threshold of 0', () => {
    const range = { from: '2025-01-01', to: '2025-12-31' };
    const answer = nexusStatus(rule({ salesThreshold: 0, transactionThreshold: null }), [
      total(-0, 0, range),
    ]);
    expect(answer.reached).toBe(true);
    expect(answer.range).toBe(range);
  });
});

describe('nexusStatus: ranges and totals', () => {
  it('accepts a range of one day (from === to)', () => {
    const range = { from: '2026-02-28', to: '2026-02-28' };
    const answer = nexusStatus(RULE, [total(10_000_000, 0, range)]);
    expect(answer).toEqual({ reached: true, range });
    expect(answer.range).toBe(range);
  });

  it('evaluates 1,000 totals in order and checks every one first', () => {
    const totals: NexusTotal[] = [];
    for (let i = 0; i < 1000; i++) {
      totals.push(total(i === 640 || i === 900 ? 10_000_000 : i, 0, { ...RANGE_2025 }));
    }
    const answer = nexusStatus(RULE, totals);
    expect(answer.reached).toBe(true);
    expect(answer.range).toBe(totals[640]?.range);
    const none = totals.map((t) => total(1, 1, t.range));
    expect(nexusStatus(RULE, none)).toEqual({ reached: false, range: null });
    const lastBad = [
      ...totals.slice(0, 999),
      total(0, 0, { from: '2025-13-01', to: '2025-12-31' }),
    ];
    expect(thrown(() => nexusStatus(RULE, lastBad))).toBe('RangeError');
  });

  it('refuses a hole before checking any total (TypeError, even after a malformed range)', () => {
    const sparse: NexusTotal[] = [total(0, 0, { from: 'x', to: 'y' })];
    sparse.length = 3;
    sparse[2] = total(0, 0);
    expect(thrown(() => nexusStatus(RULE, sparse))).toBe('TypeError');
    // An entry that is there but undefined is "not an object": still TypeError, in order.
    expect(thrown(() => nexusStatus(RULE, [total(0, 0), undefined as unknown as NexusTotal]))).toBe(
      'TypeError',
    );
  });

  it('reads each total once: a getter cannot pass the checks and be evaluated differently', () => {
    let reads = 0;
    const tricky = {
      range: RANGE_2025,
      transactions: 0,
      get sales() {
        reads += 1;
        return reads === 1 ? 0 : 99_999_999;
      },
    } as unknown as NexusTotal;
    expect(nexusStatus(RULE, [tricky])).toEqual({ reached: false, range: null });
    expect(reads).toBe(1);
  });
});

describe('days a JavaScript caller can send', () => {
  const bad = [
    ' 2026-01-01',
    '2026-01-01 ',
    '2026-01-01\n',
    '\u00a02026-01-01',
    '２０２６-01-01',
    '2026-０1-01',
    '+2026-01-01',
    '-2026-01-01',
    '2026-+1-01',
    '2026-1-01',
    '2026-01-1',
    '2026/01/01',
  ];

  it('refuses days with white space, full-width digits or a sign (RangeError)', () => {
    for (const day of bad) {
      expect(thrown(() => nexusPeriod({ period: 'rolling_12_months' }, day))).toBe('RangeError');
      expect(thrown(() => nexusStatus(RULE, [total(0, 0, { from: day, to: '2026-12-31' })]))).toBe(
        'RangeError',
      );
      expect(thrown(() => nexusStatus(RULE, [total(0, 0, { from: '2026-01-01', to: day })]))).toBe(
        'RangeError',
      );
    }
  });

  it('answers new arrays of new objects on every call', () => {
    const a = nexusPeriod({ period: 'current_or_previous_calendar_year' }, '2026-12-20');
    const b = nexusPeriod({ period: 'current_or_previous_calendar_year' }, '2026-12-20');
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
    expect(a[0]).not.toBe(b[0]);
    expect(a[1]).not.toBe(b[1]);
    const empty = nexusStatus(RULE, []);
    expect(empty).not.toBe(nexusStatus(RULE, []));
  });
});

describe('determineSaleTax: words in other case or with white space', () => {
  it('refuses a regime in other case or with white space (RangeError)', () => {
    for (const regime of ['EU_VAT', 'Us_Sales_Tax', ' eu_vat', 'us_sales_tax ', 'eu-vat']) {
      expect(thrown(() => determineSaleTax(usInput({ seller: { regime } })))).toBe('RangeError');
    }
  });

  it('refuses a registration scheme in other case or with white space (RangeError)', () => {
    for (const scheme of ['VAT', 'Oss', ' oss', 'us_sales_tax\t']) {
      const registrations = [{ country: 'SE', scheme }];
      expect(thrown(() => determineSaleTax(euInput({ seller: { registrations } })))).toBe(
        'RangeError',
      );
    }
  });

  it('refuses a supply in other case or with white space (RangeError)', () => {
    for (const supply of ['Goods', 'SERVICES', ' goods', 'services\n', 'good']) {
      expect(thrown(() => determineSaleTax(usInput({ item: { supply } })))).toBe('RangeError');
      expect(thrown(() => determineSaleTax(euInput({ item: { supply } })))).toBe('RangeError');
    }
  });
});

describe('determineSaleTax: shapes a JavaScript caller can send', () => {
  it("accepts a shape-valid region 'XX' (the pack checks real states)", () => {
    const registered = usInput({
      seller: { registrations: [{ country: 'US', region: 'XX', scheme: 'us_sales_tax' }] },
      buyer: { region: 'XX' },
    });
    expect(determineSaleTax(registered)).toEqual({
      ...PROVIDER,
      jurisdiction: { country: 'US', region: 'XX', postalCode: '94105' },
    });
    expect(determineSaleTax(usInput({ buyer: { region: 'XX' } }))).toEqual({
      ok: true,
      engine: 'none',
      code: NT,
      reason: 'us_not_registered',
    });
  });

  it('refuses a registrations array with a hole (TypeError) in both regimes', () => {
    const holed = (first: Obj): unknown[] => {
      const list: unknown[] = [first];
      list.length = 2;
      return list;
    };
    const us = usInput({
      seller: { registrations: holed({ country: 'US', region: 'CA', scheme: 'us_sales_tax' }) },
    });
    const eu = euInput({ seller: { registrations: holed({ country: 'SE', scheme: 'vat' }) } });
    expect(thrown(() => determineSaleTax(us))).toBe('TypeError');
    expect(thrown(() => determineSaleTax(eu))).toBe('TypeError');
  });

  it('ignores extra properties on the registrations array and its entries', () => {
    const usList = Object.assign(
      [{ country: 'US', region: 'CA', scheme: 'us_sales_tax', validFrom: '2020-01-01', id: 7 }],
      { note: 'extra' },
    );
    expect(determineSaleTax(usInput({ seller: { registrations: usList } }))).toEqual(PROVIDER);
    const euList = Object.assign([{ country: 'SE', scheme: 'oss', region: null, extra: true }], {
      note: 'extra',
    });
    const consumer = { vatNumber: null, vatValid: null };
    const plain = recording();
    const odd = recording();
    const a = determineSaleTax(
      euInput({
        seller: { registrations: [{ country: 'SE', scheme: 'oss' }] },
        buyer: consumer,
        rest: { find: plain.find },
      }),
    );
    const b = determineSaleTax(
      euInput({ seller: { registrations: euList }, buyer: consumer, rest: { find: odd.find } }),
    );
    expect(b).toEqual(a);
    expect(b).toMatchObject({ ok: true, engine: 'pack', reason: 'oss' });
    expect(odd.calls).toEqual(plain.calls);
  });

  it('ignores extra properties on the input and its parts', () => {
    const odd = usInput({
      seller: { name: 'Acme', regimeSince: 2020 },
      buyer: { city: 'San Francisco', email: 'x@example.com' },
      item: { quantity: 3, taxClassName: 'General' },
      rest: { tenantId: 't1', day: '2026-12-20', provider: 'stripe' },
    });
    expect(determineSaleTax(odd)).toEqual(PROVIDER);
    const eu = euInput({ rest: { extra: [1, 2, 3] }, buyer: { region: 'whatever' } });
    expect(determineSaleTax(eu)).toEqual({
      ok: true,
      engine: 'pack',
      code: SE_K,
      reason: 'intra_eu_goods',
    });
  });

  it('lets an error thrown by find pass through unchanged', () => {
    const failure = new Error('database down');
    const odd = { not: 'an Error' };
    for (const error of [failure, odd]) {
      const find = () => {
        throw error;
      };
      const caught = (input: SaleTaxInput): unknown => {
        try {
          determineSaleTax(input);
        } catch (e) {
          return e;
        }
        return 'no error';
      };
      // eu_vat: through determineTax; us_sales_tax: the NT lookup of an engine 'none' answer.
      expect(caught(euInput({ rest: { find } }))).toBe(error);
      expect(caught(usInput({ item: { regionHasSalesTax: false }, rest: { find } }))).toBe(error);
      expect(caught(usInput({ buyer: { country: 'CA', region: null }, rest: { find } }))).toBe(
        error,
      );
      // A provider answer never calls find, so a failing find changes nothing there.
      expect(determineSaleTax(usInput({ rest: { find } }))).toEqual(PROVIDER);
    }
  });

  it('returns a non-object answer of find as given, as determineTax does', () => {
    for (const odd of [42, 'US_NT', true, 0, '']) {
      const find = () => odd;
      const eu = euInput({ rest: { find } });
      const direct = determineTax({
        seller: { country: 'SE', registrations: [{ country: 'SE', scheme: 'vat' }] },
        buyer: { country: 'DE', vatNumber: 'DE123456789', vatValid: true },
        supply: 'goods',
        chosen: S25,
        find: find as unknown as SaleTaxInput['find'],
      });
      expect(direct).toEqual({ ok: true, code: odd, reason: 'intra_eu_goods' });
      expect(determineSaleTax(eu)).toEqual({
        ok: true,
        engine: 'pack',
        code: odd,
        reason: 'intra_eu_goods',
      });
      expect(
        determineSaleTax(usInput({ item: { regionHasSalesTax: false }, rest: { find } })),
      ).toEqual({ ok: true, engine: 'none', code: odd, reason: 'us_no_sales_tax' });
    }
    // undefined reads as null on both sides.
    const none = () => undefined;
    expect(
      determineSaleTax(usInput({ item: { regionHasSalesTax: false }, rest: { find: none } })),
    ).toEqual({ ok: true, engine: 'none', code: null, reason: 'us_no_sales_tax' });
    expect(determineSaleTax(euInput({ rest: { find: none } }))).toEqual({
      ok: false,
      issue: 'no_code_for_category',
    });
  });

  it('reads a getter on buyer.region once, with the same answer as a plain field', () => {
    let reads = 0;
    const buyer = {
      country: 'US',
      postalCode: '94105',
      vatNumber: null,
      vatValid: null,
      get region() {
        reads += 1;
        return 'CA';
      },
    };
    const input = { ...usInput(), buyer } as SaleTaxInput;
    expect(determineSaleTax(input)).toEqual(PROVIDER);
    expect(reads).toBe(1);
    expect(determineSaleTax(input)).toEqual(determineSaleTax(usInput()));
    expect(reads).toBe(2);
  });

  it('decides on the value a changing getter gave once, never a later one', () => {
    // First read null (so the state's flag is not checked), later reads a registered state: the
    // line must not reach the provider with no flag.
    let reads = 0;
    const buyer = {
      country: 'US',
      postalCode: '94105',
      vatNumber: null,
      vatValid: null,
      get region() {
        reads += 1;
        return reads === 1 ? null : 'CA';
      },
    };
    const item = { supply: 'goods', taxClass: null };
    const input = { ...usInput(), buyer, item } as SaleTaxInput;
    expect(determineSaleTax(input)).toEqual({ ok: false, issue: 'buyer_region_required' });
    expect(reads).toBe(1);
    // A flag that is valid at its check and then changes does not change the answer either.
    let flagReads = 0;
    const flagItem = {
      supply: 'goods',
      taxClass: null,
      get regionHasSalesTax() {
        flagReads += 1;
        return flagReads === 1 ? false : true;
      },
    };
    const flagged = { ...usInput(), item: flagItem } as SaleTaxInput;
    expect(determineSaleTax(flagged)).toEqual({
      ok: true,
      engine: 'none',
      code: NT,
      reason: 'us_no_sales_tax',
    });
    expect(flagReads).toBe(1);
  });

  it("reads a tax class id in another case ('Digital_Goods') as not digital", () => {
    const toEuConsumer = (taxClass: string) =>
      usInput({
        buyer: { country: 'DE', region: null, postalCode: null },
        item: { supply: 'services', taxClass },
      });
    expect(determineSaleTax(toEuConsumer('digital_goods'))).toEqual({
      ok: false,
      issue: 'regime_not_supported',
    });
    for (const taxClass of ['Digital_Goods', 'DIGITAL_GOODS', 'Software_As_A_Service']) {
      expect(determineSaleTax(toEuConsumer(taxClass))).toEqual({
        ok: true,
        engine: 'none',
        code: NT,
        reason: 'us_export',
      });
    }
    // Inside the US the class goes to the provider exactly as given.
    expect(determineSaleTax(usInput({ item: { taxClass: 'Digital_Goods' } }))).toEqual({
      ...PROVIDER,
      taxClass: 'Digital_Goods',
    });
  });

  it("answers new objects on each call that never share the input's parts", () => {
    const inputs = [
      usInput(),
      usInput({ item: { regionHasSalesTax: false } }),
      usInput({ buyer: { region: null } }),
      euInput(),
    ];
    for (const input of inputs) {
      const a = determineSaleTax(input);
      const b = determineSaleTax(input);
      expect(a).toEqual(b);
      expect(a).not.toBe(b);
      if (a.ok && a.engine === 'provider' && b.ok && b.engine === 'provider') {
        expect(a.jurisdiction).not.toBe(b.jurisdiction);
      }
      // No object of the answer but the code `find` gave is a part of the input.
      const parts: unknown[] = [
        input,
        input.seller,
        input.seller.registrations,
        ...input.seller.registrations,
        input.buyer,
        input.item,
        input.chosen,
      ];
      for (const value of Object.values(a)) {
        if (
          typeof value === 'object' &&
          value !== null &&
          value !== (a as { code?: unknown }).code
        ) {
          expect(parts.includes(value)).toBe(false);
        }
      }
    }
  });

  it("leaves the input's registrations array as given and outside the answer", () => {
    const registrations = [{ country: 'SE', scheme: 'oss' as const }];
    const input = euInput({
      seller: { registrations },
      buyer: { vatNumber: null, vatValid: null },
    });
    const before = JSON.stringify(input.seller.registrations);
    const answer = determineSaleTax(input);
    expect(answer).toMatchObject({ ok: true, engine: 'pack', reason: 'oss' });
    expect(input.seller.registrations).toBe(registrations);
    expect(JSON.stringify(registrations)).toBe(before);
    expect(Object.values(answer).includes(registrations)).toBe(false);
  });
});
