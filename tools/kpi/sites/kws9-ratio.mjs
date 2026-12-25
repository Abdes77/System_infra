// KWS9 (./kws9.mjs), part (e): what the times of the sign-ins say. Pure.
//
// The two ratios are the 95th percentile of all sign-ins counted under the load over that of all
// counted without it, of the turns (./kws9-load-plan.mjs), each request for itself, exact: no slow
// one is left out. How sure a ratio is comes from the same run: `ROUNDS` times as many groups of
// neighbouring turns are drawn from those there were, the same one more than once, and the ratio
// is worked out again; between the 2.5th and the 97.5th percentile of these lies its interval. A
// group is 35 seconds long, the time in which one spell of a slow machine is over.
//
// "Without load" is the turn in which the door's process does its own work and asks no table: on
// the host that process runs on another machine, and only the database is shared with the sign-in.
// `idle` is the other reading of those words, over the turns in which nothing was sent at all: on
// this one machine it holds what the door's process takes from the processor, too. It comes from
// the same load, is less sure (fewer turns) and is only said (docs/DECISIONS.md, TWS18S13c).
import { PAIRS_PER_GROUP } from './kws9-load-plan.mjs';
import { randomOf, SEED } from './kws9-plan.mjs';

const REQUESTS = ['ask', 'enter'];
const ROUNDS = 2_000;
const SHARE = 0.95;

const rankOf = (count, share = SHARE) => Math.max(1, Math.ceil(count * share));

/** The nearest-rank 95th percentile, as it was measured. */
export function p95(values) {
  if (values.length === 0) return Number.NaN;
  return values.toSorted((a, b) => a - b)[rankOf(values.length) - 1];
}

/**
 * The 95th percentile of `list`, `{ ms, group }` from the slowest to the fastest, when the group
 * `g`, with its `sizes[g]` values, was drawn `times[g]` times.
 */
function drawnP95(list, sizes, times) {
  const count = sizes.reduce((sum, size, g) => sum + size * times[g], 0);
  if (count === 0) return Number.NaN;
  // Nearest rank from below, counted from above: so many are not under it.
  let left = count - rankOf(count) + 1;
  for (const { ms, group } of list) {
    left -= times[group];
    if (left <= 0) return ms;
  }
  return Number.NaN;
}

/**
 * The 95 % interval `[from, to]` of the ratio of two states, each a list of `{ ms, group }`, over
 * the groups 0 to `groups` - 1. The same numbers give the same interval.
 */
export function intervalOf(loaded, quiet, groups) {
  const random = randomOf(SEED);
  const states = [loaded, quiet].map((values) => {
    const sizes = Array(groups).fill(0);
    for (const { group } of values) sizes[group] += 1;
    return { list: values.toSorted((a, b) => b.ms - a.ms), sizes };
  });
  const ratios = Array.from({ length: ROUNDS }, () => {
    const times = Array(groups).fill(0);
    for (let i = 0; i < groups; i += 1) times[Math.floor(random() * groups)] += 1;
    const [over, under] = states.map(({ list, sizes }) => drawnP95(list, sizes, times));
    return over / under;
  }).sort((a, b) => a - b);
  return [ratios[Math.floor(ROUNDS * 0.025)], ratios[Math.ceil(ROUNDS * 0.975) - 1]];
}

/** The counted sign-ins of the turns, in the order they came: `{ kind, pair, ask, enter }`. */
function countedOf(plan, signIns) {
  const counted = [];
  let i = 0;
  for (const one of signIns.toSorted((a, b) => a.at - b.at)) {
    while (i < plan.turns.length && one.at >= plan.turns[i].to) i += 1;
    const turn = plan.turns[i];
    if (turn === undefined) break;
    if (one.at < turn.from + plan.settle) continue;
    counted.push({ kind: turn.kind, pair: turn.pair, ask: one.ask, enter: one.enter });
  }
  return counted;
}

/**
 * What the sign-ins say, each `{ at, ask, enter }`: when it was due in seconds from the first, and
 * how long the two requests took in milliseconds. `value` are the numbers of the reading, `also`
 * what is only said: the middle one, and the unbroken load over the turns without load, which are
 * minutes away from it and tell no more than how much the machine wanders in between.
 * `value.idle` is the other reading, see the head of this file.
 */
export function signInTimes(plan, signIns) {
  const counted = countedOf(plan, signIns);
  const { pairs } = plan;
  const groups = Math.ceil(pairs / PAIRS_PER_GROUP);
  const of = (what) => counted.filter(({ kind }) => kind === what);
  const [loaded, quiet, idle] = [of('load'), of('spare'), of('idle')];
  const long = signIns.filter(
    ({ at }) => at >= plan.long.from + plan.longSettle && at < plan.long.to,
  );
  const first = quiet.filter(({ pair }) => pair < pairs / 2);
  const second = quiet.filter(({ pair }) => pair >= pairs / 2);
  const p = (list, what) => p95(list.map((one) => one[what]));
  const middle = (list, what) =>
    list.map((one) => one[what]).sort((a, b) => a - b)[rankOf(list.length, 0.5) - 1];
  const value = {
    signIns: Math.min(quiet.length, loaded.length),
    idle: { signIns: idle.length },
  };
  const also = { groups, middle: {}, long: {} };
  for (const what of REQUESTS) {
    const grouped = (list) =>
      list.map((one) => ({ ms: one[what], group: Math.floor(one.pair / PAIRS_PER_GROUP) }));
    value[`${what}Ms`] = { quiet: p(quiet, what), load: p(loaded, what) };
    for (const [to, without] of [
      [value, quiet],
      [value.idle, idle],
    ]) {
      to[`${what}Ratio`] = p(loaded, what) / p(without, what);
      to[`${what}Interval`] = intervalOf(grouped(loaded), grouped(without), groups);
    }
    value.idle[`${what}Ms`] = p(idle, what);
    also.middle[what] = middle(loaded, what) / middle(quiet, what);
    also.long[what] = p(long, what) / p(quiet, what);
  }
  // How much this machine wanders by itself: the request that wandered more.
  value.quietRatio = Math.max(...REQUESTS.map((what) => p(second, what) / p(first, what)));
  return { value, also };
}
