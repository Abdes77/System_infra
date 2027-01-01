// What the times of KWS5 (./kws5.mjs) and KWS7 (./kws7.mjs) say, and whether that meets their
// targets. Pure. A 95th percentile is the nearest rank of all times there are: none is left out.
import { differencesOf } from './kws7-texts.mjs';
import { intervalOf, p95 } from './kws9-ratio.mjs';
import { STATES } from './load-plan.mjs';

/** KWS5: the 95th percentile of a page that is asked for again and of a new one, in ms. */
export const MOST_KNOWN_MS = 50;
export const MOST_NEW_MS = 250;
/** What `setDbLimits` of apps/site/server/index.ts allows: three for the tenants, two for the platform. */
export const MOST_CONNECTIONS = 5;
/** KWS7: with the load over without it, and a quiet stretch over the one before. */
export const MOST_RATIO = 1.05;

export const sumOf = (counts) => Object.values(counts).reduce((sum, count) => sum + count, 0);
const round = (number, digits = 1) => Number(number.toFixed(digits));
const listed = (counts) =>
  Object.entries(counts)
    .map(([what, count]) => `${count} x ${what}`)
    .join(', ');

/** Requests of one kind in words: how many, the middle one, the 95th percentile, the slowest. */
export function wordsOf({ times = [], wrong = {} } = {}) {
  const sorted = times.toSorted((a, b) => a - b);
  const said =
    sorted.length === 0
      ? 'none answered'
      : `p95 ${round(p95(sorted))} ms (middle ${round(sorted[Math.floor(sorted.length / 2)])}, slowest ${round(sorted.at(-1))}, ${sorted.length} pages)`;
  return sumOf(wrong) === 0 ? said : `${said}, errors: ${listed(wrong)}`;
}

/**
 * KWS5: `load` is what ./load-client.mjs answered, `connections` the most the app held at once.
 * `missed` names every number that misses its target; each alone is a miss. A number that is not
 * there misses, too.
 */
export function judgePages({ load, connections }) {
  const { known = { times: [], wrong: {} }, new: fresh = { times: [], wrong: {} } } = load.kinds;
  const errors = sumOf(known.wrong) + sumOf(fresh.wrong);
  const answered = known.times.length + fresh.times.length + errors;
  const [knownMs, newMs] = [p95(known.times), p95(fresh.times)];
  const missed = [];
  const most = (what, value, limit) => {
    if (!(value <= limit)) missed.push(`${what} ${round(value)}, at most ${limit}`);
  };
  most('p95 in ms of a page from memory', knownMs, MOST_KNOWN_MS);
  most('p95 in ms of a new page', newMs, MOST_NEW_MS);
  most('errors', errors, 0);
  most('database connections', connections, MOST_CONNECTIONS);
  // An app that answers has one: who counted none looked in the wrong place.
  if (connections === 0) missed.push('no database connection was seen');
  if (load.sent !== load.planned || answered !== load.planned) {
    missed.push(`${load.sent} sent and ${answered} answered of ${load.planned} planned`);
  }
  return {
    value: { knownP95Ms: round(knownMs), newP95Ms: round(newMs), errors, connections },
    missed,
    pass: missed.length === 0,
  };
}

// ---------- KWS7 ----------

/** The times of KWS7: one list for each of the two things that are timed. */
export const TIMED = ['list', 'home'];
const TIMED_WORDS = { list: 'records.list', home: 'the home page' };

/**
 * What one reading says: `samples` are `{ turn, what, ms, ok }`, `turn` the number of the turn in
 * which the call was due. For each of `TIMED` the 95th percentile of all calls of a state, `ratio`
 * and `control` over the quiet one, and `quietRatio`, the stretch after all turns over the one
 * before them. A call that failed is counted and has no time.
 */
export function readingOf(turns, samples) {
  const out = { failed: samples.filter(({ ok }) => !ok).length, quietRatio: 0 };
  for (const what of TIMED) {
    const of = (kind) =>
      samples.filter((one) => one.ok && one.what === what && turns[one.turn].kind === kind);
    const ms = Object.fromEntries(
      [...STATES, 'before', 'after'].map((kind) => [kind, p95(of(kind).map((one) => one.ms))]),
    );
    const calls = Math.min(...STATES.map((kind) => of(kind).length));
    // How sure the ratio is, by drawing whole rounds of turns again (./kws9-ratio.mjs).
    const rounds = 1 + Math.max(...turns.map(({ round }) => round ?? 0));
    const grouped = (kind) =>
      of(kind).map((one) => ({ ms: one.ms, group: turns[one.turn].round ?? 0 }));
    const interval = intervalOf(grouped('load'), grouped('quiet'), rounds);
    out[what] = { ms, calls, interval, ratio: ms.load / ms.quiet, control: ms.control / ms.quiet };
    // `Math.max` gives NaN when one is: a stretch without a call is not quiet.
    out.quietRatio = Math.max(out.quietRatio, ms.after / ms.before);
  }
  out.ratio = Math.max(...TIMED.map((what) => out[what].ratio));
  out.control = Math.max(...TIMED.map((what) => out[what].control));
  return out;
}

/** Whether the machine stood still enough for a reading to count. */
export const isQuiet = ({ quietRatio }) => quietRatio <= MOST_RATIO;

/** Whether no ratio of a reading swings by more than the margin: its interval is no wider. */
export const isSteady = (reading) =>
  TIMED.every((what) => {
    const [least, most] = reading[what].interval;
    // Rounded, or 1.05 less 1 would be a little more than 1.10 less 1.05.
    return round(most - least, 6) <= round(MOST_RATIO - 1, 6);
  });

/** The most readings there are of one measurement. */
export const READINGS = 3;

/** Whether these readings are enough: the first when it is quiet and steady, else all three. */
export const isEnough = (readings) =>
  readings.length >= READINGS ||
  (readings.length === 1 && isQuiet(readings[0]) && isSteady(readings[0]));

/**
 * The reading that counts, or null when the machine was never quiet: the middle one by its ratio of
 * those that count, and the worse one of two.
 */
export function countedOf(readings) {
  const counted = readings.filter(isQuiet).toSorted((a, b) => a.ratio - b.ratio);
  return counted[Math.floor(counted.length / 2)] ?? null;
}

/** One reading in words. */
export function readingWords(one) {
  const of = (what) => {
    const { ms, calls, interval, ratio, control } = one[what];
    const [least, most] = interval.map((end) => end.toFixed(3));
    return `${TIMED_WORDS[what]} ${ratio.toFixed(3)} with the websites (95 % interval ${least} to ${most}) and ${control.toFixed(3)} with the control load (p95 ${round(ms.quiet, 2)} ms alone, ${round(ms.load, 2)}, ${round(ms.control, 2)}; at least ${calls} each)`;
  };
  return `${TIMED.map(of).join('; ')}; quietRatio ${one.quietRatio.toFixed(3)}${one.failed > 0 ? `; ${one.failed} calls failed` : ''}`;
}

/**
 * What the builds of the client app say, `base`, `now` and `without` as ./kws7-bundle.mjs gives them.
 * `more`: how many bytes the first load grew, the keys of the track with it; that is told and not
 * judged. Without the keys every file must say what it said at the base (`differ`: how many do not),
 * a smaller one and one that is loaded later too.
 */
export function judgeBundle({ base, now, without }) {
  const more = now.shellBytesGzip - base.shellBytesGzip;
  const missed = [];
  const differences = differencesOf(base.texts, without.texts);
  const differ = differences.length;
  if (differ > 0) {
    const some = differences.slice(0, 3).join(', ');
    missed.push(`without the track's feature keys ${differ} files of the client differ: ${some}`);
  }
  if (now.siteInputs.length > 0) {
    missed.push(`packages/site in the client app: ${now.siteInputs.slice(0, 3).join(', ')}`);
  }
  // A list that is empty because nobody looked would say the same as one without a hit.
  if (!(now.inputs > 0)) missed.push('the inputs of the client app were not read');
  if (!(base.texts.length > 0)) missed.push('the files of the client app were not read');
  return { more, differ, missed };
}

/**
 * KWS7: `reading` is the one that counts (null: this half was not measured), `bundle` the three
 * builds (null: the same). Each number alone is a miss. `short`: with the control load, which does
 * nothing of ours, the client app is as slow, so it is the machine that is short of cores.
 */
export function judgeBeside({ reading, bundle }) {
  const missed = [];
  const value = {};
  let short = false;
  if (reading !== null) {
    for (const what of TIMED) {
      const { ratio } = reading[what];
      value[`${what}Ratio`] = round(ratio, 3);
      value[`${what}Control`] = round(reading[what].control, 3);
      if (!(ratio <= MOST_RATIO)) {
        missed.push(`${TIMED_WORDS[what]} ${ratio.toFixed(3)} times, at most ${MOST_RATIO}`);
        if (reading[what].control > MOST_RATIO) short = true;
      }
    }
    if (reading.failed > 0) missed.push(`${reading.failed} calls of the client API failed`);
    value.quietRatio = round(reading.quietRatio, 3);
  }
  if (bundle !== null) {
    const judged = judgeBundle(bundle);
    missed.push(...judged.missed);
    value.moreBytes = judged.more;
    value.differWithoutKeys = judged.differ;
  }
  return { value, missed, short, pass: missed.length === 0 };
}
