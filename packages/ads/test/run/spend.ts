// The fixed cases of what an item can cost (`test/fixtures/spend`, `test/fixtures/item`) and the runners
// that hold a function against them. A test file that uses this needs `// @vitest-environment node`.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ChangeAction } from '../../src/change.ts';
import type { GuardInput, GuardItem } from '../../src/guard.ts';
import type { AdsPlatform } from '../../src/model.ts';
import { expectStrictEqual } from '../same.ts';

export interface FixedCase<Input, Expected> {
  /** Unique over the kind. */
  name: string;
  /** The arithmetic, with the rule of autobuild/SPEC.md it follows. */
  why: string;
  tags: string[];
  input: Input;
  expected: Expected;
}

type Months = { minor: number; nextMinor: number };
type Cost = Months & { untilEndMinor: number };
export type SpendInput = Omit<GuardInput, 'changes' | 'approved'>;
type ItemAt = { sentAt: string; confirmedAt: string; platform: AdsPlatform; timeZone: string };

export type SpendCase = FixedCase<SpendInput, Record<string, Cost | null>>;
export type ItemCase = FixedCase<{ item: GuardItem; action: ChangeAction; at: ItemAt }, GuardItem>;

/** All cases of one folder of `test/fixtures`. */
export function load<Case>(kind: 'spend' | 'item' | 'guard' | 'watch'): Case[] {
  const folder = fileURLToPath(new URL(`../fixtures/${kind}`, import.meta.url));
  return readdirSync(folder)
    .filter((file) => file.endsWith('.json'))
    .sort()
    .flatMap((file) => JSON.parse(readFileSync(join(folder, file), 'utf8')) as Case[]);
}

export const spendCases = load<SpendCase>('spend');
export const itemCases = load<ItemCase>('item');

/** A managed item without an end day has costs for both months but none up to its end (Q41.111, 8). */
export const NEEDS_END_RANGE = 'no-end-managed';

/** Calls `judge` with a copy of the input and makes sure that the copy is left as it was. */
export function untouched<Input, Result>(input: Input, judge: (copy: Input) => Result): Result {
  const copy = structuredClone(input);
  const result = judge(copy);
  expectStrictEqual(copy, input);
  return result;
}

/**
 * This month and next month only, for a function that does not know the end days yet. The cases
 * tagged `no-end-managed` are left to `runWorstCase`: their null comes from the range up to the end.
 */
export function runMonths(months: (input: SpendInput) => Record<string, Months | null>): void {
  describe('the fixed cases, this month and next month', () => {
    const cases = spendCases.filter((c) => !c.tags.includes(NEEDS_END_RANGE));
    it.each(cases.map((c) => [c.name, c] as const))('%s', (_name, { input, expected }) => {
      const only = (all: Record<string, Months | null>) =>
        Object.entries(all).map(([id, cost]) => [id, cost && [cost.minor, cost.nextMinor]]);
      expect(only(untouched(input, months))).toStrictEqual(only(expected));
    });
  });
}

/** All three figures of every case, and the accounts in order of id. */
export function runWorstCase(worstCase: (input: SpendInput) => Record<string, Cost | null>): void {
  describe('the fixed cases of worstCase', () => {
    it.each(spendCases.map((c) => [c.name, c] as const))('%s', (_name, { input, expected }) => {
      const got = untouched(input, worstCase);
      expect(got).toStrictEqual(expected);
      expect(Object.keys(got)).toStrictEqual(Object.keys(expected));
    });
  });
}

export function runItemAfter(
  itemAfter: (item: GuardItem, action: ChangeAction, at: ItemAt) => GuardItem,
): void {
  describe('the fixed cases of itemAfter', () => {
    it.each(itemCases.map((c) => [c.name, c] as const))('%s', (_name, { input, expected }) => {
      const got = untouched(input, (i) => itemAfter(i.item, i.action, i.at));
      expect(got).toStrictEqual(expected);
    });
  });
}
