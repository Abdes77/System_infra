import { describe, expect, it } from 'vitest';
import { checkEntry, type EntryLine, entryTotals, mergeLines, reverseLines } from '../src/index.ts';
import { ENTRY_CASES, MERGE_CASES } from './entry-cases.ts';

describe('checkEntry', () => {
  it('has the cases the step asks for', () => {
    expect(ENTRY_CASES.length).toBeGreaterThanOrEqual(30);
    expect(MERGE_CASES.length).toBeGreaterThanOrEqual(10);
    const codes = new Set(ENTRY_CASES.flatMap((c) => c.expected.map((e) => e.code)));
    for (const code of [
      'no_lines',
      'too_many_lines',
      'line_empty',
      'line_both_sides',
      'line_negative',
      'out_of_range',
      'unbalanced',
    ]) {
      expect(
        ENTRY_CASES.filter((c) => c.expected.some((e) => e.code === code)).length,
      ).toBeGreaterThanOrEqual(2);
      expect(codes.has(code as never)).toBe(true);
    }
    expect(ENTRY_CASES.filter((c) => c.expected.length === 0).length).toBeGreaterThanOrEqual(5);
  });

  it.each(ENTRY_CASES)('$name', ({ lines, opts, expected }) => {
    expect(checkEntry(lines, opts)).toEqual(expected);
  });
});

describe('mergeLines', () => {
  it.each(MERGE_CASES)('$name', ({ lines, expected }) => {
    const before = structuredClone(lines);
    expect(mergeLines(lines)).toEqual(expected);
    expect(lines).toEqual(before);
  });
});

describe('entryTotals', () => {
  it.each([
    {
      name: 'no lines',
      lines: [] as EntryLine[],
      expected: { debit: 0, credit: 0, difference: 0 },
    },
    {
      name: 'a balanced entry',
      lines: [
        { accountId: 'a', debit: 30, credit: 0 },
        { accountId: 'b', debit: 0, credit: 30 },
      ],
      expected: { debit: 30, credit: 30, difference: 0 },
    },
    {
      name: 'more debit than credit',
      lines: [
        { accountId: 'a', debit: 30, credit: 0 },
        { accountId: 'b', debit: 5, credit: 0 },
        { accountId: 'c', debit: 0, credit: 12 },
      ],
      expected: { debit: 35, credit: 12, difference: 23 },
    },
    {
      name: 'more credit than debit',
      lines: [
        { accountId: 'a', debit: 1, credit: 0 },
        { accountId: 'b', debit: 0, credit: 8 },
      ],
      expected: { debit: 1, credit: 8, difference: -7 },
    },
  ])('$name', ({ lines, expected }) => {
    expect(entryTotals(lines)).toEqual(expected);
  });
});

describe('reverseLines', () => {
  it('swaps the sides and keeps every other member', () => {
    const lines: EntryLine[] = [
      {
        accountId: 'a',
        debit: 10,
        credit: 0,
        description: 'd',
        costCenterId: 'k',
        projectId: null,
        partnerId: 'p',
        vatNumber: 'SE1',
        taxCode: 'S25',
        amountCurrency: { amount: 1, currency: 'EUR' },
      },
      { accountId: 'b', debit: 0, credit: 10 },
    ];
    expect(reverseLines(lines)).toEqual([
      {
        accountId: 'a',
        debit: 0,
        credit: 10,
        description: 'd',
        costCenterId: 'k',
        projectId: null,
        partnerId: 'p',
        vatNumber: 'SE1',
        taxCode: 'S25',
        amountCurrency: { amount: 1, currency: 'EUR' },
      },
      { accountId: 'b', debit: 10, credit: 0 },
    ]);
  });

  it('does not change the input and returns new objects', () => {
    const lines: EntryLine[] = [
      { accountId: 'a', debit: 4, credit: 0 },
      { accountId: 'b', debit: 0, credit: 4 },
    ];
    const before = structuredClone(lines);
    const out = reverseLines(lines);
    expect(lines).toEqual(before);
    expect(out[0]).not.toBe(lines[0]);
    expect(reverseLines([])).toEqual([]);
  });
});
