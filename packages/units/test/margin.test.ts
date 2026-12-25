// @vitest-environment node
// Who says how much of a price is tax, and the margin of a holding (D22).
import { describe, expect, it } from 'vitest';
import {
  marginOf,
  type NetAnswer,
  netOf,
  SALE_NET_ORDER,
  type SaleNetReader,
  type SaleScheme,
  type UnitCostEntry,
  UnitRefusal,
} from '../src/index.ts';

const eur = (amount: number) => ({ amount, currency: 'EUR' });
const SALE = Object.freeze({ unitId: 'u', gross: Object.freeze(eur(1250)), onDate: '2026-03-01' });
const OPEN = { net: eur(1250), scheme: null, taxOpen: true };

/** a: absent, n: null, r: from the rules, p: from the posted invoice, t: throws. */
const OPTIONS = ['a', 'n', 'r', 'p', 't'];
const COMBINATIONS = OPTIONS.flatMap((x) =>
  OPTIONS.flatMap((y) => OPTIONS.map((z) => `${x}${y}${z}`)),
);

function readersOf(combination: string, calls: string[]) {
  const readers: Partial<Record<SaleScheme, SaleNetReader<string>>> = {};
  SALE_NET_ORDER.forEach((scheme, at) => {
    const option = combination[at];
    if (option === 'a') return;
    readers[scheme] = async (ctx, sale) => {
      calls.push(`${scheme} ${ctx} ${sale.unitId}`);
      if (option === 't') throw new Error('down');
      if (option === 'n') return null;
      return {
        net: eur(1000 + at),
        scheme,
        from: option === 'p' ? 'posted_invoice' : 'rules',
      };
    };
  });
  return readers;
}

/**
 * The table, by patterns over the three letters: an answer counts when only `null` stands before an answer of
 * the rules, or only `null` and absent ones before one of the posted invoice. Whoever is there is called, up
 * to the first that neither is absent nor says `null`.
 */
function tableOf(combination: string): { answer: NetAnswer; called: SaleScheme[] } {
  const counts = /^n*r/.exec(combination) ?? /^[an]*p/.exec(combination);
  const at = counts ? counts[0].length - 1 : -1;
  const asked = /^[an]*[rpt]?/.exec(combination)?.[0] ?? '';
  return {
    answer: counts
      ? { net: eur(1000 + at), scheme: SALE_NET_ORDER[at] as string, taxOpen: false }
      : OPEN,
    called: SALE_NET_ORDER.filter((_, i) => i < asked.length && asked[i] !== 'a'),
  };
}

describe('netOf', () => {
  it('asks in the one order', () => {
    expect(SALE_NET_ORDER).toEqual(['margin', 'consignment', 'ordinary']);
    expect(COMBINATIONS).toHaveLength(125);
  });

  it('answers every combination of the three readers, and calls none after the deciding one', async () => {
    const differences: string[] = [];
    for (const combination of COMBINATIONS) {
      const calls: string[] = [];
      const got = await netOf(readersOf(combination, calls), 'ctx', SALE);
      const want = tableOf(combination);
      const called = want.called.map((scheme) => `${scheme} ctx u`);
      if (JSON.stringify([got, calls]) !== JSON.stringify([want.answer, called])) {
        differences.push(combination);
      }
    }
    expect(differences).toEqual([]);
  });

  it.each([
    ['rrr', 'margin'],
    ['nnr', 'ordinary'],
    ['aap', 'ordinary'],
    ['ann', null],
    ['aar', null],
    ['trr', null],
    ['aaa', null],
  ])('%s gives the scheme %s', async (combination, scheme) => {
    expect((await netOf(readersOf(combination, []), 'c', SALE)).scheme).toBe(scheme);
  });

  it('answers with the scheme the reader names, not with the place it was asked from', async () => {
    const margin: SaleNetReader = async () => ({
      net: eur(1),
      scheme: 'export_margin',
      from: 'rules',
    });
    expect((await netOf({ margin }, null, SALE)).scheme).toBe('export_margin');
  });

  it('takes a reader that throws at once, without a promise, for one that fails', async () => {
    const margin = (() => {
      throw new Error('down');
    }) as SaleNetReader;
    expect(await netOf({ margin }, null, SALE)).toEqual(OPEN);
  });

  it('throws at once for a scheme that is not in the list, and asks nobody', () => {
    const calls: string[] = [];
    const readers = { ...readersOf('rrr', calls), vat: async () => null };
    expect(() => netOf(readers, 'c', SALE)).toThrow(RangeError);
    expect(calls).toEqual([]);
  });
});

function cost(amount: number, more: Partial<UnitCostEntry> = {}): UnitCostEntry {
  return {
    id: 'e',
    unitId: 'u',
    holdingId: 'h',
    kind: 'work',
    expected: false,
    amount: eur(amount),
    base: eur(amount),
    date: '2026-03-01',
    legalEntityId: 'l',
    source: { typeId: 't', id: 's' },
    reverses: null,
    reversed: false,
    note: null,
    at: '2026-03-01T00:00:00.000Z',
    ...more,
  };
}

const known: NetAnswer = { net: eur(1000), scheme: 'ordinary', taxOpen: false };
const margin = (net: NetAnswer, ...costs: UnitCostEntry[]) =>
  marginOf({ holdingId: 'h', periodId: 'p', currency: 'EUR', net, costs });

describe('marginOf', () => {
  it('is the net price less the costs of the one holding', () => {
    expect(margin(known, cost(300), cost(999, { holdingId: 'other' }))).toEqual({
      holdingId: 'h',
      periodId: 'p',
      state: 'complete',
      scheme: 'ordinary',
      net: eur(1000),
      costs: eur(300),
      margin: eur(700),
      expected: null,
    });
  });

  it('gives the expected one beside it', () => {
    const got = margin(known, cost(300), cost(500, { expected: true }));
    expect(got).toMatchObject({
      margin: eur(700),
      expected: { costs: eur(500), margin: eur(500) },
    });
  });

  it('with tax open is a figure of the whole price, marked', () => {
    expect(margin(OPEN, cost(2000))).toMatchObject({
      state: 'tax_open',
      scheme: null,
      net: eur(1250),
      margin: eur(-750),
    });
  });

  it('shows no figure while the price has no rate, also with tax open', () => {
    const foreign = { ...OPEN, net: { amount: 1250, currency: 'SEK' } };
    expect(margin(foreign, cost(300), cost(500, { expected: true }))).toEqual({
      holdingId: 'h',
      periodId: 'p',
      state: 'incomplete',
      scheme: null,
      net: null,
      costs: eur(300),
      margin: null,
      expected: { costs: eur(500), margin: null },
    });
  });

  it('shows no margin while a cost has no rate, but the price and what is known', () => {
    expect(margin(known, cost(300), cost(1, { base: null }))).toMatchObject({
      state: 'incomplete',
      net: eur(1000),
      costs: eur(300),
      margin: null,
    });
    // A cost of another holding without a rate is none of this one's.
    expect(margin(known, cost(1, { base: null, holdingId: 'other' })).state).toBe('complete');
  });

  it('refuses a margin past 2^53 and a price that is no whole number', () => {
    const at = (amount: number) => ({ ...known, net: eur(amount) });
    expect(() => margin(at(Number.MAX_SAFE_INTEGER), cost(-1))).toThrow(UnitRefusal);
    expect(() => margin(at(0.5))).toThrow('amount_invalid');
    expect(Object.is(margin(at(-0)).margin?.amount, 0)).toBe(true);
  });
});
