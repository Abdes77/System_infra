// The window rule of the Notion source (Q40.280): for each answer of a query, sorted by
// `created_time` ascending, which results are handed on and what is asked next. Pure: no calls, no
// clock, no state, no knowledge of cells. The source only carries it out.
//
// `w` is the minute a query starts at (`created_time` on or after it; null: from the first row),
// `t` the minute followed by the vendor's cursor `c`, `held` the results held back for the next
// query. `created` has one time per result of any kind, in the answer's order. `hand` is how many of
// the first results are handed on; `next: null` is the end. With `L` the minute of the last result
// and "more" = a `next` or `capped`:
//
// 1. No result: with `next` follow it, all else kept, and `gone` is 0. `capped` without `next`:
//    `refused` while a minute is followed, else `bad_answer`. Neither: the end, and what was held
//    back never came (`gone` is `held`).
// 2. Not more: hand on all; the end.
// 3. Results of a minute before `L`: hand on only those; a new query from `L`, which holds back the
//    results of `L`. They come again there and are handed on then, once.
// 4. All of minute `L`, and no minute followed yet or `L` is the one: with `next` hand on all and
//    follow it. Without (so `capped`): `refused`, the minute holds more than one query can give.
// 5. All of `L`, but an earlier minute is followed: hand on none, a new query from `L`.
//
// `bad_answer`: a time that is none, before `w`, before `t`, or before the one above it. `gone` is
// `held` when the first results of a new query show none of the minute `w`, else 0.
//
// Nothing is lost or repeated, whatever is trashed or made meanwhile; the vendor's limit of one
// query stands nowhere here, and no ids are kept. One assumption: one chain of cursors gives each
// row once.
//
// Known and kept: exactly as many rows in one minute as a query can give (10,000), with later rows
// behind them, are refused, since the answer cannot be told from more of them. The same number in
// the last minute is whole.
import { isoTime } from './cells.ts';

export interface Place<C> {
  w: string | null;
  t: string | null;
  c: C | null;
  held: number;
}

export interface Answer<C> {
  created: readonly string[];
  next: C | null;
  capped: boolean;
}

export type Step<C> =
  | { hand: number; next: Place<C> | null; gone: number }
  | { stop: 'refused' | 'bad_answer' };

/** The minute of a time, cut down, as `YYYY-MM-DDTHH:mm:00.000Z`; a plain date is no time. */
export function minuteOf(value: string): string | null {
  const iso = isoTime(value);
  return iso === null || iso.length === 10 ? null : `${iso.slice(0, 16)}:00.000Z`;
}

/** The minutes of an answer; null when one is no time or stands out of order. */
function minutesOf<C>(place: Place<C>, created: readonly string[]): string[] | null {
  const minutes: string[] = [];
  // `t` is never before `w`: the later of the two is the floor of the first result.
  let floor = place.t ?? place.w ?? '';
  for (const value of created) {
    const minute = minuteOf(value);
    if (minute === null || minute < floor) return null;
    minutes.push(minute);
    floor = minute;
  }
  return minutes;
}

export function step<C>(place: Place<C>, answer: Answer<C>): Step<C> {
  const { w, t, held } = place;
  const { next, capped } = answer;
  const minutes = minutesOf(place, answer.created);
  if (minutes === null) return { stop: 'bad_answer' };

  const first = minutes[0];
  const last = minutes.at(-1);
  if (first === undefined || last === undefined) {
    if (next !== null) return { hand: 0, next: { w, t, c: next, held }, gone: 0 };
    if (capped) return { stop: t === null ? 'bad_answer' : 'refused' };
    return { hand: 0, next: null, gone: held };
  }

  const gone = t === null && first !== w ? held : 0;
  const count = minutes.length;
  if (next === null && !capped) return { hand: count, next: null, gone };

  /** A new query from the minute of the last result, whose results of it come again there. */
  const from = (hand: number): Step<C> => ({
    hand,
    next: { w: last, t: null, c: null, held: count - hand },
    gone,
  });
  if (first !== last) return from(minutes.indexOf(last));
  if (t !== null && t !== last) return from(0);
  if (next === null) return { stop: 'refused' };
  return { hand: count, next: { w, t: last, c: next, held: 0 }, gone };
}
