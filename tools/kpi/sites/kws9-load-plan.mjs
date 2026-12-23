// KWS9 (./kws9.mjs), part (e), the pure part: how much is sent and signed in and when, which core
// each process gets, and what the times say. Nothing here reads a clock or a database.

/** The load of the measurement in minutes; a shorter one is a trial. */
export const LOAD_MINUTES = 10;
/** Asked for, so that the mean of a whole run is not a hair under `PER_SECOND`: 122,000 in 600 s. */
const SENDINGS_PER_MINUTE = 12_200;
/** What the design asks of a run, each at least. */
export const LEAST = { perSecond: 200, addresses: 100_000, sites: 100, signIns: 3_000 };
export const MOST = { ratio: 1.05, authRows: 0, expiredLeft: 999 };
const SIGN_INS_PER_SECOND = 6;
/**
 * The limits of the load's door. No sending passes on trust (`proofAfter`), so each needs its sum;
 * a site stays under its number, so each is counted there too: the most the door ever writes.
 */
export const LOAD_RULE = {
  perAddress: { window: 3600, max: 20 },
  perSite: { window: 3600, max: 2000 },
  proofAfter: 0,
  usedBy: 'door',
};

/**
 * The sizes and the stretches of a run with a load of `minutes`. The stretches, in seconds from the
 * first sign-in: `warm` (none counts: a process that just started is slow), `before`, `load`,
 * `after`. The first `settle` seconds of each of the three are not counted.
 */
export function loadPlan(minutes = LOAD_MINUTES) {
  const load = minutes * 60;
  const quiet = Math.max(30, load / 2);
  const warm = Math.max(20, quiet / 5);
  const seconds = warm + quiet + load + quiet;
  const sendings = minutes * SENDINGS_PER_MINUTE;
  return {
    minutes,
    whole: minutes === LOAD_MINUTES,
    settle: Math.min(30, quiet / 10),
    seconds,
    stretches: {
      before: [warm, warm + quiet],
      load: [warm + quiet, warm + quiet + load],
      after: [warm + quiet + load, seconds],
    },
    loadSeconds: load,
    sendings,
    addresses: Math.min(LEAST.addresses, sendings),
    sites: LEAST.sites,
    /** Each by a person of their own: a second sign-in of the same one is another piece of work. */
    signIns: Math.round(seconds * SIGN_INS_PER_SECOND),
    signInsPerSecond: SIGN_INS_PER_SECOND,
  };
}

/** Who sends the sending `i`, and to which of the sites: an address always comes to the same one. */
export const senderAt = (plan, i) => {
  const n = i % plan.addresses;
  return { address: `20.${n >> 16}.${(n >> 8) & 255}.${n & 255}`, site: n % plan.sites };
};
/** The mail address of the person `n`. */
export const mailOf = (n) => `p${n}@kws9.test`;
/** The address the person `n` signs in from: nobody else's, and none of the load. */
export const homeOf = (n) => `30.0.${n >> 8}.${n & 255}`;

/**
 * The cores of each process on a machine with `count` of them, as `taskset -c` takes them, or null
 * where there are too few to keep them apart. The database is on none of its own.
 */
export function coresFor(count) {
  if (count < 3) return null;
  return { api: '0', people: '1', door: count === 3 ? '2' : `2-${count - 1}` };
}

/** The nearest-rank 95th percentile, as it was measured. */
export function p95(values) {
  if (values.length === 0) return Number.NaN;
  return values.toSorted((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1];
}

/**
 * What the sign-ins say, each `{ at, ask, enter }`: when it was due in seconds from the first, and
 * how long the two requests took in milliseconds. The ratios are exact.
 */
export function signInTimes(plan, signIns) {
  const within = ([from, to]) => signIns.filter(({ at }) => at >= from + plan.settle && at < to);
  const { before, load, after } = plan.stretches;
  const [first, loaded, second] = [within(before), within(load), within(after)];
  const quiet = [...first, ...second];
  const p = (list, what) => p95(list.map((one) => one[what]));
  const of = (what) => ({ quiet: p(quiet, what), load: p(loaded, what) });
  const ratio = (over, under, what) => p(over, what) / p(under, what);
  return {
    signIns: Math.min(quiet.length, loaded.length),
    askMs: of('ask'),
    enterMs: of('enter'),
    askRatio: ratio(loaded, quiet, 'ask'),
    enterRatio: ratio(loaded, quiet, 'enter'),
    // How much this machine wanders by itself: the request that wandered more.
    quietRatio: Math.max(ratio(second, first, 'ask'), ratio(second, first, 'enter')),
  };
}
