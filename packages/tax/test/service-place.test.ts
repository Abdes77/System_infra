// The place of a service to a consumer in another member state, and the warnings of rule 4
// (design part 15, D11). The law as read on 24 December 2026 is cited in docs/DECISIONS.md,
// "Repair of T15T: services and the one-stop shop": a general service to a consumer is taxed
// where the supplier is (VAT directive, Article 45); telecommunication, broadcasting and
// electronic services where the consumer lives (Article 58); goods sent to a consumer where the
// transport ends (Article 33).
//
// The rules know less than the law asks for, so the answers assume: the goods leave the seller's
// own state, sent by the seller; the seller is established there only and gives its services from
// there; without an `oss` registration it is under the EUR 10,000 of Article 59c and has not opted.
// Where a sale may be otherwise a warning says so, or docs/DECISIONS.md and autobuild/FINDINGS.md
// (TOSS-F3 to TOSS-F7) do.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  type DetermineInput,
  type DetermineResult,
  determineSaleTax,
  determineTax,
  EU_COUNTRIES,
  type SaleTaxInput,
  TAX_CATEGORIES,
  type TaxCodeInfo,
} from '../src/index.ts';
import { codeById, findIn, TAX_CODES } from './determine-cases.ts';

const RUNS = { numRuns: 3000 };
const find = findIn(TAX_CODES) as DetermineInput['find'];
const code = (id: string) => codeById(TAX_CODES, id) as TaxCodeInfo;
const oss = (country: string) => ({ country, scheme: 'oss' as const });
const vat = (country: string) => ({ country, scheme: 'vat' as const });

const RATE = 'rate_class_from_other_country';
const LOCAL = 'local_registration_not_used';
const NO_OSS = 'no_oss_registration';

type Reg = DetermineInput['seller']['registrations'][number];

function ask(
  seller: string,
  registrations: Reg[],
  buyer: string,
  supply: 'goods' | 'services',
  chosen: string,
  servicePlace?: 'supplier' | 'customer',
): DetermineInput {
  return {
    seller: { country: seller, registrations },
    buyer: { country: buyer, vatNumber: null, vatValid: null },
    supply,
    ...(servicePlace === undefined ? {} : { servicePlace }),
    chosen: code(chosen),
    find,
  };
}

/** The same question put to `determineSaleTax`, without the member `engine` of its answer. */
function askSale(input: DetermineInput): unknown {
  const { servicePlace, supply, buyer, seller } = input;
  const sale: SaleTaxInput = {
    seller: { ...seller, regime: 'eu_vat' },
    buyer: { ...buyer, region: null, postalCode: null },
    item: { supply, taxClass: null, ...(servicePlace === undefined ? {} : { servicePlace }) },
    chosen: input.chosen,
    find: input.find,
  };
  const { engine, ...rest } = determineSaleTax(sale) as { engine?: string };
  if ((rest as { ok?: boolean }).ok) expect(engine).toBe('pack');
  return rest;
}

/** Both functions give exactly this answer; without `warnings` the answer has no such member. */
function expectAnswer(
  input: DetermineInput,
  id: string,
  reason: string,
  warnings?: readonly string[],
): void {
  const want = {
    ok: true,
    code: code(id),
    reason,
    ...(warnings === undefined ? {} : { warnings }),
  };
  expect(determineTax(input)).toStrictEqual(want);
  expect(askSale(input)).toStrictEqual(want);
}

describe('point 1: where a service to a consumer in another member state is taxed', () => {
  // seller, buyer, the seller's code, the buyer country's code of the same rate class
  const PAIRS = [
    ['SE', 'DE', 'SE-S25', 'DE-S19'],
    ['FR', 'SE', 'FR-S20', 'SE-S25'],
    ['DE', 'FI', 'DE-S19', 'FI-S25_5'],
  ] as const;

  it.each(PAIRS)('%s to %s: a general service keeps the VAT of the seller, OSS or not', (...p) => {
    const [seller, buyer, own] = p;
    expectAnswer(ask(seller, [oss(seller)], buyer, 'services', own), own, 'domestic');
    expectAnswer(ask(seller, [oss(seller)], buyer, 'services', own, 'supplier'), own, 'domestic');
    expectAnswer(ask(seller, [], buyer, 'services', own), own, 'domestic');
  });

  it.each(PAIRS)('%s to %s: a service taxed at the customer goes to the one-stop shop', (...p) => {
    const [seller, buyer, own, there] = p;
    const input = ask(seller, [oss(seller)], buyer, 'services', own, 'customer');
    expectAnswer(input, there, 'oss', [RATE]);
  });

  it.each(PAIRS)('%s to %s: without OSS a service taxed at the customer stays domestic', (...p) => {
    // Right for a telecommunication, broadcasting or electronic service of a seller under the
    // EUR 10,000; not for work on a house there, for example. Hence the warning.
    const [seller, buyer, own] = p;
    const input = ask(seller, [], buyer, 'services', own, 'customer');
    expectAnswer(input, own, 'domestic', [NO_OSS]);
    const local = ask(seller, [vat(buyer)], buyer, 'services', own, 'customer');
    expectAnswer(local, own, 'domestic', [NO_OSS, LOCAL]);
  });

  it('a general service looks up no code of the buyer country', () => {
    const never: DetermineInput['find'] = () => {
      throw new Error('find must not be called');
    };
    const input = { ...ask('SE', [oss('SE')], 'AT', 'services', 'SE-S25'), find: never };
    expectAnswer(input, 'SE-S25', 'domestic');
  });

  it('a service taxed at the customer in a country without the code is refused', () => {
    const input = ask('SE', [oss('SE')], 'PL', 'services', 'SE-S12', 'customer');
    expect(determineTax(input)).toStrictEqual({ ok: false, issue: 'no_code_for_country' });
    expect(askSale(input)).toStrictEqual({ ok: false, issue: 'no_code_for_country' });
  });

  it('refuses any other value of servicePlace, for goods and for every rule', () => {
    const inputs = [
      ask('SE', [oss('SE')], 'DE', 'services', 'SE-S25'),
      ask('SE', [], 'SE', 'goods', 'SE-S25'),
      ask('SE', [], 'US', 'services', 'SE-E'),
    ];
    for (const input of inputs) {
      for (const bad of ['Customer', 'buyer', '', ' customer', null, 0, true, {}, ['customer']]) {
        const wrong = { ...input, servicePlace: bad as unknown as 'customer' };
        expect(() => determineTax(wrong)).toThrow(RangeError);
        expect(() => askSale(wrong)).toThrow(RangeError);
      }
      // Present but undefined is the same as absent.
      const absent = { ...input, servicePlace: undefined } as unknown as DetermineInput;
      expect(determineTax(absent)).toStrictEqual(determineTax(input));
    }
  });

  it('determineSaleTax refuses it for a US seller too, and reads it once', () => {
    const us = {
      seller: { country: 'US', regime: 'us_sales_tax', registrations: [] },
      buyer: { country: 'DE', region: null, postalCode: null, vatNumber: null, vatValid: null },
      item: { supply: 'services', taxClass: null, servicePlace: 'there' },
      chosen: code('SE-S25'),
      find,
    } as unknown as SaleTaxInput;
    expect(() => determineSaleTax(us)).toThrow(RangeError);

    let reads = 0;
    const base = ask('SE', [oss('SE')], 'DE', 'services', 'SE-S25');
    const item = {
      supply: 'services' as const,
      taxClass: null,
      get servicePlace() {
        reads += 1;
        return reads === 1 ? ('customer' as const) : ('nonsense' as 'customer');
      },
    };
    const sale: SaleTaxInput = {
      seller: { ...base.seller, regime: 'eu_vat' },
      buyer: { ...base.buyer, region: null, postalCode: null },
      item,
      chosen: base.chosen,
      find,
    };
    expect(determineSaleTax(sale)).toMatchObject({ ok: true, reason: 'oss' });
    expect(reads).toBe(1);
  });
});

describe('point 2: a code found by rate class in another country is marked', () => {
  it.each([
    // Swedish food at 6 % finds Finland's 10 %, though food there has the other reduced rate.
    ['SE', 'FI', 'SE-S6', 'FI-S10'],
    ['SE', 'FR', 'SE-S12', 'FR-S10'],
    ['FR', 'IE', 'FR-S5_5', 'IE-S9'],
    // The standard class too: what is standard here may have a reduced rate there.
    ['SE', 'DE', 'SE-S25', 'DE-S19'],
  ])('goods %s to %s, %s answers %s with the warning', (seller, buyer, own, there) => {
    expectAnswer(ask(seller, [oss(seller)], buyer, 'goods', own), there, 'oss', [RATE]);
  });
});

describe('point 3: a registration in the buyer country that the rules do not use', () => {
  it.each([
    ['SE', 'DE', 'SE-S25'],
    ['FR', 'IE', 'FR-S10'],
  ])('goods %s to %s without OSS keep the seller code %s, with the warning', (...p) => {
    const [seller, buyer, own] = p;
    const input = ask(seller, [vat(seller), vat(buyer)], buyer, 'goods', own);
    expectAnswer(input, own, 'domestic', [LOCAL]);
  });

  it.each([
    ['SE', 'DE', 'SE-S12', 'DE-S7'],
    ['FR', 'FI', 'FR-S20', 'FI-S25_5'],
  ])('goods %s to %s next to OSS carry both warnings, in this order', (...p) => {
    const [seller, buyer, own, there] = p;
    const input = ask(seller, [vat(buyer), oss(seller)], buyer, 'goods', own);
    expectAnswer(input, there, 'oss', [RATE, LOCAL]);
  });

  it('a general service carries it too: the service may be given from an office there', () => {
    const input = ask('SE', [oss('SE'), vat('DE')], 'DE', 'services', 'SE-S25');
    expectAnswer(input, 'SE-S25', 'domestic', [LOCAL]);
  });

  it('no warning for a registration at home, in a third state, or for the OSS one itself', () => {
    const plain = ask('SE', [vat('SE'), vat('FR')], 'DE', 'goods', 'SE-S25');
    expectAnswer(plain, 'SE-S25', 'domestic');
    const ossThere = ask('SE', [oss('DE')], 'DE', 'goods', 'SE-S25');
    expectAnswer(ossThere, 'DE-S19', 'oss', [RATE]);
  });

  it('without OSS, none on a line with a code of the country where the seller is registered', () => {
    const registered = [vat('DE')];
    expectAnswer(ask('SE', registered, 'DE', 'goods', 'DE-S19'), 'DE-S19', 'domestic');
    const service = ask('SE', registered, 'DE', 'services', 'DE-S19', 'customer');
    expectAnswer(service, 'DE-S19', 'domestic');
    // Not registered there either: that VAT could be declared nowhere.
    const nowhere = ask('SE', [], 'DE', 'services', 'DE-S19', 'customer');
    expectAnswer(nowhere, 'DE-S19', 'domestic', [NO_OSS]);
    // A code of a third state settles nothing.
    const third = ask('SE', registered, 'DE', 'services', 'FR-S20', 'customer');
    expectAnswer(third, 'FR-S20', 'domestic', [NO_OSS, LOCAL]);
  });

  it('with OSS such a line keeps them: the answer still goes to the one-stop shop', () => {
    const input = ask('SE', [oss('SE'), vat('DE')], 'DE', 'goods', 'DE-S19');
    expectAnswer(input, 'DE-S19', 'oss', [RATE, LOCAL]);
    // A general service does not go there, so its line is settled as without OSS.
    const general = ask('SE', [oss('SE'), vat('DE')], 'DE', 'services', 'DE-S19');
    expectAnswer(general, 'DE-S19', 'domestic');
  });

  it('goods to a consumer in Northern Ireland carry it as in a member state', () => {
    const input = ask('SE', [vat('XI')], 'XI', 'goods', 'SE-S25');
    expectAnswer(input, 'SE-S25', 'domestic', [LOCAL]);
  });

  it('gives a new list on every call', () => {
    const input = ask('SE', [vat('DE')], 'DE', 'goods', 'SE-S25');
    const first = determineTax(input) as { warnings: string[] };
    first.warnings.push('changed');
    expect(determineTax(input)).toMatchObject({ warnings: [LOCAL] });
  });
});

describe('outside rule 4: no warning, and servicePlace changes nothing', () => {
  const number = { vatNumber: 'DE123456789', vatValid: true };
  const none = { vatNumber: null, vatValid: null };
  // Every seller holds `oss` and a `vat` registration in the buyer's country.
  it.each([
    ['1: a chosen E line', 'SE', { country: 'DE', ...none }, 'services', 'SE-E', 'SE-E', 'chosen'],
    ['2: at home', 'SE', { country: 'SE', ...none }, 'services', 'SE-S25', 'SE-S25', 'domestic'],
    ['3: goods, a business', 'SE', { country: 'DE', ...number }, 'goods', 'SE-S25', 'SE-K', null],
    [
      '3: a service, a business',
      'SE',
      { country: 'DE', ...number },
      'services',
      'SE-S25',
      'SE-AE',
      null,
    ],
    // Kept as it was; by Articles 58 and 59 much of this owes no EU VAT (TOSS-F6).
    [
      '5: a service, US consumer',
      'SE',
      { country: 'US', ...none },
      'services',
      'SE-S25',
      'SE-S25',
      'domestic',
    ],
    [
      '5: a service, US business',
      'SE',
      { country: 'US', ...number },
      'services',
      'SE-S25',
      'SE-O',
      'outside_scope',
    ],
    [
      '5: goods, US consumer',
      'SE',
      { country: 'US', ...none },
      'goods',
      'SE-S25',
      'SE-G',
      'export',
    ],
    [
      '6: goods, a seller outside the EU',
      'NO',
      { country: 'DE', ...none },
      'goods',
      'NO-S25',
      'NO-S25',
      'domestic',
    ],
    [
      '6: a service, a seller outside the EU',
      'NO',
      { country: 'DE', ...none },
      'services',
      'NO-S25',
      'NO-S25',
      'domestic',
    ],
  ] as const)('%s', (_why, seller, buyer, supply, chosen, expected, reason) => {
    const base = ask(seller, [oss('SE'), vat(buyer.country)], buyer.country, supply, chosen);
    const why = reason ?? (supply === 'goods' ? 'intra_eu_goods' : 'reverse_charge');
    for (const servicePlace of [undefined, 'supplier', 'customer'] as const) {
      expectAnswer({ ...base, buyer, servicePlace }, expected, why);
    }
  });

  it('4: goods get the same answer whatever servicePlace says', () => {
    for (const servicePlace of ['supplier', 'customer'] as const) {
      const with_ = ask('SE', [oss('SE')], 'DE', 'goods', 'SE-S25', servicePlace);
      expectAnswer(with_, 'DE-S19', 'oss', [RATE]);
      const without = ask('SE', [], 'DE', 'goods', 'SE-S25', servicePlace);
      expectAnswer(without, 'SE-S25', 'domestic');
    }
  });

  it('a US seller: the tax class decides, not servicePlace', () => {
    for (const servicePlace of [undefined, 'supplier', 'customer'] as const) {
      const answer = determineSaleTax({
        seller: { country: 'US', regime: 'us_sales_tax', registrations: [] },
        buyer: { country: 'DE', region: null, postalCode: null, vatNumber: null, vatValid: null },
        item: { supply: 'services', taxClass: null, servicePlace },
        chosen: code('SE-S25'),
        find,
      });
      expect(answer).toStrictEqual({ ok: true, engine: 'none', code: null, reason: 'us_export' });
    }
  });
});

describe('for any sale', () => {
  /** A `find` that has a code for everything, so that no property hides behind a missing code. */
  const always: DetermineInput['find'] = (country, by) => ({
    id: `${country}:${JSON.stringify(by)}`,
    code: 'X',
    category: 'category' in by ? by.category : 'S',
    rateClass: 'rateClass' in by ? by.rateClass : 'none',
    country,
    rate: '1',
  });
  const country = fc.constantFrom(...EU_COUNTRIES, 'XI', 'GB', 'US', 'NO');
  const place = fc.constantFrom('supplier' as const, 'customer' as const);
  const sales = fc.record({
    seller: fc.record({
      country,
      registrations: fc.array(
        fc.record({ country, scheme: fc.constantFrom('vat' as const, 'oss' as const) }),
        { maxLength: 4 },
      ),
    }),
    buyer: fc.record({
      country: fc.option(country, { nil: null }),
      vatNumber: fc.constantFrom(null, '', ' ', 'DE123456789', 'SE556677889901', 'XI123456789'),
      vatValid: fc.constantFrom(null, true, false),
    }),
    supply: fc.constantFrom('goods' as const, 'services' as const),
    chosen: fc
      .record({
        // Mostly S: the other categories never pass rule 1.
        category: fc.oneof(
          { weight: 4, arbitrary: fc.constant('S' as const) },
          { weight: 1, arbitrary: fc.constantFrom(...TAX_CATEGORIES) },
        ),
        rateClass: fc.constantFrom('standard' as const, 'reduced' as const, 'reduced2' as const),
      })
      .map((c): TaxCodeInfo => ({ id: 'own', code: 'OWN', country: 'SE', rate: '25', ...c })),
    // `chosen` is a Swedish code whoever sells: for a buyer in SE it is the code chosen there.
    find: fc.constant(always),
  });
  /** Rule 4, written apart from the code: two member states, a buyer without a number. */
  const isRule4 = (s: DetermineInput): boolean => {
    const eu = (c: string | null) => c !== null && EU_COUNTRIES.includes(c);
    const consumer = (s.buyer.vatNumber ?? '').trim() === '';
    const buyerEu = eu(s.buyer.country) || (s.supply === 'goods' && s.buyer.country === 'XI');
    return (
      s.chosen.category === 'S' &&
      consumer &&
      eu(s.seller.country) &&
      buyerEu &&
      s.buyer.country !== s.seller.country
    );
  };
  const same = (a: DetermineResult, b: DetermineResult) => expect(a).toStrictEqual(b);

  it('servicePlace changes nothing for goods, for a business, or outside rule 4', async () => {
    let compared = 0;
    await fc.assert(
      fc.property(sales, place, (s, servicePlace) => {
        const business = (s.buyer.vatNumber ?? '').trim() !== '';
        if (s.supply === 'services' && !business && isRule4(s)) return;
        compared += 1;
        same(determineTax({ ...s, servicePlace }), determineTax(s));
      }),
      RUNS,
    );
    expect(compared).toBeGreaterThan(100);
  });

  it('the default is the supplier, and a general service never leaves the seller code', async () => {
    await fc.assert(
      fc.property(sales, (s) => {
        const services = { ...s, supply: 'services' as const };
        same(determineTax(services), determineTax({ ...services, servicePlace: 'supplier' }));
        if (!isRule4(services)) return;
        expect(determineTax(services)).toMatchObject({ code: s.chosen, reason: 'domestic' });
      }),
      RUNS,
    );
  });

  it('a service taxed at the customer is answered as goods are, between member states', async () => {
    await fc.assert(
      fc.property(sales, (s) => {
        const services = { ...s, supply: 'services' as const, servicePlace: 'customer' as const };
        // Without OSS the service alone carries a warning; the rows of point 1 hold that.
        if (!isRule4(services) || !s.seller.registrations.some((r) => r.scheme === 'oss')) return;
        same(determineTax(services), determineTax({ ...s, supply: 'goods' }));
      }),
      RUNS,
    );
  });

  it('warnings come from rule 4 only and say what is true of the sale', async () => {
    await fc.assert(
      fc.property(sales, fc.option(place, { nil: undefined }), (s, servicePlace) => {
        const input = servicePlace === undefined ? s : { ...s, servicePlace };
        const answer = determineTax(input);
        const want: string[] = [];
        if (isRule4(s) && answer.ok) {
          const isOss = answer.reason === 'oss';
          const local = s.seller.registrations.some(
            (r) => r.scheme === 'vat' && r.country === s.buyer.country,
          );
          const settled = !isOss && local && s.chosen.country === s.buyer.country;
          if (isOss) want.push(RATE);
          else if (s.supply === 'services' && servicePlace === 'customer' && !settled) {
            want.push(NO_OSS);
          }
          if (local && !settled) want.push(LOCAL);
        }
        expect('warnings' in answer).toBe(want.length > 0);
        if (want.length > 0) expect(answer).toMatchObject({ warnings: want });
      }),
      RUNS,
    );
  });

  it('determineSaleTax gives the same answer as determineTax', async () => {
    await fc.assert(
      fc.property(sales, fc.option(place, { nil: undefined }), (s, servicePlace) => {
        const input = servicePlace === undefined ? s : { ...s, servicePlace };
        expect(askSale(input)).toStrictEqual(determineTax(input));
      }),
      RUNS,
    );
  });
});
