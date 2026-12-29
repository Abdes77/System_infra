// The switch of the attack cases of track TIMPS (`preview.ts`, `load.ts`, `report.ts`), which stand
// before the code they test (TIMPSS02): a case is registered once a file of `ready/` names it, or
// with TIMPS_CASES=all. The step that builds the code adds its own file there, for example
// `["preview:7", "preview:16"]`. No case is ever skipped or marked: one that is not named is not
// registered, and the test every file always has says how many there are.
//
// TIMPSS12a removes this file, the folder `ready/` and TIMPS_CASES: every case runs always then.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

/** The entries of every `*.json` of a folder; none for a folder that is not there. */
export function entriesOf(folder: URL): string[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .flatMap((name) => {
      const entries: unknown = JSON.parse(readFileSync(new URL(name, folder), 'utf8'));
      if (!Array.isArray(entries) || !entries.every((entry) => typeof entry === 'string')) {
        throw new Error(`${name}: not a list of entries`);
      }
      return entries as string[];
    });
}
/** Whether the switch names `entry`. */
export const isReady = (entry: string, entries: readonly string[]): boolean =>
  process.env.TIMPS_CASES === 'all' || entries.includes(entry);

/** The numbers of the cases, by the file they stand in. */
const NUMBERS = {
  preview: [7, 13, 16],
  load: [2, 4, 5, 6, 16, 17, 18],
  report: [14],
} as const;
export type CaseFile = keyof typeof NUMBERS;

/** A case: its number, what it says, its test and how long that may take. */
export type TimpsCase = [n: number, says: string, test: () => Promise<void>, ms: number];

/** Registers the test that lists the cases of `file`, and those of `cases` that are ready. */
export function register(file: CaseFile, cases: readonly TimpsCase[]): void {
  const entries = entriesOf(new URL('./ready/', import.meta.url));
  const numbers = [...new Set(cases.map(([n]) => n))].sort((a, b) => a - b);
  it(`the cases of ${file} are listed: ${numbers.length}`, () => {
    expect(numbers).toEqual(NUMBERS[file]);
    const known = Object.entries(NUMBERS).flatMap(([name, all]) => all.map((n) => `${name}:${n}`));
    expect(
      entries.filter((entry) => !known.includes(entry)),
      'entries that name no case',
    ).toEqual([]);
  });
  for (const [n, says, test, ms] of cases) {
    if (isReady(`${file}:${n}`, entries)) it(`TIMPS case ${n}: ${says}`, test, ms);
  }
}
