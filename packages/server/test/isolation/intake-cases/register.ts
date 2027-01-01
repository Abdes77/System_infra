// How a file of cases of track TIMPS (`preview.ts`, `load.ts`, `report.ts`) declares its tests: by
// number, and every one runs always.
import { expect, it } from 'vitest';

/** The numbers of the cases of track TIMPS, by the file they stand in. */
const NUMBERS = {
  preview: [7, 13, 16],
  load: [2, 4, 5, 6, 16, 17, 18],
  report: [14],
} as const;
/** A case: its number, what it says, its test and how long that may take. */
export type TimpsCase = [n: number, says: string, test: () => Promise<void>, ms: number];

/** Registers `cases` of `file`, and a test that none of its numbers is missing. */
export function register(file: keyof typeof NUMBERS, cases: readonly TimpsCase[]): void {
  const numbers = [...new Set(cases.map(([n]) => n))].sort((a, b) => a - b);
  it(`the cases of ${file} are listed: ${numbers.length}`, () => {
    expect(numbers).toEqual(NUMBERS[file]);
  });
  for (const [n, says, test, ms] of cases) it(`TIMPS case ${n}: ${says}`, test, ms);
}
