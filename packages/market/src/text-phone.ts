// Telephone numbers in a searched form (Q56.1808). Every step below reads a bounded number of
// characters or groups at each place, so the time is linear.
import type { Span } from './text-fold.ts';

/** A row of digits. `start` is where its `+` stands, when it has one. */
type Group = { start: number; first: number; end: number; digits: string; plus: boolean };

// Spaces, dots at any height, brackets of any kind, slashes and dashes.
const SEPARATORS = /^[\s.·•‧∙⋅・\p{Ps}\p{Pe}/\\⁄∕\p{Pd}−]*$/u;
const DATE_SIGN = /^[./\p{Pd}−]$/u;
const CALL_WORD =
  /(tel|telefon|telefonnummer|tlf|tfn|ph|phone|fon|mob|mobil|mobile|call|ring|nr|whatsapp)$/;
const DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** The characters between two groups are separators, `max` at most. */
function joins(text: string, a: Group, b: Group, max: number): boolean {
  if (b.plus || b.first - a.end > 2 * max) return false;
  const gap = text.slice(a.end, b.first);
  return [...gap].length <= max && SEPARATORS.test(gap);
}

/** The groups of digits of `text`, without those that a letter directly before excuses. */
function groups(text: string): (Group | null)[] {
  return Array.from(text.matchAll(/\d+/g), (found) => {
    const first = found.index;
    const end = first + found[0].length;
    const letter = /\p{L}$/u.test(text.slice(Math.max(0, first - 2), first));
    if (letter && !CALL_WORD.test(text.slice(Math.max(0, first - 13), first))) return null;
    let plus = -1;
    for (let i = first - 1; i >= 0 && i >= first - 4; i -= 1) {
      const c = text[i] as string;
      if (c === '+') plus = i;
      if (c === '+' || !SEPARATORS.test(c)) break;
    }
    const start = plus < 0 ? first : plus;
    return { start, first, end, digits: found[0], plus: plus >= 0 };
  });
}

/** The longest chains of groups whose gaps hold `max` separators at most. */
function runs(text: string, all: (Group | null)[], max: number): Group[][] {
  const out: Group[][] = [];
  let run: Group[] | undefined;
  for (const group of all) {
    const last = run?.at(-1);
    if (group && run && last && joins(text, last, group, max)) run.push(group);
    else {
      run = group ? [group] : undefined;
      if (run) out.push(run);
    }
  }
  return out;
}

const isYear = (s: string) => s.length === 4 && Number(s) >= 1850 && Number(s) <= 2100;

/** The three groups from `i` on are written as one date: day and month in either order. */
function isDate(text: string, run: Group[], i: number): boolean {
  const [a, b, c] = [run[i], run[i + 1], run[i + 2]];
  if (!a || !b || !c || a.plus) return false;
  const sign = text.slice(a.end, b.first);
  if (!DATE_SIGN.test(sign) || text.slice(b.end, c.first) !== sign) return false;
  const yearFirst = isYear(a.digits);
  const year = yearFirst ? a.digits : c.digits;
  const [x, y] = yearFirst ? [b.digits, c.digits] : [a.digits, b.digits];
  if (!isYear(year) || x.length > 2 || y.length > 2) return false;
  const leap = Number(year) % 4 === 0 && (Number(year) % 100 !== 0 || Number(year) % 400 === 0);
  const valid = (month: number, day: number) =>
    day >= 1 &&
    day <= (DAYS[month - 1] ?? 0) &&
    (month !== 2 || day < 29 || leap) &&
    month >= 1 &&
    month <= 12;
  // With the year first the month comes next; otherwise either of the two may be the month.
  return valid(Number(x), Number(y)) || (!yearFirst && valid(Number(y), Number(x)));
}

/** A `+`, `00` or `0` at the start. A group of three or more zeros alone is the end of a price. */
const dials = (g: Group) => g.plus || (g.digits.startsWith('0') && !/^000+$/.test(g.digits));

const total = (run: Group[]) => run.reduce((sum, g) => sum + g.digits.length, 0);

const span = (run: Group[]): Span => [(run[0] as Group).start, (run.at(-1) as Group).end];

/** From one time of the day to another, at a quarter of an hour: `08.00-16.30`. */
const HOURS =
  /^(?:[01]?\d|2[0-4])\.(?:00|15|30|45)\s?[\p{Pd}−]\s?(?:[01]?\d|2[0-4])\.(?:00|15|30|45)$/u;

/** Exactly one date, the hours of a day, or nothing but years. */
function isExcused(text: string, run: Group[]): boolean {
  if (run.length === 4 && HOURS.test(text.slice(...span(run)))) return true;
  if (run.length === 3 && isDate(text, run, 0)) return true;
  return run.every((g) => !g.plus && isYear(g.digits));
}

/** A run of 15 digits or fewer as a whole. */
function whole(text: string, run: Group[], min: number): Span[] {
  const digits = total(run);
  const enough = digits >= min || (digits >= 7 && dials(run[0] as Group));
  return enough && digits <= 15 && !isExcused(text, run) ? [span(run)] : [];
}

/**
 * A run of 15 digits or fewer that does not itself begin with `+`, `00` or `0`, from the first group
 * that does and is no part of what stands before it: two signs or more lie between them, as after
 * the end of a sentence (`2015. 070 - 123 45 67`), or it is no thousands of a price: it has three
 * digits or more and follows a group too long for a price (`2015 070 - 123 45 67`, not
 * `1 050 000 - 1 250 000`), it has more than three (`9 0701234`), or the digits stand one by one
 * (`9 0 7 0 1 2 3 4`).
 */
function later(text: string, run: Group[]): Span[] {
  const i = run.findIndex((group, at) => {
    const before = run[at - 1];
    if (!before || !dials(group)) return false;
    const apart = [...text.slice(before.end, group.first)].length > 1;
    const { length } = group.digits;
    const single = length === 1 && run[at + 1]?.digits.length === 1;
    return apart || length > 3 || single || (length === 3 && before.digits.length > 3);
  });
  return i < 0 ? [] : whole(text, run.slice(i), Number.POSITIVE_INFINITY);
}

/** The numbers within a run of more than 15 digits: each starts with `+`, `00` or `0`. */
function parts(text: string, run: Group[]): Span[] {
  const out: Span[] = [];
  let i = 0;
  while (i < run.length) {
    const first = run[i] as Group;
    if (isDate(text, run, i)) {
      i += 3;
      continue;
    }
    let end = i;
    let digits = 0;
    if (dials(first)) {
      for (; end < run.length; end += 1) {
        const next = (run[end] as Group).digits.length;
        // What stands before a date is a number of its own only when it is long enough for one.
        if (digits + next > 15 || (digits >= 7 && isDate(text, run, end))) break;
        digits += next;
      }
    }
    const part = run.slice(i, end);
    if (digits >= 7 && !isExcused(text, part)) {
      out.push(span(part));
      i = end;
    } else i += 1;
  }
  return out;
}

/** What stands before, between and after the dates of a run that holds one. */
function besideDates(text: string, run: Group[]): Group[][] {
  const out: Group[][] = [[]];
  for (let i = 0; i < run.length; i += 1) {
    if (isDate(text, run, i)) {
      out.push([]);
      i += 2;
    } else out.at(-1)?.push(run[i] as Group);
  }
  return out.length > 1 ? out.filter((part) => part.length > 0) : [];
}

/** The telephone numbers of `text`, none within or across another. */
export function phones(text: string): Span[] {
  const all = groups(text);
  const found: Span[] = [];
  // With three signs in a gap, a number begins with `+`, `00` or `0`.
  for (const run of runs(text, all, 3)) {
    if (total(run) > 15) found.push(...parts(text, run));
    else if (dials(run[0] as Group)) found.push(...whole(text, run, Number.POSITIVE_INFINITY));
    else found.push(...later(text, run));
  }
  // With two, nine digits are enough.
  for (const run of runs(text, all, 2)) {
    if (total(run) <= 15) found.push(...whole(text, run, 9));
    else {
      found.push(...parts(text, run));
      // A date makes no number beside it too long to be one.
      for (const part of besideDates(text, run)) found.push(...whole(text, part, 9));
    }
  }
  found.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const out: [number, number][] = [];
  for (const [start, end] of found) {
    const last = out.at(-1);
    if (last && start < last[1]) last[1] = Math.max(last[1], end);
    else out.push([start, end]);
  }
  return out;
}
