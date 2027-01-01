// The fixed cases of the guard and the watchdog (`test/fixtures/guard`, `test/fixtures/watch`; Q41.122,
// Q41.123) and the runners that hold a function against them, whole answers compared. A test file that
// uses this needs `// @vitest-environment node`.
import { describe, expect, it } from 'vitest';
import type { GuardInput, GuardVerdict } from '../../src/guard.ts';
import type { WatchVerdict } from '../../src/watch.ts';
import { type FixedCase, load, type SpendInput, untouched } from './spend.ts';

export type GuardCase = FixedCase<GuardInput, GuardVerdict[]>;
export type WatchCase = FixedCase<SpendInput, WatchVerdict[]>;

export const guardCases = load<GuardCase>('guard');
export const watchCases = load<WatchCase>('watch');

export function runGuardChanges(guardChanges: (input: GuardInput) => GuardVerdict[]): void {
  describe('the fixed cases of guardChanges', () => {
    it.each(guardCases.map((c) => [c.name, c] as const))('%s', (_name, { input, expected }) => {
      expect(untouched(input, guardChanges)).toStrictEqual(expected);
    });
  });
}

export function runWatchSpend(watchSpend: (input: SpendInput) => WatchVerdict[]): void {
  describe('the fixed cases of watchSpend', () => {
    it.each(watchCases.map((c) => [c.name, c] as const))('%s', (_name, { input, expected }) => {
      expect(untouched(input, watchSpend)).toStrictEqual(expected);
    });
  });
}
