// What ran 48 hours ago in an advertising account (docs/design/part-41.md, Q41.1306): the reader and
// the writer of the short list of sums an account keeps. Pure; the amounts are decided by `pace.ts`.
import { PACE, type PaceInput } from '../pace.ts';
import type { SumEntry } from './types.ts';

const HOUR = 3_600_000;
/** The time after which a sum counts as "what ran", and after which a campaign may grow again. */
export const GAP_MS = PACE.raiseGapHours * HOUR;
const MOST_ENTRIES = 200;

/** An ISO text in UTC as milliseconds. An error names the member, never its value. */
export function instant(text: string, member: string): number {
  const at = text.endsWith('Z') ? Date.parse(text) : Number.NaN;
  // A day that does not exist can be read as another one.
  if (Number.isNaN(at) || new Date(at).toISOString().slice(0, 19) !== text.slice(0, 19)) {
    throw new RangeError(`pace: wrong ${member}`);
  }
  return at;
}

export function iso(at: number): string {
  return new Date(at).toISOString();
}

/** The entries by time. Two of one instant keep their order: the later one is in force. */
function ordered(entries: readonly SumEntry[]): { at: number; entry: SumEntry }[] {
  return entries
    .map((entry) => {
      if (!Number.isSafeInteger(entry.minor) || entry.minor < 0) {
        throw new RangeError('pace: wrong minor');
      }
      return { at: instant(entry.at, 'at'), entry };
    })
    .sort((a, b) => a.at - b.at);
}

/** What ran 48 hours ago (Q41.1306). No entry above 0: `{ sumAgoMinor: 0, idle: true }`. */
export function sumAgo(
  entries: readonly SumEntry[],
  now: string,
): { sumAgoMinor: number; idle: boolean } {
  const ago = instant(now, 'now') - GAP_MS;
  const all = ordered(entries);
  const old = all.filter(({ at }) => at <= ago).map(({ entry }) => entry.minor);
  const ran = old.findLast((minor) => minor > 0);
  if (ran !== undefined) return { sumAgoMinor: ran, idle: old.at(-1) === 0 };
  const above = all.map(({ entry }) => entry.minor).filter((minor) => minor > 0);
  return { sumAgoMinor: above.length > 0 ? Math.min(...above) : 0, idle: true };
}

/** The list after the sum became `minor` at `at`: never before the last entry, unchanged sum: no entry, old ones dropped, at most 200. */
export function withSum(entries: readonly SumEntry[], next: SumEntry, now: string): SumEntry[] {
  const ago = instant(now, 'now') - GAP_MS;
  const all = ordered(entries);
  const [offered] = ordered([next]);
  const last = all.at(-1);
  if (offered && offered.entry.minor !== (last?.entry.minor ?? 0)) {
    const early = last !== undefined && offered.at < last.at;
    all.push(early ? { at: last.at, entry: { ...next, at: last.entry.at } } : offered);
  }
  // What `sumAgo` answers from now on is this entry or a later one.
  const first = all.findLastIndex(({ at, entry }) => at <= ago && entry.minor > 0);
  let list = all.slice(Math.max(first, 0)).map(({ entry }) => entry);
  while (list.length > MOST_ENTRIES) list = oneLess(list);
  return list;
}

/**
 * The list without one entry between the first and the last, so that `sumAgo` answers at no later
 * instant more than before: too little room is the safe side.
 */
function oneLess(list: readonly SumEntry[]): SumEntry[] {
  const without = (index: number) => list.filter((_, each) => each !== index);
  const inner = (test: (entry: SumEntry, index: number) => boolean) =>
    list.findIndex((entry, index) => index > 0 && index < list.length - 1 && test(entry, index));

  // The first one that is higher than the last one above 0 before it.
  let ran = 0;
  const higher = inner((entry, index) => {
    ran = list[index - 1]?.minor || ran;
    return ran > 0 && entry.minor > ran;
  });
  if (higher > 0) return without(higher);

  // One that changes nothing.
  const same = inner((entry, index) => entry.minor === list[index - 1]?.minor);
  if (same > 0) return without(same);

  // Cuts only: of the first two above 0 the higher goes, and the lower one takes its instant.
  const high = inner((entry) => entry.minor > 0);
  const low = inner((entry, index) => index > high && entry.minor > 0);
  const { minor } = list[low] as SumEntry;
  return without(low).map((entry, index) => (index === high ? { ...entry, minor } : entry));
}

/** The same account at a later instant, if nothing changes until then. */
export function paceAt(input: PaceInput, entries: readonly SumEntry[], at: string): PaceInput {
  return { ...input, now: at, ...sumAgo(entries, at) };
}
