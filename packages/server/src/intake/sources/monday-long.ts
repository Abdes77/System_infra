// The state of a read of the source `monday` over many answers and many cursors, as pure functions:
// after this answer, what is counted and what comes next. monday.ts makes the calls and keeps the
// state (`Course`) in its cursor.
//
// Rows that move. No page of the vendor says that a cursor freezes its list, so a row can go to where
// the read has already been. The rule: a read that cannot rule a loss out is never a plain end. The
// first answer says how many rows there are (`expected`). A row handed on is counted against that when
// it is older than the read and was not on the page before; what is short at the end is how many rows
// at most may be missing. A row that was edited or deleted during the read is short too: meant so. A
// read that ends with its first answer is held against the number as well: all its rows count, and
// where the vendor gives no number that is said.
//
// Long boards. A cursor dies after 60 minutes, and the same board begun anew dies again. A board that
// takes over 100 calls, or fewer where the budget of a minute pays only a page or two, is read group by
// group where it can be, each with a cursor of its own, and a dead cursor costs that group alone. What
// cannot end that way is refused, never read a third time.
//
// Known limits:
// - Whether `updated_at` moves with a change of place or group is not known; a move that leaves it
//   alone can be missed. So can a shift by more than a whole page between two calls.
// - If a cursor stands for a row and just that row is moved, the read goes on from its new place: rows
//   come and count twice, which can hide a later loss.
// - On a multi-level board the calls worked out are a lower bound, and a lost lower row shows only as
//   `rows_not_compared`, until the live check shows what `items_count` counts. If it names the top rows
//   only, and as many or more top rows are lost as there are lower ones, the count looks like one of
//   all levels: the loss is told too small, or not at all where the two are equal.
// - If the vendor's cursor counts in pages of the limit it is sent with, a size that changes loses rows and
//   repeats others; the loss is told too small by the rows that came again.
// - Rows handed on again count again in the 250,000 rows the runner allows an object.
import { z } from 'zod';
import { SOURCE_LIMITS } from './define.ts';

/** What decides over a read, as numbers a test can lower. */
export interface CourseLimits {
  /** More calls than this with one cursor, and the board is long. */
  long: number;
  /** More calls than this with one cursor do not fit in its 60 minutes: 2.4 s a call, our judgement. */
  calls: number;
  /** The largest `items_count` that is read. Of parents it says nothing about the rows. */
  rows: number;
}
export const COURSE_LIMITS: CourseLimits = {
  long: 100,
  calls: 1_500,
  rows: SOURCE_LIMITS.objectRows,
};

/** The minutes of a cursor's hour that are planned with; the rest is for refusals and slow answers. */
const PLANNED_MINUTES = 48;

/**
 * The limits where the budget of a minute pays only so many pages. At one page a minute a cursor is
 * dead after 60 of them: a board of 61 to 100 calls that is not long would begin anew without end.
 */
export const limitsAt = (
  pagesAMinute: number,
  most: CourseLimits = COURSE_LIMITS,
): CourseLimits => ({
  ...most,
  long: Math.min(most.long, PLANNED_MINUTES * Math.max(1, Math.floor(pagesAMinute))),
});

const COUNT = z.int().min(0);
/** What was handed on; a row that was on the page before too is in none of the numbers. */
const TALLY = z.strictObject({
  rows: COUNT,
  /** Rows made before the read began. */
  older: COUNT,
  /** Of these the ones that were not changed since either: they stand for the expected ones. */
  counted: COUNT,
  /** Of the counted ones those of the top level. */
  top: COUNT,
  /** All rows below the top level. */
  below: COUNT,
});
type Tally = z.infer<typeof TALLY>;
const NOTHING: Tally = { rows: 0, older: 0, counted: 0, top: 0, below: 0 };

export const COURSE = z
  .strictObject({
    /** The vendor's count in the first answer of the whole read, and when that began, less a minute. */
    expected: COUNT.nullable(),
    began: z.int(),
    /** Once long, always long. */
    long: z.boolean(),
    /** The next question is answered with `too_large`, without a request. */
    refused: z.boolean(),
    /** The group that is read; `null` while the board counts as one. */
    group: z.string().min(1).max(200).nullable(),
    /** How often the cursor of this group, or of the board that counts as one, has died. */
    died: COUNT.max(1),
    /** Pages with rows by the present cursor, and the rows of the first of them. */
    calls: COUNT,
    first: COUNT,
    /** The groups that are finished, and what the present cursor gave. */
    done: TALLY,
    now: TALLY,
    /** The ids of the last page with rows. */
    before: z.array(z.string().min(1)).max(500),
  })
  .refine(({ long, refused, group, died }) => long || !(refused || group !== null || died > 0));
/** Where a read stands, beside the vendor's cursor. */
export type Course = z.infer<typeof COURSE>;

/** A row as it is counted; its times as `isoTime` gives them. */
export interface Seen {
  id: string;
  created: string | null;
  updated: string | null;
  top: boolean;
}

/** What an answer says about the way. */
export interface Answer {
  /** Each id once. */
  rows: readonly Seen[];
  /** Whether the vendor gave a cursor to go on with. */
  more: boolean;
  /** Whether it is the first page of its cursor. */
  first: boolean;
  /** The ids of all groups; none for a board that cannot be read by them. */
  groups: readonly string[];
  /** Whether the rows are of every level. */
  levels: boolean;
  /** The rows the next request with this cursor would ask for. */
  limit: number;
  /**
   * Calls made in the time of this cursor that no page of these rows took: the subitems asked for by
   * id. They count as made; how many are still to come, those behind say nothing of.
   */
  beside?: number;
}

/** A first page is asked for: of the board, or of `course.group`. */
type Start = { to: 'start'; course: Course; rowsKept: boolean };
/** The board is too long; this answer hands no rows on. */
export type Refused = { to: 'refused'; course: Course; calls: number };
export type Step =
  /** The vendor's cursor is followed. */
  | { to: 'next'; course: Course }
  | Start
  /** Everything was read: so many rows at most may be missing, so many were compared with nothing. */
  | { to: 'end'; moved: number; notCompared: number }
  | Refused;

/** The clocks of the vendor and ours may differ by as much. */
const CLOCKS_MS = 60_000;

/** The course of a new read, from its first answer. */
export const newCourse = (expected: number | null, now: Date): Course => ({
  expected,
  began: now.getTime() - CLOCKS_MS,
  long: false,
  refused: false,
  group: null,
  died: 0,
  calls: 0,
  first: 0,
  done: NOTHING,
  now: NOTHING,
  before: [],
});

/** Nothing was read yet by the present cursor. */
const EMPTIED = { calls: 0, first: 0, now: NOTHING } as const;

const sumOf = (a: Tally, b: Tally): Tally => ({
  rows: a.rows + b.rows,
  older: a.older + b.older,
  counted: a.counted + b.counted,
  top: a.top + b.top,
  below: a.below + b.below,
});

function tallyOf(rows: readonly Seen[], { before, began }: Course): Tally {
  const known = new Set(before);
  // A later one is new, or may come from another place.
  const isOld = (at: string | null): boolean => at !== null && Date.parse(at) <= began;
  const tally = { ...NOTHING };
  for (const { id, created, updated, top } of rows) {
    // One row moved to the front shifts all others: this one would stand for the one that is lost.
    if (known.has(id)) continue;
    tally.rows += 1;
    if (!top) tally.below += 1;
    if (!isOld(created)) continue;
    tally.older += 1;
    if (!isOld(updated)) continue;
    tally.counted += 1;
    if (top) tally.top += 1;
  }
  return tally;
}

/**
 * The calls of the present cursor, made and left. A page gives as many rows as the ones after the first
 * did on average; the first one asks for fewer, so it says nothing.
 */
function callsOf(
  { expected, calls, first, done, now }: Course,
  limit: number,
  beside: number,
): number {
  // The rows of the finished groups were handed on too.
  const left = Math.max(0, (expected ?? 0) - done.rows - now.rows);
  const since = now.rows - first;
  const [rows, pages] = calls > 1 && since > 0 ? [since, calls - 1] : [limit, 1];
  return beside + calls + Math.ceil((left * pages) / rows);
}

/** The smallest id, as text, after this one. No list is kept, so none is skipped when one goes. */
const groupAfter = (groups: readonly string[], present: string | null): string | null =>
  groups.reduce<string | null>(
    (least, id) =>
      (present === null || id > present) && (least === null || id < least) ? id : least,
    null,
  );

const refused = (course: Course, limit: number, beside: number): Refused => ({
  to: 'refused',
  course: { ...course, long: true, refused: true, before: [] },
  calls: Math.max(1, callsOf(course, limit, beside)),
});

/** Everything that was handed on against what the vendor said there was. */
function ended({ expected, done, now }: Course, levels: boolean): Step {
  const all = sumOf(done, now);
  // With no row at all there is still nothing that rules a loss out.
  if (expected === null) return { to: 'end', moved: 0, notCompared: Math.max(1, all.rows) };
  // The number names the top rows only.
  if (levels && all.older > expected && all.top <= expected) {
    return { to: 'end', moved: expected - all.top, notCompared: all.below };
  }
  if (all.counted > expected) return { to: 'end', moved: 0, notCompared: all.rows };
  return { to: 'end', moved: expected - all.counted, notCompared: 0 };
}

/** What comes after an answer. A group that is gone is an answer without rows and without more. */
export function stepAfter(
  course: Course,
  { rows, more, first, groups, levels, limit, beside = 0 }: Answer,
  most: CourseLimits = COURSE_LIMITS,
): Step {
  // The first answer of the whole read is one look at the list: nothing could move under it. Fewer
  // rows than the vendor counts beside them are missing all the same.
  if (!more && first && course.group === null && course.died === 0) {
    const { expected } = course;
    if (expected === null) return { to: 'end', moved: 0, notCompared: Math.max(1, rows.length) };
    // With more rows than that on a board of levels the number can only be one of the top rows.
    const topsOnly = levels && rows.length > expected;
    const came = topsOnly ? rows.filter(({ top }) => top).length : rows.length;
    return { to: 'end', moved: Math.max(0, expected - came), notCompared: 0 };
  }
  const tally = tallyOf(rows, course);
  // A page without rows is no call: it must not make a board long.
  const given = rows.length > 0;
  const read: Course = {
    ...course,
    calls: course.calls + (given ? 1 : 0),
    first: given && course.calls === 0 ? tally.rows : course.first,
    now: sumOf(course.now, tally),
    before: given ? rows.map(({ id }) => id) : course.before,
  };

  if (!more) {
    const group = read.group === null ? null : groupAfter(groups, read.group);
    if (group === null) return ended(read, levels);
    const done = sumOf(read.done, read.now);
    return { to: 'start', rowsKept: true, course: { ...read, ...EMPTIED, done, group, died: 0 } };
  }
  if (read.group !== null) {
    // How many rows a group has, the vendor does not say.
    return beside + read.calls > most.calls
      ? refused(read, limit, beside)
      : { to: 'next', course: read };
  }

  if (read.expected !== null && read.expected > most.rows) {
    return refused(read, limit, beside);
  }
  const calls = callsOf(read, limit, beside);
  const long = read.long || calls > most.long;
  // One found long by its calls alone takes more of them than its count says.
  const group = groups.length < Math.max(calls, most.long + 1) ? groupAfter(groups, null) : null;
  if (first && long && group !== null) {
    const begun = { ...read, ...EMPTIED, before: [], long, group, died: 0 };
    return { to: 'start', rowsKept: false, course: begun };
  }
  return calls > most.calls
    ? refused(read, limit, beside)
    : { to: 'next', course: { ...read, long } };
}

/**
 * What comes after the vendor's cursor has died: its group, or the board that counts as one, begins
 * anew once. `null` for a board that is not long: the caller begins anew.
 */
export function stepAfterDeath(course: Course, limit: number, beside = 0): Start | Refused | null {
  if (!course.long) return null;
  if (course.died > 0) return refused(course, limit, beside);
  return { to: 'start', rowsKept: false, course: { ...course, ...EMPTIED, before: [], died: 1 } };
}
