// How a read goes round a lead that cannot be read (autobuild/SPEC.md Q41.1624). A wire refuses the
// whole answer for one such lead, so the range is halved until the place is small, that place is
// noted as skipped and everything else is read. Pure: no clock, no database. The state is plain JSON
// that is kept between runs (`ads_lead_reads.narrow`).
//
// How much can be skipped depends on what the platform's list takes:
// - a beginning and an end (`submission`): halve down to 1 minute around the bad lead;
// - only a beginning (`day`, `instant`): find the earliest instant from which the list can be read,
//   what lies before it cannot be had;
// - one file of a form (`filter`): the form waits.
import type { LeadRule } from './rules.ts';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
export const MAX_SKIPPED = 100;

/**
 * How narrow a place gets. A platform that asks in days is halved to the hour: the hour in which it
 * answers again lies in the first day after the bad lead, whatever the zone of the account.
 */
const UNIT_MS = { submission: MINUTE_MS, day: 60 * MINUTE_MS, instant: 1000 } as const;

type FromIs = LeadRule['fromIs'];

function instant(text: string): number {
  const at = Date.parse(text);
  if (Number.isNaN(at)) throw new Error('lead_time_unreadable');
  return at;
}
const iso = (at: number): string => new Date(at).toISOString();

export interface NarrowState {
  fromIs: 'submission' | 'day' | 'instant';
  /** `halve` looks for the place; `check` asks a beginning not yet seen to work; `confirm` asks
   * once more what is about to be given up. */
  phase: 'halve' | 'check' | 'confirm';
  /** Where the range that could not be read began. */
  start: number;
  /**
   * The bad end known so far. With an end: everything before it is read, and the range from here to
   * `bad` fails. Only a beginning: the latest beginning known to fail.
   */
  low: number;
  /**
   * With an end: the end of the shortest range known to fail. Only a beginning: the earliest
   * beginning known to work, or, while `seen` is false, the end of the read.
   */
  high: number;
  /** Where the read ended when the narrowing began. */
  end: number;
  /** Only a beginning: an answer from `high` has arrived. */
  seen: boolean;
}

export interface Range {
  from: string;
  /** The end, which the wire takes as its `now`; null: the instant the read began. */
  to: string | null;
}

export type NarrowStep =
  | ({ kind: 'ask'; state: NarrowState } & Range)
  /**
   * The narrowing is over: `skipped` is noted (null: nothing has to be), and reading goes on at
   * `goOnAt`, up to the end the read had.
   */
  | {
      kind: 'end';
      skipped: { from: string; to: string } | null;
      goOnAt: string;
      /** With an end: nothing of the read is left after `goOnAt`, so it is complete. */
      done: boolean;
    }
  /** Nothing can be gone round: the read waits and begins again later. */
  | { kind: 'wait' };

const ask = (state: NarrowState, from: number, to: number | null): NarrowStep => ({
  kind: 'ask',
  state,
  from: iso(from),
  to: to === null ? null : iso(to),
});

/** Halfway between the two ends; with only a beginning a whole number of units. */
function middle(state: NarrowState): number {
  const unit = UNIT_MS[state.fromIs];
  const hasEnd = state.fromIs === 'submission';
  const half = (state.high - state.low) / 2;
  const step = hasEnd ? Math.floor(half) : Math.floor(half / unit) * unit;
  return state.low + Math.max(step, hasEnd ? 1 : unit);
}

function next(state: NarrowState): NarrowStep {
  const unit = UNIT_MS[state.fromIs];
  const hasEnd = state.fromIs === 'submission';
  if (state.high - state.low > unit) {
    const halving: NarrowState = { ...state, phase: 'halve' };
    const mid = middle(state);
    return hasEnd ? ask(halving, state.low, mid) : ask(halving, mid, null);
  }
  if (!hasEnd && !state.seen) return ask({ ...state, phase: 'check' }, state.high, null);
  const confirm: NarrowState = { ...state, phase: 'confirm' };
  return hasEnd ? ask(confirm, state.low, state.high) : ask(confirm, state.start, null);
}

/**
 * Begins to go round: the range from `from` to `to` (the instant the read began) has failed 3 times
 * with an error of class `unknown` on one page.
 */
export function startNarrow(input: { fromIs: FromIs; from: string; to: string }): NarrowStep {
  const { fromIs } = input;
  if (fromIs === 'filter') return { kind: 'wait' };
  const unit = fromIs === 'submission' ? 1 : UNIT_MS[fromIs];
  const start = Math.floor(instant(input.from) / unit) * unit;
  const end = Math.ceil(instant(input.to) / unit) * unit;
  return next({
    fromIs,
    phase: 'halve',
    start,
    low: start,
    high: Math.max(end, start),
    end: Math.max(end, start),
    seen: false,
  });
}

/**
 * The next step, given what became of the range that was asked: `ok` when it was read to its last
 * page, `failed` when a page of it failed with class `unknown`. Once is enough here: nothing is
 * given up before the last range was asked once more, and a place is tried again every day. Any
 * other answer (`rate`, `lost`, not sent) says nothing about a lead: the same range is asked again.
 */
export function narrow(state: NarrowState, outcome: 'ok' | 'failed'): NarrowStep {
  const hasEnd = state.fromIs === 'submission';
  const mid = middle(state);

  if (state.phase === 'confirm') {
    // With `ok` it was not a bad lead after all, and what was asked is read.
    const goOn = outcome === 'ok' && !hasEnd ? state.start : state.high;
    const skipped =
      outcome === 'ok'
        ? null
        : { from: iso(hasEnd ? state.low : state.start), to: iso(state.high) };
    // Else a bad lead at the very end, where the platform counts the end in, is asked for ever.
    return { kind: 'end', skipped, goOnAt: iso(goOn), done: hasEnd && goOn >= state.end };
  }
  if (state.phase === 'check') {
    // Even the end of the read fails: nothing can be given up for something that works.
    return outcome === 'ok' ? next({ ...state, seen: true }) : { kind: 'wait' };
  }
  if (hasEnd) {
    // The first half worked: the bad lead is in the second, whose end stays as it is.
    return next(outcome === 'ok' ? { ...state, low: mid } : { ...state, high: mid });
  }
  return next(outcome === 'ok' ? { ...state, high: mid, seen: true } : { ...state, low: mid });
}

/** A place that could not be read. */
export interface Skipped {
  from: string;
  to: string;
  /** How often it was tried again. */
  tries: number;
}

export interface SkippedList {
  skipped: Skipped[];
  /** Places that are tried no more: their leads may be lost. */
  maybeLost: { from: string; to: string }[];
}

/** In order of time, with places that overlap or touch made one. */
function joined(places: readonly Skipped[]): Skipped[] {
  const out: Skipped[] = [];
  for (const place of [...places].sort((a, b) => instant(a.from) - instant(b.from))) {
    const last = out.at(-1);
    if (!last || instant(place.from) > instant(last.to)) out.push({ ...place });
    else {
      if (instant(place.to) > instant(last.to)) last.to = place.to;
      last.tries = Math.min(last.tries, place.tries);
    }
  }
  return out;
}

/** Notes one more place. There are at most 100: the oldest goes, and it is said. */
export function addSkipped(
  skipped: readonly Skipped[],
  place: { from: string; to: string },
): SkippedList {
  const all = joined([...skipped, { from: place.from, to: place.to, tries: 0 }]);
  const over = all.splice(0, Math.max(0, all.length - MAX_SKIPPED));
  return { skipped: all, maybeLost: over.map(({ from, to }) => ({ from, to })) };
}

/**
 * What a later read, the daily one too, asks in place of `range`, and the places as they are then.
 * With an end the places are left out; their borders are asked again, because no platform is taken
 * to count an end in or out. With only a beginning the read begins after the last place it would
 * meet, and that place is widened back to where the read would have begun, so that trying it again
 * fetches what was left out.
 */
export function cutAtSkipped(
  range: Range,
  skipped: readonly Skipped[],
  fromIs: FromIs,
): { ranges: Range[]; skipped: Skipped[] } {
  const from = instant(range.from);
  const to = range.to === null ? Number.POSITIVE_INFINITY : instant(range.to);
  const places = joined(skipped);
  const met = places.filter((p) => instant(p.to) > from && instant(p.from) < to);
  if (met.length === 0) return { ranges: [range], skipped: places };

  if (fromIs === 'submission') {
    const ranges: Range[] = [];
    let at = from;
    for (const place of met) {
      if (instant(place.from) > at) ranges.push({ from: iso(at), to: place.from });
      at = Math.max(at, instant(place.to));
    }
    if (at < to) ranges.push({ from: iso(at), to: range.to });
    return { ranges, skipped: places };
  }
  if (fromIs === 'filter') return { ranges: [range], skipped: places };
  const after = Math.max(...met.map((p) => instant(p.to)));
  const widened = places.map((p) =>
    met.includes(p) && instant(p.from) > from ? { ...p, from: range.from } : p,
  );
  return {
    ranges: after < to ? [{ from: iso(after), to: range.to }] : [],
    skipped: joined(widened),
  };
}

/**
 * The daily second try. A place the platform no longer keeps is given up and reported. The others
 * are asked again once 24 hours have passed since `triedAt`; a place whose range is then read is
 * taken off the list by the caller.
 */
export function retrySkipped(input: {
  skipped: readonly Skipped[];
  /** When the places were last tried; null: never. */
  triedAt: string | null;
  rule: LeadRule;
  now: string;
}): SkippedList & { retry: (Range & { place: Skipped })[]; triedAt: string | null } {
  const now = instant(input.now);
  const kept = now - input.rule.keptDays * DAY_MS;
  const gone = input.skipped.filter((p) => instant(p.to) <= kept);
  const maybeLost = gone.map(({ from, to }) => ({ from, to }));
  let skipped = input.skipped.filter((p) => instant(p.to) > kept);
  const due = input.triedAt === null || now - instant(input.triedAt) >= DAY_MS;
  if (!due || skipped.length === 0)
    return { skipped, maybeLost, retry: [], triedAt: input.triedAt };
  skipped = skipped.map((p) => ({ ...p, tries: p.tries + 1 }));
  const retry = skipped.map((place) => ({
    from: iso(Math.max(instant(place.from), kept)),
    to: input.rule.fromIs === 'submission' ? place.to : null,
    place,
  }));
  return { skipped, maybeLost, retry, triedAt: input.now };
}
