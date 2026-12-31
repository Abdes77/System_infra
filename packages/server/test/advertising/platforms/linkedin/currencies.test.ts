// The wire of LinkedIn holds its own table of currencies, because it imports nothing of ours. This
// compares the whole of it with `@erp/money`, by which our minor units are counted (Q41.1586): every
// code of three letters, with every number of digits, is put to the wire itself.
import { wire } from '@erp/ads-wire-linkedin';
import { CURRENCY_CODES, currencyDigits, isCurrency } from '@erp/money';
import { expect, it } from 'vitest';

type Digits = ReadonlyMap<string, readonly number[]>;

const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
const CODES = LETTERS.flatMap((a) => LETTERS.flatMap((b) => LETTERS.map((c) => a + b + c)));
const NUMBERS = Array.from({ length: 11 }, (_, digits) => digits);

/** Whether a budget in this currency, with these digits, leaves the wire. */
function leaves(currency: string, digits: number): boolean {
  const ctx = {
    ...{ accountId: '510000001', managerId: null, timeZone: 'UTC', identityId: null },
    ...{ now: '2026-12-21T10:00:00.000Z', currency, currencyDigits: digits },
  };
  try {
    wire.operations.setBudget.build(ctx, { kind: 'ad_group', id: '140000001', dailyMinor: 3000 });
    return true;
  } catch (error) {
    if (error instanceof TypeError) return false;
    throw error;
  }
}

/** The digits the wire takes, by code; a code it refuses with every number is not in it. */
const theirs: Digits = new Map(
  CODES.map((code) => [code, NUMBERS.filter((digits) => leaves(code, digits))] as const).filter(
    ([, digits]) => digits.length > 0,
  ),
);
/** The codes of `@erp/money`, and the withdrawn ones it still has digits for (SLL). */
const ours: Digits = new Map(
  CODES.filter((code) => isCurrency(code) || currencyDigits(code) !== 2).map((code) => [
    code,
    [currencyDigits(code)],
  ]),
);

/** One line for every code that only one side has, and every code with other digits. */
function differences(wireHas: Digits, moneyHas: Digits): string[] {
  const codes = [...new Set([...wireHas.keys(), ...moneyHas.keys()])].sort();
  return codes.flatMap((code) => {
    const [a, b] = [wireHas, moneyHas].map((table) => table.get(code)?.join(' or ') ?? 'none');
    return a === b ? [] : [`${code}: the wire ${a}, money ${b}`];
  });
}

it('the wire takes the currencies and the digits of @erp/money, and no other', () => {
  expect(differences(theirs, ours)).toEqual([]);
  expect(CURRENCY_CODES.filter((code) => !theirs.has(code))).toEqual([]);
  expect([ours.size, theirs.get('HUF'), theirs.get('IQD'), theirs.get('SLL')]).toEqual([
    CURRENCY_CODES.length + 1,
    [0],
    [0],
    [0],
  ]);
});

it('the comparison finds a code of one side only, and another number', () => {
  const without = (table: Digits, code: string) =>
    new Map([...table].filter(([name]) => name !== code));
  expect(differences(without(ours, 'USD'), ours)).toEqual(['USD: the wire none, money 2']);
  expect(differences(ours, without(ours, 'HUF'))).toEqual(['HUF: the wire 0, money none']);
  expect(differences(new Map([...ours, ['HUF', [2]]]), ours)).toEqual(['HUF: the wire 2, money 0']);
  expect(differences(new Map([...ours, ['USD', [0, 2]]]), ours)).toEqual([
    'USD: the wire 0 or 2, money 2',
  ]);
});
