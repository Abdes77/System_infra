// Which `date-fns` patterns a plan may name (design part 40, 14.3). `planIssues` asks before a
// plan is accepted and the transforms ask again before every parse: a pattern that passes is one
// `date-fns` reads without throwing and without writing to the console.
import { utc } from '@date-fns/utc';
// By their own files: the index of `date-fns` loads all its 304.
import { format } from 'date-fns/format';
import { isValid } from 'date-fns/isValid';
import { parse } from 'date-fns/parse';

const MAX_LENGTH = 40;

/** A quote sign, a quoted text, a run of one allowed letter (group 1) or one separator. */
const TOKEN = /''|'(?:''|[^'])+'|([yMdHhmsa])\1*|[/.,: -]/y;

/** The longest run of each allowed letter. */
const LONGEST: ReadonlyMap<string, number> = new Map(
  Object.entries({ y: 4, M: 4, d: 2, H: 2, h: 2, m: 2, s: 2, a: 3 }),
);

// 2 January: day and month differ, so a swap shows, and written as `12` without a sign between
// them they read as December, so `yyyyMd` is refused. One minute and one second past one: `Hmm`
// writes `101`, which reads as 10:01, so a time without its signs is refused as well.
const FIXED = { year: 2023, month: 0, day: 2 };
const FIXED_INSTANT = new Date(Date.UTC(FIXED.year, FIXED.month, FIXED.day, 1, 1, 1));
/** `yy` is read as the year of this century. */
const REFERENCE = new Date(Date.UTC(2000, 0, 1));

/** How long the one run of each letter outside quotes is; null when the pattern has another sign. */
function letterRuns(pattern: string): Map<string, number> | null {
  const runs = new Map<string, number>();
  for (let at = 0; at < pattern.length; at = TOKEN.lastIndex) {
    TOKEN.lastIndex = at;
    const token = TOKEN.exec(pattern);
    if (token === null) return null;
    const letter = token[1];
    if (letter === undefined) continue;
    const length = token[0].length;
    if (runs.has(letter) || length > (LONGEST.get(letter) ?? 0)) return null;
    runs.set(letter, length);
  }
  return runs;
}

/** Whether `pattern` names one day: a year, a month and a day once each, and a time if any. */
export function isDateFormat(pattern: string): boolean {
  if (pattern.length > MAX_LENGTH) return false;
  const runs = letterRuns(pattern);
  if (runs === null) return false;
  const year = runs.get('y');
  if ((year !== 2 && year !== 4) || !runs.has('M') || !runs.has('d')) return false;
  if (runs.has('h') && (!runs.has('a') || runs.has('H'))) return false;
  try {
    const written = format(FIXED_INSTANT, pattern, { in: utc });
    const read = parse(written, pattern, REFERENCE, { in: utc });
    return (
      isValid(read) &&
      read.getUTCFullYear() === FIXED.year &&
      read.getUTCMonth() === FIXED.month &&
      read.getUTCDate() === FIXED.day &&
      // The time, as far as the pattern has one.
      format(read, pattern, { in: utc }) === written
    );
  } catch {
    // `date-fns` throws for tokens that exclude each other, such as `HH` with `a`.
    return false;
  }
}
