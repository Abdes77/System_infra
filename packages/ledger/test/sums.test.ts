import { describe, expect, it } from 'vitest';
import {
  addSums,
  balanceSheet,
  incomeStatement,
  type LedgerAccount,
  runningBalance,
  splitRange,
  trialBalance,
} from '../src/index.ts';
import {
  INCOME_CASES,
  RUNNING_CASES,
  SHEET_CASES,
  SPLIT_CASES,
  TRIAL_CASES,
} from './sums-cases.ts';

const BANK: LedgerAccount = {
  id: 'acc-1930',
  number: '1930',
  name: 'Bank',
  kind: 'asset',
  reportLine: 'bs.assets.cash',
};
const SALES: LedgerAccount = {
  id: 'acc-3001',
  number: '3001',
  name: 'Sales',
  kind: 'income',
  reportLine: 'pl.revenue',
};
const MAX = Number.MAX_SAFE_INTEGER;

describe('the case tables', () => {
  it('have the counts the step asks for', () => {
    expect(SPLIT_CASES.length).toBeGreaterThanOrEqual(20);
    expect(SPLIT_CASES.filter((c) => 'throws' in c).length).toBeGreaterThanOrEqual(3);
    expect(TRIAL_CASES).toHaveLength(6);
    expect(SHEET_CASES).toHaveLength(6);
    expect(SHEET_CASES.some((c) => c.expected.totals.difference !== 0)).toBe(true);
    expect(INCOME_CASES).toHaveLength(6);
    expect(
      INCOME_CASES.some((c) => {
        const [gross, operating] = c.expected.subtotals;
        return gross?.amount !== operating?.amount;
      }),
    ).toBe(true);
    expect(RUNNING_CASES).toHaveLength(4);
  });
});

describe('splitRange', () => {
  it.each(SPLIT_CASES)('$name', (c) => {
    if ('throws' in c) expect(() => splitRange(c.from, c.to)).toThrow(RangeError);
    else expect(splitRange(c.from, c.to)).toEqual(c.expected);
  });

  it('refuses what is not a string', () => {
    expect(() => splitRange(20250101 as unknown as string, '2025-01-31')).toThrow(RangeError);
    expect(() => splitRange('2025-01-01', undefined as unknown as string)).toThrow(RangeError);
  });
});

describe('trialBalance', () => {
  it.each(TRIAL_CASES)('$name', ({ accounts, opening, period, opts, expected }) => {
    expect(trialBalance(accounts, opening, period, opts)).toEqual(expected);
  });
});

describe('balanceSheet', () => {
  it.each(SHEET_CASES)('$name', ({ accounts, upTo, resultOfYear, resultEarlier, expected }) => {
    expect(balanceSheet(accounts, upTo, resultOfYear, resultEarlier)).toEqual(expected);
  });
});

describe('incomeStatement', () => {
  it.each(INCOME_CASES)('$name', ({ accounts, sums, expected }) => {
    expect(incomeStatement(accounts, sums)).toEqual(expected);
  });
});

describe('runningBalance', () => {
  it.each(RUNNING_CASES)('$name', ({ opening, lines, expected }) => {
    expect(runningBalance(opening, lines)).toEqual(expected);
  });
});

describe('addSums', () => {
  it('adds per account in order of first appearance in a, then b', () => {
    expect(
      addSums(
        [
          { accountId: 'b', debit: 10, credit: 0 },
          { accountId: 'a', debit: 0, credit: 5 },
          { accountId: 'b', debit: 1, credit: 2 },
        ],
        [
          { accountId: 'c', debit: 7, credit: 0 },
          { accountId: 'a', debit: 3, credit: 4 },
        ],
      ),
    ).toEqual([
      { accountId: 'b', debit: 11, credit: 2 },
      { accountId: 'a', debit: 3, credit: 9 },
      { accountId: 'c', debit: 7, credit: 0 },
    ]);
  });

  it('gives an empty list for two empty lists and copies a single list', () => {
    expect(addSums([], [])).toEqual([]);
    const a = [{ accountId: 'a', debit: 1, credit: 0 }];
    const out = addSums(a, []);
    expect(out).toEqual(a);
    expect(out[0]).not.toBe(a[0]);
  });

  it('leaves its inputs unchanged', () => {
    const a = [{ accountId: 'a', debit: 1, credit: 0 }];
    const b = [{ accountId: 'a', debit: 2, credit: 3 }];
    addSums(a, b);
    expect(a).toEqual([{ accountId: 'a', debit: 1, credit: 0 }]);
    expect(b).toEqual([{ accountId: 'a', debit: 2, credit: 3 }]);
  });

  it('throws RangeError for a sum outside the safe integers or an amount that is not one', () => {
    expect(() =>
      addSums(
        [{ accountId: 'a', debit: MAX, credit: 0 }],
        [{ accountId: 'a', debit: 1, credit: 0 }],
      ),
    ).toThrow(RangeError);
    expect(() => addSums([{ accountId: 'a', debit: 1.5, credit: 0 }], [])).toThrow(RangeError);
    expect(() => addSums([], [{ accountId: 'a', debit: 0, credit: Number.NaN }])).toThrow(
      RangeError,
    );
  });
});

describe('RangeError', () => {
  const unknownLine: LedgerAccount = { ...BANK, id: 'acc-x', number: 'X', reportLine: 'bs.nope' };
  const stray = [{ accountId: 'acc-9999', debit: 1, credit: 0 }];

  it('for a row on an account not among the accounts', () => {
    expect(() => trialBalance([BANK], stray, [])).toThrow(RangeError);
    expect(() => trialBalance([BANK], [], stray)).toThrow(RangeError);
    expect(() => balanceSheet([BANK], stray, [], [])).toThrow(RangeError);
    expect(() => balanceSheet([BANK], [], stray, [])).toThrow(RangeError);
    expect(() => balanceSheet([BANK], [], [], stray)).toThrow(RangeError);
    expect(() => incomeStatement([SALES], stray)).toThrow(RangeError);
  });

  it('for an account whose report line is unknown, even without rows', () => {
    expect(() => trialBalance([BANK, unknownLine], [], [])).toThrow(RangeError);
    expect(() => balanceSheet([unknownLine], [], [], [])).toThrow(RangeError);
    expect(() => incomeStatement([SALES, unknownLine], [])).toThrow(RangeError);
  });

  it('for an account id given twice', () => {
    expect(() => trialBalance([BANK, { ...BANK, number: '1931' }], [], [])).toThrow(RangeError);
  });

  it('for a sum outside the safe integers', () => {
    const big = [
      { accountId: BANK.id, debit: 2 ** 52, credit: 0 },
      { accountId: BANK.id, debit: 2 ** 52, credit: 0 },
    ];
    expect(() => trialBalance([BANK], [], big)).toThrow(RangeError);
    expect(() => trialBalance([BANK], big, [])).toThrow(RangeError);
    expect(() => balanceSheet([BANK], big, [], [])).toThrow(RangeError);
    const sales = [
      { accountId: SALES.id, debit: 0, credit: MAX },
      { accountId: SALES.id, debit: 0, credit: 1 },
    ];
    expect(() => incomeStatement([SALES], sales)).toThrow(RangeError);
    expect(() => balanceSheet([SALES], [], sales, [])).toThrow(RangeError);
    // Each sum fits, the total of the two results does not.
    expect(() =>
      balanceSheet(
        [SALES],
        [],
        [{ accountId: SALES.id, debit: 0, credit: MAX }],
        [{ accountId: SALES.id, debit: 0, credit: MAX }],
      ),
    ).toThrow(RangeError);
    expect(() => runningBalance(MAX, [{ debit: 1, credit: 0 }])).toThrow(RangeError);
    expect(() => runningBalance(-MAX, [{ debit: 0, credit: 1 }])).toThrow(RangeError);
  });

  it('for an amount that is not a safe integer', () => {
    expect(() => trialBalance([BANK], [], [{ accountId: BANK.id, debit: 0.5, credit: 0 }])).toThrow(
      RangeError,
    );
    expect(() => runningBalance(1.5, [])).toThrow(RangeError);
    expect(() => runningBalance(0, [{ debit: Number.POSITIVE_INFINITY, credit: 0 }])).toThrow(
      RangeError,
    );
  });
});

describe('purity', () => {
  it('leaves the inputs unchanged', () => {
    const accounts = [SALES, BANK];
    const sums = [
      { accountId: BANK.id, debit: 100, credit: 0 },
      { accountId: SALES.id, debit: 0, credit: 100 },
    ];
    const copy = structuredClone({ accounts, sums });
    trialBalance(accounts, sums, sums);
    balanceSheet(accounts, sums, sums, sums);
    incomeStatement(accounts, sums);
    expect({ accounts, sums }).toEqual(copy);
  });
});
