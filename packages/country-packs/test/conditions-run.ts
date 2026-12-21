// Registers the tests of condition evaluation (`evaluateCondition`) and of `legalMentions`.
// `conditions.test.ts` (happy-dom) and `conditions.node.test.ts` (node) both call it, so the two
// environments run the same tests; each test first asserts its environment.
import { describe, expect, it } from 'vitest';
import {
  type Condition,
  type CountryPack,
  evaluateCondition,
  FACT_KEYS,
  legalMentions,
  type PackFacts,
} from '../src/index.ts';
import { copyOf, deepFreeze, LOOKUP_SE, LOOKUP_US } from './lookup-packs.ts';

/** A domestic invoice of a Swedish seller to a business, plus a K line sent to another state. */
const FACTS: PackFacts = {
  categories: ['S', 'K'],
  reasons: ['domestic', 'intra_eu_goods'],
  kind: 'invoice',
  sellerCountry: 'SE',
  buyerBusiness: true,
  buyerEu: true,
  foreignCurrency: false,
  sellerFTax: true,
};

const facts = (change: Partial<PackFacts> = {}): PackFacts => ({ ...FACTS, ...change });

const T: Condition = { all: [] };
const F: Condition = { any: [] };

/** Each fact, with `has` or `eq`, true and false. */
const FACT_CASES: [string, Condition, PackFacts, boolean][] = [
  ['categories has K', { fact: 'categories', has: 'K' }, facts(), true],
  ['categories has AE (absent)', { fact: 'categories', has: 'AE' }, facts(), false],
  [
    'categories has S of an empty list',
    { fact: 'categories', has: 'S' },
    facts({ categories: [] }),
    false,
  ],
  ['reasons has intra_eu_goods', { fact: 'reasons', has: 'intra_eu_goods' }, facts(), true],
  [
    'reasons has reverse_charge (absent)',
    { fact: 'reasons', has: 'reverse_charge' },
    facts(),
    false,
  ],
  ['kind eq invoice', { fact: 'kind', eq: 'invoice' }, facts(), true],
  ['kind eq credit_note on an invoice', { fact: 'kind', eq: 'credit_note' }, facts(), false],
  [
    'kind eq credit_note on a credit note',
    { fact: 'kind', eq: 'credit_note' },
    facts({ kind: 'credit_note' }),
    true,
  ],
  ['sellerCountry eq SE', { fact: 'sellerCountry', eq: 'SE' }, facts(), true],
  ['sellerCountry eq DE', { fact: 'sellerCountry', eq: 'DE' }, facts(), false],
  ['buyerBusiness eq true', { fact: 'buyerBusiness', eq: true }, facts(), true],
  ['buyerBusiness eq false', { fact: 'buyerBusiness', eq: false }, facts(), false],
  [
    'buyerBusiness eq false for a consumer',
    { fact: 'buyerBusiness', eq: false },
    facts({ buyerBusiness: false }),
    true,
  ],
  ['buyerEu eq true', { fact: 'buyerEu', eq: true }, facts(), true],
  [
    'buyerEu eq true outside the EU',
    { fact: 'buyerEu', eq: true },
    facts({ buyerEu: false }),
    false,
  ],
  ['foreignCurrency eq false', { fact: 'foreignCurrency', eq: false }, facts(), true],
  ['foreignCurrency eq true', { fact: 'foreignCurrency', eq: true }, facts(), false],
  ['sellerFTax eq true', { fact: 'sellerFTax', eq: true }, facts(), true],
  [
    'sellerFTax eq true without F-tax',
    { fact: 'sellerFTax', eq: true },
    facts({ sellerFTax: false }),
    false,
  ],
];

/** `typeof window` is `'object'` under happy-dom and `'undefined'` under node. */
export function registerConditionTests(windowType: 'object' | 'undefined'): void {
  describe('evaluateCondition: facts', () => {
    it.each(FACT_CASES)('%s', (_name, cond, input, expected) => {
      expect(typeof window).toBe(windowType);
      expect(evaluateCondition(cond, input)).toBe(expected);
    });

    it('the cases name every fact, each both true and false', () => {
      expect(typeof window).toBe(windowType);
      for (const key of FACT_KEYS) {
        const answers = FACT_CASES.filter(([, c]) => (c as { fact?: string }).fact === key).map(
          ([, c, f]) => evaluateCondition(c, f),
        );
        expect(answers, key).toContain(true);
        expect(answers, key).toContain(false);
      }
    });

    it('compares eq with === (no coercion between text and boolean)', () => {
      expect(typeof window).toBe(windowType);
      const loose = { fact: 'buyerEu', eq: 'true' } as unknown as Condition;
      expect(evaluateCondition(loose, facts())).toBe(false);
      const has = { fact: 'categories', has: 'k' } as Condition;
      expect(evaluateCondition(has, facts())).toBe(false);
    });
  });

  describe('evaluateCondition: combinators', () => {
    it('all of [] is true, any of [] is false', () => {
      expect(typeof window).toBe(windowType);
      expect(evaluateCondition(T, facts())).toBe(true);
      expect(evaluateCondition(F, facts())).toBe(false);
      expect(evaluateCondition({ not: T }, facts())).toBe(false);
      expect(evaluateCondition({ not: F }, facts())).toBe(true);
    });

    it.each([
      ['all of two true', { all: [T, { fact: 'kind', eq: 'invoice' }] }, true],
      ['all with one false', { all: [T, F] }, false],
      ['any with one true', { any: [F, { fact: 'buyerEu', eq: true }] }, true],
      ['any of two false', { any: [F, { fact: 'sellerCountry', eq: 'DE' }] }, false],
      ['not of a true fact', { not: { fact: 'buyerBusiness', eq: true } }, false],
      ['not not', { not: { not: { fact: 'buyerBusiness', eq: true } } }, true],
      [
        'intra-EU goods to a business',
        {
          all: [
            { fact: 'categories', has: 'K' },
            {
              any: [
                { fact: 'buyerEu', eq: true },
                { fact: 'reasons', has: 'export' },
              ],
            },
            { not: { fact: 'kind', eq: 'credit_note' } },
          ],
        },
        true,
      ],
      [
        'nested three deep with a false leaf',
        {
          any: [
            { all: [{ fact: 'foreignCurrency', eq: true }, { not: F }] },
            { not: { any: [{ fact: 'sellerFTax', eq: true }, F] } },
          ],
        },
        false,
      ],
    ] as [string, Condition, boolean][])('%s', (_name, cond, expected) => {
      expect(typeof window).toBe(windowType);
      expect(evaluateCondition(cond, facts())).toBe(expected);
    });

    it('nests ten deep', () => {
      expect(typeof window).toBe(windowType);
      let cond: Condition = { fact: 'buyerEu', eq: true };
      for (let i = 0; i < 9; i++) cond = i % 2 === 0 ? { not: cond } : { all: [cond] };
      // five `not`: negated an odd number of times
      expect(evaluateCondition(cond, facts())).toBe(false);
      expect(evaluateCondition(cond, facts({ buyerEu: false }))).toBe(true);
    });

    it('throws TypeError for a condition of none of the six shapes', () => {
      expect(typeof window).toBe(windowType);
      for (const bad of [null, 'x', [], {}, { fact: 'colour', eq: 'red' }, { fact: 'kind' }]) {
        expect(() => evaluateCondition(bad as unknown as Condition, facts())).toThrow(TypeError);
      }
    });

    it('never changes its input', () => {
      expect(typeof window).toBe(windowType);
      const cond = deepFreeze<Condition>({
        all: [{ fact: 'categories', has: 'K' }, { not: { fact: 'kind', eq: 'credit_note' } }],
      });
      const input = deepFreeze(facts());
      expect(evaluateCondition(cond, input)).toBe(true);
    });
  });

  describe('legalMentions', () => {
    it('answers the mentions whose condition holds, in pack order', () => {
      expect(typeof window).toBe(windowType);
      expect(legalMentions(LOOKUP_SE, facts()).map((m) => m.id)).toEqual([
        'always',
        'intra-eu',
        'seller-se',
        'f-tax',
      ]);
      expect(
        legalMentions(
          LOOKUP_SE,
          facts({
            categories: ['AE'],
            reasons: ['reverse_charge'],
            kind: 'credit_note',
            sellerCountry: 'DE',
            buyerBusiness: false,
            buyerEu: false,
            foreignCurrency: true,
            sellerFTax: false,
          }),
        ).map((m) => m.id),
      ).toEqual(['always', 'reverse-charge', 'credit-note', 'consumer', 'currency']);
    });

    it('answers id and text as fresh objects', () => {
      expect(typeof window).toBe(windowType);
      const found = legalMentions(LOOKUP_SE, facts()).find((m) => m.id === 'f-tax');
      expect(found).toEqual({ id: 'f-tax', text: { en: 'F-tax', sv: 'Godkänd för F-skatt' } });
      expect(found?.text).not.toBe(LOOKUP_SE.invoice?.legalMentions[7]?.text);
    });

    it('answers [] without an invoice section, and [] when nothing holds', () => {
      expect(typeof window).toBe(windowType);
      expect(legalMentions(LOOKUP_US, facts())).toEqual([]);
      const pack: CountryPack = copyOf(LOOKUP_SE);
      if (pack.invoice === undefined) throw new Error('no invoice section');
      pack.invoice.legalMentions = pack.invoice.legalMentions.filter((m) => m.id === 'never');
      expect(legalMentions(pack, facts())).toEqual([]);
      pack.invoice.legalMentions = [];
      expect(legalMentions(pack, facts())).toEqual([]);
    });

    it('never changes a frozen pack', () => {
      expect(typeof window).toBe(windowType);
      const pack = deepFreeze(copyOf(LOOKUP_SE));
      const before = JSON.stringify(pack);
      expect(legalMentions(pack, deepFreeze(facts())).length).toBe(4);
      expect(JSON.stringify(pack)).toBe(before);
    });
  });
}
