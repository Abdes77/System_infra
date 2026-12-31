// KWS6 (./kws6.mjs), the pure part: the arguments, which site is switched off in which way, and the
// verdict on what the visitors saw. Nothing here reads a clock, a database or a port.
import { numberOf } from './server-base.mjs';

/** The latest a page may be seen after the switch. */
export const LIMIT_MS = 90_000;
export const SITES = 200;
/** What a visitor asks for, all three counted. */
export const KINDS = ['page', 'picture', 'style'];

/** The ways of the first run, each at sites of its own; `keep` is right to stay. */
export const WAYS = ['feature', 'pause', 'stop', 'shut', 'keep'];
/** The second run: the switch of all websites, and the database gone for a while after it. */
export const ALL = 'all';

export const WORDS = {
  feature: 'the feature of a tenant',
  pause: 'a site paused',
  stop: 'a site stopped by staff',
  shut: 'a tenant that is shut',
  keep: 'shut, its site kept online',
  all: 'all websites, the database gone for 30 s after it',
};

/**
 * `{ runs, sites, small }`: the ways of each run and how many sites it has. `--off <way>` is a trial
 * of one switch on `--sites` (5) sites; `--sites` alone one of both runs with fewer sites.
 */
export function parseArgs(argv) {
  const at = argv.indexOf('--off');
  const off = at === -1 ? null : (argv[at + 1] ?? '');
  if (off !== null && off !== ALL && !WAYS.includes(off)) {
    throw new Error(`--off takes one of ${[...WAYS, ALL].join(', ')}`);
  }
  const small = off !== null || argv.includes('--sites');
  const ways = off === null ? WAYS : [off];
  const sites = numberOf(argv, '--sites', off === null ? SITES : 5, ways.length, SITES);
  return { runs: off === null ? [WAYS, [ALL]] : [[off]], sites, small };
}

const most = (numbers) => numbers.reduce((max, n) => Math.max(max, n), 0);
const seconds = (ms) => (ms / 1000).toFixed(1);

/**
 * What came of one run. `seen`: for each address `{ site, way, kind, offAt, times, answeredAt,
 * longestGapMs }`, `times` when it was answered with 200, `answeredAt` when it was answered last,
 * whatever that was, `offAt` when its site was switched off, all in ms of one clock; `until`: when
 * the visitors stopped looking. Throws when it says nothing: an address nobody saw before the
 * switch, a visitor who stood still or got no answer any more, or an end before the limit.
 */
export function judgeRun({ seen, until }, { limitMs = LIMIT_MS, longestGapMs = 10_000 } = {}) {
  const ways = {};
  for (const { site, way, kind, offAt, times, answeredAt, longestGapMs: longest } of seen) {
    const what = `${kind} of site ${site} (${way})`;
    // Without the time since the last answer, one who gets none at all would call the page gone.
    const gap = Math.max(longest, until - answeredAt);
    const before = times.some((at) => at < offAt);
    if (!before) throw new Error(`the ${what} was not seen before the switch`);
    if (gap > longestGapMs) throw new Error(`no answer for the ${what} for ${seconds(gap)} s`);
    if (until < offAt + limitMs) throw new Error('the visitors left before the limit');
    ways[way] ??= { addresses: 0, lastMs: 0, late: 0, gone: 0 };
    const of = ways[way];
    const after = times.filter((at) => at >= offAt).map((at) => at - offAt);
    const late = after.filter((ms) => ms > limitMs).length;
    of.addresses += 1;
    of.lastMs = Math.max(of.lastMs, most(after));
    of.late += late;
    if (late === 0) of.gone += 1;
  }
  return ways;
}

/**
 * The verdict on all runs, each `{ ways, answers, from }`: `answers` counts by status, `from` by
 * where the answer came from. A page of a tenant whose site is kept is right however late; that it
 * did vanish would be wrong. Without answers out of the network's memory the 0 says nothing.
 */
export function verdict(runs, { sites, seconds: took }) {
  const missed = [];
  const words = [];
  const last = {};
  let late = 0;
  for (const { ways, from } of runs) {
    for (const [way, of] of Object.entries(ways)) {
      if (way === 'keep') {
        words.push(`${WORDS.keep}: ${of.addresses - of.gone} of ${of.addresses} addresses stayed`);
        if (of.gone > 0) missed.push('a site that was to stay is gone');
        continue;
      }
      late += of.late;
      last[way] = Number(seconds(of.lastMs));
      words.push(`${WORDS[way]}: last seen after ${last[way]} s`);
    }
    if (!(from.HIT > 0)) missed.push('no answer came out of the stand-in');
    if (ALL in ways && !(from.STALE > 0)) {
      missed.push('no old page was shown while the database was gone');
    }
  }
  if (late > 0) missed.unshift(`${late} pages later than 90 s`);
  const count = (counts) =>
    Object.entries(counts)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([what, n]) => `${what} ${n}`)
      .join(', ');
  const detail = [
    ...words,
    ...runs.map(
      ({ answers, from }, i) =>
        `run ${i + 1}: ${sites} sites, answers ${count(answers)}, from the stand-in ${count(from)}`,
    ),
    ...(missed.length > 0 ? [`missed: ${missed.join(', ')}`] : []),
    `${Math.round(took)} s`,
  ].join('; ');
  const reading = `${late} pages later than 90 s; the last one ${most(Object.values(last)).toFixed(1)} s after its switch`;
  return { value: { late, lastSeconds: last }, pass: missed.length === 0, detail, reading };
}
