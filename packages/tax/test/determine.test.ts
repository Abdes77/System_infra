// `determineTax` against the fixed table of `determine-cases.ts` (design part 15, D11 and 4.1).
// Each case also checks which `find` calls were made: none where the answer is the chosen code
// or a VAT-number issue, one for the rules that name a lookup, with the arguments the rule gives.
import { describe, expect, it } from 'vitest';
import { determineTax } from '../src/index.ts';
import {
  type CaseCode,
  type CaseFindBy,
  codeById,
  DETERMINE_CASES,
  type DetermineCase,
  findIn,
  TAX_CODES,
} from './determine-cases.ts';

type Call = [country: string, by: CaseFindBy];

/** A `find` over the catalog that records every call. */
function recordingFind(
  answer: (country: string, by: CaseFindBy) => CaseCode | null = findIn(TAX_CODES),
) {
  const calls: Call[] = [];
  const find = (country: string, by: CaseFindBy): CaseCode | null => {
    calls.push([country, by]);
    return answer(country, by);
  };
  return { calls, find };
}

function inputOf(c: DetermineCase, find: (country: string, by: CaseFindBy) => CaseCode | null) {
  return {
    seller: c.seller,
    buyer: c.buyer,
    supply: c.supply,
    chosen: codeById(TAX_CODES, c.chosen),
    find,
  };
}

/** The data of an input (everything but `find`), to show it was not changed. */
function dataOf(input: ReturnType<typeof inputOf>): string {
  const { find: _find, ...data } = input;
  return JSON.stringify(data);
}

/** The calls a case must make, from the rule its expected answer names. */
function expectedCalls(c: DetermineCase): Call[] | 'one lookup by category' {
  const e = c.expected;
  const chosen = codeById(TAX_CODES, c.chosen);
  if ('error' in e) return [];
  if (e.ok) {
    switch (e.reason) {
      case 'intra_eu_goods':
        return [[c.seller.country, { category: 'K' }]];
      case 'reverse_charge':
        return [[c.seller.country, { category: 'AE' }]];
      case 'export':
        return [[c.seller.country, { category: 'G' }]];
      case 'outside_scope':
        return [[c.seller.country, { category: 'O' }]];
      case 'oss':
        return [[c.buyer.country as string, { rateClass: chosen.rateClass }]];
      default:
        return [];
    }
  }
  if (e.issue === 'no_code_for_country') {
    return [[c.buyer.country as string, { rateClass: chosen.rateClass }]];
  }
  if (e.issue === 'no_code_for_category') return 'one lookup by category';
  return [];
}

describe('DETERMINE_CASES', () => {
  it('has at least 60 rows, each with its reason, no reason twice', () => {
    expect(DETERMINE_CASES.length).toBeGreaterThanOrEqual(60);
    for (const c of DETERMINE_CASES) expect(c.why.length).toBeGreaterThan(0);
    expect(new Set(DETERMINE_CASES.map((c) => c.why)).size).toBe(DETERMINE_CASES.length);
  });

  it('names only codes of the catalog, whose ids are unique', () => {
    expect(new Set(TAX_CODES.map((c) => c.id)).size).toBe(TAX_CODES.length);
    for (const c of DETERMINE_CASES) {
      expect(() => codeById(TAX_CODES, c.chosen)).not.toThrow();
      if ('ok' in c.expected && c.expected.ok) {
        expect(() => codeById(TAX_CODES, (c.expected as { code: string }).code)).not.toThrow();
      }
    }
  });
});

describe('determineTax', () => {
  it.each(DETERMINE_CASES)('$why', (c) => {
    const { calls, find } = recordingFind();
    const input = inputOf(c, find);
    const before = dataOf(input);
    if ('error' in c.expected) {
      expect(() => determineTax(input)).toThrow(RangeError);
    } else if (c.expected.ok) {
      const code = codeById(TAX_CODES, c.expected.code);
      const result = determineTax(input);
      expect(result).toEqual({ ok: true, code, reason: c.expected.reason });
      expect(result.ok && result.code).toBe(code);
    } else {
      expect(determineTax(input)).toEqual({ ok: false, issue: c.expected.issue });
    }
    const calls0 = expectedCalls(c);
    if (calls0 === 'one lookup by category') {
      expect(calls).toHaveLength(1);
      const [country, by] = calls[0] as Call;
      expect(country).toBe(c.seller.country);
      expect(Object.keys(by)).toEqual(['category']);
      const allowed = c.supply === 'goods' ? ['K', 'G'] : ['AE', 'O'];
      expect(allowed).toContain((by as { category: string }).category);
    } else {
      expect(calls).toEqual(calls0);
    }
    expect(dataOf(input)).toBe(before);
  });

  it('does not call find for rule 1 or rule 2', () => {
    const never = (): CaseCode | null => {
      throw new Error('find must not be called');
    };
    const seller = { country: 'SE', registrations: [{ country: 'SE', scheme: 'oss' as const }] };
    const chosen = (id: string) => codeById(TAX_CODES, id);
    const valid = { country: 'DE', vatNumber: 'DE123456789', vatValid: true };
    expect(
      determineTax({
        seller,
        buyer: valid,
        supply: 'services',
        chosen: chosen('SE-AE'),
        find: never,
      }),
    ).toEqual({ ok: true, code: chosen('SE-AE'), reason: 'chosen' });
    expect(
      determineTax({
        seller,
        buyer: { country: 'US', vatNumber: null, vatValid: null },
        supply: 'goods',
        chosen: chosen('SE-E'),
        find: never,
      }),
    ).toEqual({ ok: true, code: chosen('SE-E'), reason: 'chosen' });
    expect(
      determineTax({
        seller,
        buyer: { country: 'SE', vatNumber: null, vatValid: null },
        supply: 'goods',
        chosen: chosen('SE-S12'),
        find: never,
      }),
    ).toEqual({ ok: true, code: chosen('SE-S12'), reason: 'domestic' });
    expect(
      determineTax({
        seller,
        buyer: { country: null, vatNumber: 'DE123456789', vatValid: true },
        supply: 'services',
        chosen: chosen('SE-S25'),
        find: never,
      }),
    ).toEqual({ ok: true, code: chosen('SE-S25'), reason: 'domestic' });
  });

  it('returns the very object find gave, for every rule that looks up a code', () => {
    const given: CaseCode = {
      id: 'given',
      code: 'X1',
      category: 'S',
      rateClass: 'standard',
      country: 'ZZ',
      rate: '1',
    };
    const always = () => given;
    const chosen = codeById(TAX_CODES, 'SE-S25');
    const seller = { country: 'SE', registrations: [] };
    const ossSeller = { country: 'SE', registrations: [{ country: 'SE', scheme: 'oss' as const }] };
    const business = { country: 'DE', vatNumber: 'DE123456789', vatValid: true };
    const consumerDe = { country: 'DE', vatNumber: null, vatValid: null };
    const consumerUs = { country: 'US', vatNumber: null, vatValid: null };
    const businessUs = { country: 'US', vatNumber: 'US12-3456789', vatValid: true };
    const runs = [
      { seller, buyer: business, supply: 'goods' as const, reason: 'intra_eu_goods' },
      { seller, buyer: business, supply: 'services' as const, reason: 'reverse_charge' },
      { seller: ossSeller, buyer: consumerDe, supply: 'goods' as const, reason: 'oss' },
      { seller, buyer: consumerUs, supply: 'goods' as const, reason: 'export' },
      { seller, buyer: businessUs, supply: 'services' as const, reason: 'outside_scope' },
    ];
    for (const r of runs) {
      const result = determineTax({
        seller: r.seller,
        buyer: r.buyer,
        supply: r.supply,
        chosen,
        find: always,
      });
      expect(result).toEqual({ ok: true, code: given, reason: r.reason });
      expect(result.ok && result.code).toBe(given);
    }
  });

  it('accepts a deeply frozen input and leaves it unchanged', () => {
    const deepFreeze = <T>(value: T): T => {
      if (value !== null && typeof value === 'object') {
        for (const v of Object.values(value)) deepFreeze(v);
        Object.freeze(value);
      }
      return value;
    };
    const chosen = deepFreeze({ ...codeById(TAX_CODES, 'SE-S12') });
    const input = deepFreeze({
      seller: { country: 'SE', registrations: [{ country: 'SE', scheme: 'oss' as const }] },
      buyer: { country: 'FR', vatNumber: '  ', vatValid: null },
      supply: 'goods' as const,
      chosen,
      find: findIn(TAX_CODES),
    });
    const before = JSON.stringify(input);
    const result = determineTax(input);
    expect(result).toEqual({ ok: true, code: codeById(TAX_CODES, 'FR-S10'), reason: 'oss' });
    expect(JSON.stringify(input)).toBe(before);
    expect(Object.isFrozen(input.buyer)).toBe(true);
    expect(input.chosen).toBe(chosen);
  });
});
