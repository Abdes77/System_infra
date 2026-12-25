// KWS9 (./kws9.mjs), part (e), the pure part: how much is sent and signed in and when, and which
// core each process gets. What the times of the sign-ins say is ./kws9-ratio.mjs. Nothing here
// reads a clock or a database.
import { randomOf, SEED } from './kws9-plan.mjs';

/** The unbroken load of the measurement in minutes; a shorter one is a trial. */
export const LOAD_MINUTES = 10;
/** Asked for, so that the mean of a whole run is not a hair under `PER_SECOND`: 122,000 in 600 s. */
const SENDINGS_PER_MINUTE = 12_200;
/** What the design asks of a run, each at least. */
export const LEAST = { perSecond: 200, addresses: 100_000, sites: 100, signIns: 3_000 };
/** `reach`: how far the interval of a ratio may go to either side of it (./kws9-ratio.mjs). */
export const MOST = { ratio: 1.05, reach: 0.03, authRows: 0, expiredLeft: 999 };
const SIGN_INS_PER_SECOND = 24;
/** How long the door is loaded, or left alone, in turn; of these times a sign-in's start counts. */
export const TURN_SECONDS = 1.5;
/** The first of each turn is not counted: what the turn before began has ended by then. */
export const TURN_SETTLE = 0.25;
/**
 * Pairs of turns, one with the load and one without, for each minute of the unbroken load: 50
 * minutes in the measurement. The reach of an interval falls with the root of that time: 32
 * minutes gave 0.031 (docs/DECISIONS.md, TWS18S13a), so 50 give 0.025.
 */
const PAIRS_PER_MINUTE = 100;
/** So many neighbouring pairs are drawn together for the interval (./kws9-ratio.mjs). */
export const PAIRS_PER_GROUP = 10;
/** Of the pairs of a group so many have a third turn, in which the door gets nothing to do. */
const IDLE_PER_GROUP = 3;
/** Without a sending before and after the unbroken load, to count what it left in the table. */
const GAP_SECONDS = 5;
/**
 * The limits of the load's door. No sending passes on trust (`proofAfter`), so each needs its sum;
 * a site stays under its number, so each is counted there too: the most the door ever writes.
 */
export const LOAD_RULE = {
  perAddress: { window: 3600, max: 20 },
  perSite: { window: 3600, max: 5000 },
  proofAfter: 0,
  usedBy: 'door',
};

/** `list` in an order that is drawn. */
function shuffled(list, random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const other = Math.floor(random() * (i + 1));
    [out[i], out[other]] = [out[other], out[i]];
  }
  return out;
}

/** The turns of `n` pairs, each pair's in its order: drawn, so that nothing keeps its beat. */
function drawn(n) {
  const random = randomOf(SEED);
  const pairs = [];
  while (pairs.length < n) {
    const places = Array.from({ length: PAIRS_PER_GROUP }, (_, i) => i);
    const idle = new Set(shuffled(places, random).slice(0, IDLE_PER_GROUP));
    for (const place of places) {
      pairs.push(shuffled(['load', 'spare', ...(idle.has(place) ? ['idle'] : [])], random));
    }
  }
  return pairs;
}

/**
 * The sizes and the stretches of a run whose unbroken load lasts `minutes`, in seconds from the
 * first sign-in: `warm` (none counts: a process that just started is slow); half of the turns; the
 * unbroken load, `long`; the other half. The turns are what the ratios are made of: the speed of
 * this machine wanders by a third within seconds, and only what is measured in the same seconds
 * can be compared. Each turn is `{ pair, kind, load, from, to }`; the kinds: `load`; `spare`, the
 * turn without load, in which the door does its own work all the same and asks no table
 * (./kws9-flood.ts); `idle`, in which nothing is sent at all. The verdict compares the first two,
 * the third is for the other reading, which is only said (./kws9-ratio.mjs).
 */
export function loadPlan(minutes = LOAD_MINUTES) {
  const warm = 60;
  const turns = [];
  let at = warm;
  const order = drawn(minutes * PAIRS_PER_MINUTE);
  const addTurns = (first, end) => {
    for (let pair = first; pair < end; pair += 1) {
      for (const kind of order[pair]) {
        turns.push({ pair, kind, load: kind === 'load', from: at, to: at + TURN_SECONDS });
        at += TURN_SECONDS;
      }
    }
  };
  addTurns(0, order.length / 2);
  const long = { load: true, from: at + GAP_SECONDS, to: at + GAP_SECONDS + minutes * 60 };
  at = long.to + GAP_SECONDS;
  addTurns(order.length / 2, order.length);
  return {
    minutes,
    whole: minutes === LOAD_MINUTES,
    seconds: at,
    warm,
    long,
    turns,
    pairs: order.length,
    gap: GAP_SECONDS,
    settle: TURN_SETTLE,
    /** Of the unbroken load the first seconds are not counted either. */
    longSettle: Math.min(30, minutes * 6),
    perSecond: SENDINGS_PER_MINUTE / 60,
    /** Of the unbroken load, and of all there is. */
    longSendings: minutes * SENDINGS_PER_MINUTE,
    sendings: Math.round((minutes + (order.length * TURN_SECONDS) / 60) * SENDINGS_PER_MINUTE),
    addresses: LEAST.addresses,
    sites: LEAST.sites,
    /** Each by a person of their own: a second sign-in of the same one is another piece of work. */
    signIns: Math.round(at * SIGN_INS_PER_SECOND),
    signInsPerSecond: SIGN_INS_PER_SECOND,
  };
}

/**
 * All sendings in the order they are due: `due` in milliseconds from the first sign-in, `load`
 * whether it reaches the table, `long` whether it is of the unbroken load, and `line`, whose body
 * it has: each of the load its own, the others one of those again. None is due in an idle turn.
 */
export function sendingsOf(plan) {
  const { turns, long, perSecond, sendings } = plan;
  const next = { load: 0, spare: 0 };
  return [...turns.filter(({ kind }) => kind !== 'idle'), long]
    .sort((a, b) => a.from - b.from)
    .flatMap((stretch) =>
      Array.from({ length: Math.round((stretch.to - stretch.from) * perSecond) }, (_, i) => {
        const line = stretch.load ? next.load++ : next.spare++ % sendings;
        const due = (stretch.from + i / perSecond) * 1000;
        return { due, load: stretch.load, long: stretch === long, line };
      }),
    );
}

/** Who sends the sending `i`, and to which of the sites: an address always comes to the same one. */
export const senderAt = (plan, i) => {
  const n = i % plan.addresses;
  return { address: `20.${n >> 16}.${(n >> 8) & 255}.${n & 255}`, site: n % plan.sites };
};
/** The mail address of the person `n`. */
export const mailOf = (n) => `p${n}@kws9.test`;
/** The address the person `n` signs in from: nobody else's, and none of the load. */
export const homeOf = (n) => `30.${n >> 16}.${(n >> 8) & 255}.${n & 255}`;

/**
 * The cores of each process on a machine with `count` of them, as `taskset -c` takes them, or null
 * where there are too few to keep them apart. The API has a second one, which it shares with the
 * people: on one alone the collector of its memory takes the time of the request it serves. The
 * database is on none of its own.
 */
export function coresFor(count) {
  if (count < 3) return null;
  return { api: '0-1', people: '1', door: { 3: '2', 4: '3' }[count] ?? `3-${count - 1}` };
}
