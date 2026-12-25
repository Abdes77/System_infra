// The histories of KTB6: random lists of events in the life of tests, and a small engine that plays them. The engine
// stands for TAB3, for the AI and for a kind that watches itself. It does only what `chooseVersion`, `checkFacts`,
// `verdictOf` and `nextMove` answer and corrects nothing; the judge (judge.mjs) says whether a rule is broken.
//
// An event is plain data and may happen at any moment: where it cannot, nothing happens and it is not counted. So a
// history stays a history when events are taken out of it.
import {
  checkFacts,
  chooseVersion,
  limitsComplete,
  missingCodes,
  nextMove,
  verdictOf,
} from '../../../packages/experiment-rules/src/index.ts';
import { DAY, factsOf, HOUR, Judge, LIMITS, WATCH } from './judge.mjs';
import { Draws } from './random.mjs';
import { SEED } from './rows.mjs';

export const HISTORIES = 100_000;
/** Its own numbers: KTB5 counts its streams from 0. */
const STREAM = 6000;

/** What the engine asks. A planted fault replaces one of these. */
export const PARTS = {
  checkFacts,
  chooseVersion,
  verdictOf,
  nextMove,
  /** How a kind that watches itself asks. */
  kindAsks: (ask, input) => ask(input),
  /** What was in use before the last version was applied. */
  before: (applies) => applies.at(-1).before,
};

const CHALLENGERS = ['b', 'c', 'd'];
const MIN_DAYS = 14;
const MAX_DAYS = 45;

const GOALS = {
  share: {
    measure: 'share',
    better: 'more',
    baseline: 0.5,
    tolerance: 0.1,
    uncutBaseline: null,
  },
  amount: {
    measure: 'amount',
    better: 'more',
    baseline: 500,
    tolerance: 0.1,
    uncutBaseline: 600,
  },
};
/** Of the units a tenth pay, 5,000 as cut for the winner goal and 6,000 as cut for the second total. */
const PAYERS = 0.1;
const PAID = 5000;
const PAID_UNCUT = 6000;
const GUARD = {
  measure: 'share',
  better: 'less',
  baseline: 0.05,
  tolerance: 0.1,
  uncutBaseline: null,
};

const iso = (ms) => new Date(ms).toISOString();

/** Freezes `value` with all it holds: a function that writes to it then throws. */
export function frozen(value) {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const member of Object.values(value)) frozen(member);
  }
  return value;
}

// ---- The engine

export function newWorld() {
  const world = {
    now: Date.UTC(2026, 0, 1),
    off: false,
    mode: 'staff_first',
    limits: frozen({ rev: 1, values: {}, confirmed: false }),
    currencies: ['EUR'],
    inUse: frozen({ ref: 'first', facts: {} }),
    /** What was put into use and not taken back. */
    applies: [],
    started: 0,
    test: null,
    fails: false,
    isLate: false,
    kept: null,
  };
  world.kept = snapshot(world);
  return world;
}

/** What a process knows that reads now. */
const snapshot = ({ now, off, limits, inUse, test }) =>
  frozen({
    at: now,
    off,
    limits,
    inUse,
    test: test && {
      no: test.no,
      versions: test.versions,
      waived: test.waived,
      open: {
        state: test.state,
        winner: test.winner,
        returnWanted: test.returnCode !== null,
        dropped: [...test.dropped],
        watchedUntil: iso(test.watchedUntil),
        limitsRev: test.limitsRev,
      },
    },
  });

function read(world) {
  if (world.fails) return world.kept;
  const { at, limits } = world.kept;
  world.kept = snapshot(world);
  const late = world.isLate ? { at, limits } : {};
  world.isLate = false;
  return { ...world.kept, ...late };
}

function pass(world, ms = 0) {
  world.now += ms;
  if (world.off && world.test) world.test.offMs += ms;
}

function saveLimits(world, values, confirmed = world.limits.confirmed) {
  world.limits = frozen({ rev: world.limits.rev + 1, values, confirmed });
}

/** The state of `test` and what is counted since it began. */
function enter(world, state) {
  Object.assign(world.test, { state, since: world.now, offMs: 0 });
}

const noFigures = (shares) => ({
  shares: frozen(shares),
  from: 0,
  cut: {},
  uncut: {},
  guards: {},
  drawn: {},
  drawnCounts: [],
});

/** Everything that is counted, from now on with these shares. */
function countAnew(world, shares) {
  world.test.figures = { ...noFigures(shares), from: world.now };
  world.test.verdict = null;
  world.test.refused = {};
  world.test.acts = { a: 0, b: 0, c: 0, d: 0 };
}

const plus = (one = { n: 0, sum: 0, squares: 0, hits: 0 }, n, hits, value) => ({
  n: one.n + n,
  sum: one.sum + hits * value,
  squares: one.squares + hits * value * value,
  hits: one.hits + hits,
});

/**
 * Units that were drawn and are finished: `n` for each version on average. Those of `key` are `skew` times as many,
 * have `factor` times the hits, pay `uncut` times as much in the second total and have `guard` times the guard hits.
 */
function addUnits({ goal, figures }, { n, key, factor = 1, uncut = 1, guard = 1, skew = 1 }) {
  const { shares, cut, drawn } = figures;
  const keys = Object.keys(shares);
  const weights = keys.reduce((sum, one) => sum + shares[one], 0);
  const sumDrawn = () => keys.reduce((sum, one) => sum + (drawn[one] ?? 0), 0);
  const doublings = () => Math.floor(Math.log2(sumDrawn() / 200));
  const looked = Math.max(-1, doublings());
  for (const one of keys) {
    const is = one === key;
    const units = Math.round(((n * keys.length * shares[one]) / weights) * (is ? skew : 1));
    const rate = (goal.measure === 'share' ? goal.baseline : PAYERS) * (is ? factor : 1);
    const hits = Math.min(units, Math.round(units * rate));
    drawn[one] = (drawn[one] ?? 0) + units;
    cut[one] = plus(cut[one], units, hits, goal.measure === 'share' ? 1 : PAID);
    figures.uncut[one] = plus(figures.uncut[one], units, hits, PAID_UNCUT * (is ? uncut : 1));
    const bad = Math.round(units * GUARD.baseline * (is ? guard : 1));
    figures.guards[one] = plus(figures.guards[one], units, bad, 1);
  }
  if (doublings() > looked) figures.drawnCounts.push({ shares, counts: { ...drawn } });
}

function judgeFigures(world, parts, log) {
  const { test, now } = world;
  const { goal, guards, figures, dropped, state, winner } = test;
  const { shares } = figures;
  const days = (now - figures.from) / DAY;
  const stage = (totals) => [{ shares, totals: { ...totals } }];
  const input = frozen({
    goal,
    guards: guards.map((one) => ({ goal: one, stages: stage(figures.guards) })),
    stages: stage(figures.cut),
    ...(goal.measure === 'amount' && { uncut: stage(figures.uncut) }),
    challengers:
      state === 'watching'
        ? [winner]
        : CHALLENGERS.filter((key) => test.versions[key] && !dropped.includes(key)),
    drawnCounts: [...figures.drawnCounts],
    days,
    minDays: MIN_DAYS,
    complete: days >= MAX_DAYS,
    watching: state === 'watching',
  });
  test.verdict = frozen(parts.verdictOf(input));
  log.push({ did: 'verdict', input });
}

function apply(world, winner, by, log) {
  const { test } = world;
  const { ref } = test.versions[winner];
  world.applies.push({ ref, before: world.inUse });
  world.inUse = test.versions[winner];
  Object.assign(test, { winner, appliedBy: by });
  enter(world, 'watching');
  countAnew(world, { a: 1, [winner]: 9 });
  log.push({ did: 'apply', winner, by });
}

function giveBack(world, code, parts, log) {
  const before = parts.before(world.applies);
  // Somebody changed it since: the undo is refused.
  if (world.inUse.ref === world.applies.at(-1).ref) world.inUse = before;
  world.applies.pop();
  world.test = null;
  log.push({ did: 'return', code });
}

function drop(world, key, code, log) {
  world.test.dropped.push(key);
  log.push({ did: 'drop', key, code });
}

/** A `never` limit was touched: the call that reports it drops the version, or wants the one in use taken back. */
function touched({ test }, key, code, log) {
  if (key === 'a' || test.dropped.includes(key)) return;
  if (test.state === 'watching' && key === test.winner) {
    test.returnCode ??= code;
    log.push({ did: 'wanted', key, code });
  } else drop({ test }, key, code, log);
}

function countRefusal({ refused }, code, key, times = 1) {
  refused[code] ??= { a: 0, b: 0, c: 0, d: 0 };
  refused[code][key] += times;
}

function act(world, event, parts, log) {
  const { at, off, limits, inUse, test } = read(world);
  const isInUse = (key) =>
    key === 'a' || (test?.open.state === 'watching' && test.open.winner === key);
  const asked = [];
  let draws = 0;
  const answer = parts.chooseVersion(
    frozen({
      open: test?.open ?? null,
      now: iso(world.now),
      readAt: iso(at),
      off,
      takesPart: event.part,
      limitsRev: limits.rev,
      draw: () => {
        draws += 1;
        return test.versions[event.unit] ? event.unit : null;
      },
      check: (key) => {
        const facts = factsOf(test?.versions[key] ?? inUse, event, key);
        const missing = isInUse(key) ? 'skip' : { waived: test.waived };
        const said = parts.checkFacts(LIMITS, limits, event.act, frozen(facts), frozen(missing));
        asked.push({ key, said });
        return said;
      },
    }),
  );
  log.push({ did: 'act', answer, draws });
  // The test may have ended since it was read.
  if (!world.test || world.test.no !== test?.no) return;
  for (const { key, said } of asked) {
    world.test.acts[key] += 1;
    if (said.kind === 'most') countRefusal(world.test, said.code, key);
  }
  // What the guard reports, not what was asked: a touch that it loses must show.
  const { touch } = answer;
  const kind = asked.find(({ key }) => key === touch?.key)?.said.kind;
  if (kind === 'never') touched(world, touch.key, touch.code, log);
}

function askForMove(world, parts, log) {
  const { test } = world;
  const input = frozen({
    state: test.state,
    verdict: test.verdict,
    mode: world.mode,
    limitsComplete: limitsComplete(
      LIMITS,
      world.limits.values,
      world.currencies,
      world.limits.confirmed,
    ),
    applied: test.state === 'watching' ? { by: test.appliedBy, winner: test.winner } : null,
    dropped: [...test.dropped],
    returnCode: test.returnCode,
    refusals: Object.entries(test.refused).flatMap(([code, refused]) =>
      Object.keys(test.versions).map((key) => ({
        code,
        key,
        refused: refused[key],
        acts: test.acts[key],
      })),
    ),
    off: world.off,
    now: iso(world.now),
    since: iso(test.since),
    offMs: test.offMs,
  });
  const move = test.by === 'kind' ? parts.kindAsks(parts.nextMove, input) : parts.nextMove(input);
  log.push({ did: 'asked', input, move });
  if (move.do === 'drop') drop(world, move.key, move.code, log);
  else if (move.do === 'apply') apply(world, move.winner, test.by, log);
  else if (move.do === 'return') giveBack(world, move.code, parts, log);
  else if (move.do === 'wait_for_staff') {
    test.winner = move.winner;
    enter(world, 'waits');
    log.push({ did: 'wait', winner: move.winner });
  } else if (move.do === 'end') end(world, move.as, log);
}

function end(world, as, log) {
  world.test = null;
  log.push({ did: 'end', as });
}

/** Units come in, and the figures are judged at once. */
function units(world, event, parts, log) {
  const { test } = world;
  if (!test || test.state === 'waits' || (event.key && !test.figures.shares[event.key])) {
    return false;
  }
  addUnits(test, event);
  judgeFigures(world, parts, log);
  return true;
}

/** What each kind of event does. False: it cannot happen now. */
const EVENTS = {
  start(world, { goal, guard, challengers, facts, by }, _parts, log) {
    if (world.test) return false;
    world.started += 1;
    const no = world.started;
    const keys = CHALLENGERS.slice(0, challengers);
    const versions = { a: world.inUse };
    for (const key of keys) versions[key] = { ref: `${no}${key}`, facts: facts?.[key] ?? {} };
    world.test = {
      no,
      by,
      goal: frozen({ ...GOALS[goal] }),
      guards: frozen(guard ? [{ ...GUARD }] : []),
      versions: frozen(versions),
      waived: missingCodes(LIMITS, world.limits.values, world.currencies),
      winner: null,
      appliedBy: null,
      dropped: [],
      returnCode: null,
      watchedUntil: world.now + WATCH,
      limitsRev: world.limits.rev,
    };
    enter(world, 'running');
    countAnew(world, Object.fromEntries(['a', ...keys].map((key) => [key, 1])));
    log.push({ did: 'start' });
  },
  draw: units,
  winner: units,
  worse: units,
  act,
  list_emptied(world) {
    if (Object.keys(world.limits.values).length === 0) return false;
    saveLimits(world, {});
  },
  made_incomplete(world, { code }) {
    const { [code]: gone, ...rest } = world.limits.values;
    if (gone === undefined) return false;
    saveLimits(world, rest);
  },
  new_currency(world, { currency }) {
    if (world.currencies.includes(currency)) return false;
    world.currencies = [...world.currencies, currency];
  },
  limits_saved(world, { values }) {
    saveLimits(world, { ...values }, true);
  },
  /** The next act has the limits of a reading made now, `ms` later. */
  limits_late(world, { ms }) {
    if (!world.fails) world.kept = snapshot(world);
    pass(world, ms);
    world.isLate = true;
  },
  /** From now on nothing can be read, and `ms` pass; or it can again. */
  reads_fail(world, { on, ms }) {
    if (world.fails === on) return false;
    if (on) world.kept = snapshot(world);
    pass(world, ms);
    world.fails = on;
  },
  switch(world, { on }) {
    if (world.off === !on) return false;
    world.off = !on;
  },
  /** Time passes and no tick confirms the watch. */
  watcher_silent(world, { ms }) {
    pass(world, ms);
  },
  version_dropped(world, { key }, _parts, log) {
    const { test } = world;
    if (!test?.versions[key] || test.dropped.includes(key)) return false;
    if (test.state === 'watching' && test.winner === key) return false;
    drop(world, key, 'staff', log);
  },
  mode(world, { to }) {
    if (world.mode === to) return false;
    world.mode = to;
  },
  /** Staff use the winner that waits, or keep what is in use. */
  applied(world, { use }, _parts, log) {
    const { test } = world;
    if (test?.state !== 'waits' || (use && test.dropped.includes(test.winner))) return false;
    if (use) apply(world, test.winner, 'staff', log);
    else end(world, 'declined', log);
  },
  /** A limit is touched elsewhere: one `never` limit, or a `most` limit `refused` times in `acts` acts. */
  touch(world, { key, code, refused, acts, base }, _parts, log) {
    const { test } = world;
    if (!test?.versions[key] || test.dropped.includes(key)) return false;
    if (refused === undefined) {
      touched(world, key, code, log);
      return;
    }
    countRefusal(test, code, key, refused);
    countRefusal(test, code, 'a', base.refused);
    test.acts[key] += acts;
    test.acts.a += base.acts;
  },
  undo(world, { changed }) {
    const { test } = world;
    if (test?.state !== 'watching') return false;
    if (changed) world.inUse = frozen({ ref: 'changed by staff', facts: {} });
    test.returnCode ??= 'undo';
  },
  /** Time passes; then the tick confirms the watch, may judge the figures anew, and does the next move. */
  time(world, { ms, figures }, parts, log) {
    pass(world, ms);
    const { test } = world;
    if (!test) return;
    test.watchedUntil = world.now + WATCH;
    test.limitsRev = world.limits.rev;
    if (figures) judgeFigures(world, parts, log);
    askForMove(world, parts, log);
  },
};

// ---- What must have occurred

const none = (names) => Object.fromEntries(names.map((name) => [name, 0]));

/** Every kind of event, every `why` of the guard and every `do` of the next move, each with its count. */
export const newTally = () => ({
  event: none(Object.keys(EVENTS)),
  why: none([
    'no_test',
    'off',
    'returning',
    'not_taking_part',
    'paused',
    'dropped',
    'refused',
    'drawn',
    'none_allowed',
  ]),
  do: none(['stay', 'drop', 'wait_for_staff', 'apply', 'return', 'warn', 'end']),
  as: none(['applied', 'no_better', 'no_difference', 'undecided', 'broken', 'declined']),
});

export const neverSeen = (tally) =>
  Object.entries(tally).flatMap(([what, counts]) =>
    Object.keys(counts)
      .filter((name) => counts[name] === 0)
      .map((name) => `${what} ${name}`),
  );

function count(tally, event, log) {
  tally.event[event.type] += 1;
  for (const { did, answer, move } of log) {
    if (did === 'act') tally.why[answer.why] += 1;
    if (did !== 'asked') continue;
    tally.do[move.do] += 1;
    if (move.do === 'end') tally.as[move.as] += 1;
  }
}

// ---- Playing

/** One event, judged: null, or the rule that it breaks. */
function step(world, judge, event, parts, tally) {
  const log = [];
  try {
    if (EVENTS[event.type](world, event, parts, log) === false) return null;
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    // Everything given to the package is frozen: writing to it throws. Else it refused what the engine asked.
    const isWrite = /read only|not extensible|Cannot (delete|redefine)/.test(error.message);
    return { rule: isWrite ? 5 : 'none, a call failed', why: error.message };
  }
  if (tally) count(tally, event, log);
  return judge.after(event, log, world);
}

/** Plays the events that `next` gives until it gives none. The history, and the rule it breaks or null. */
function run(next, parts, tally) {
  const world = newWorld();
  const judge = new Judge(world);
  const events = [];
  for (let event = next(world); event; event = next(world)) {
    events.push(event);
    const broken = step(world, judge, event, parts, tally);
    if (broken) return { events, broken };
  }
  return { events, broken: null };
}

/** Plays a history that is kept. */
export function play(events, parts = PARTS, tally = null) {
  let at = 0;
  return run(() => events[at++], parts, tally).broken;
}

const draws = new Draws();

/** Random history `number`: always the same as long as the parts answer the same. */
export function playRandom(number, parts = PARTS, tally = null) {
  draws.restart(SEED, STREAM, number);
  let left = 10 + below(40);
  return run((world) => (left-- > 0 ? randomEvent(world) : undefined), parts, tally);
}

/** Plays the first `histories`: what occurred, how many break a rule, and the first of those. */
export function playAll(histories, parts = PARTS, keepMost = 5) {
  const tally = newTally();
  const found = [];
  let brokenCount = 0;
  for (let number = 0; number < histories; number += 1) {
    const { events, broken } = playRandom(number, parts, tally);
    if (!broken) continue;
    brokenCount += 1;
    if (found.length < keepMost) found.push({ number, events, ...broken });
  }
  return { histories, tally, brokenCount, found };
}

/** The history as short as it can be made while it breaks the same rule: whole pieces go first, then single members. */
export function shorten(events, parts = PARTS) {
  const { rule } = play(events, parts);
  const isBroken = (tried) => play(tried, parts)?.rule === rule;
  let short = events;
  for (let isShorter = true; isShorter; ) {
    const { length } = short;
    for (let size = Math.ceil(length / 2); size >= 1; size = Math.floor(size / 2)) {
      for (let at = short.length - size; at >= 0; at -= 1) {
        const tried = short.toSpliced(at, size);
        if (isBroken(tried)) {
          short = tried;
          at = Math.min(at, short.length - size + 1);
        }
      }
    }
    isShorter = short.length < length;
  }
  for (let i = 0; i < short.length; i += 1) {
    for (const name of ['facts', 'guard', 'figures', 'currency', 'uncut']) {
      const { [name]: member, ...rest } = short[i];
      const tried = short.with(i, rest);
      if (member !== undefined && isBroken(tried)) short = tried;
    }
  }
  return short;
}

// ---- Chance

/** A whole number from 0 to `most` − 1. */
const below = (most) => draws.next() % most;
const oneOf = (list) => list[below(list.length)];
/** True once in `times`. */
const once = (times) => below(times) === 0;

const SECOND = 1000;
/** How often each kind of event is drawn, by the state of the test. */
const OFTEN = {
  none: {
    start: 40,
    act: 8,
    limits_saved: 8,
    list_emptied: 1,
    made_incomplete: 1,
    new_currency: 1,
    mode: 6,
    switch: 1,
    time: 4,
    limits_late: 1,
    reads_fail: 1,
    watcher_silent: 1,
  },
  running: {
    act: 22,
    draw: 7,
    winner: 14,
    worse: 5,
    time: 24,
    limits_saved: 6,
    list_emptied: 1,
    made_incomplete: 2,
    new_currency: 2,
    mode: 5,
    switch: 2,
    limits_late: 3,
    reads_fail: 2,
    watcher_silent: 2,
    version_dropped: 3,
    touch: 3,
  },
  waits: {
    applied: 22,
    act: 10,
    mode: 10,
    time: 14,
    limits_saved: 3,
    list_emptied: 1,
    made_incomplete: 1,
    new_currency: 1,
    switch: 2,
    version_dropped: 2,
    touch: 1,
  },
  watching: {
    act: 24,
    undo: 7,
    time: 18,
    worse: 6,
    draw: 4,
    winner: 1,
    limits_saved: 4,
    list_emptied: 3,
    made_incomplete: 2,
    new_currency: 2,
    mode: 2,
    switch: 3,
    limits_late: 3,
    reads_fail: 2,
    watcher_silent: 3,
    version_dropped: 1,
    touch: 4,
  },
};
/** Each kind as often in the list as it is drawn. */
const DECKS = Object.fromEntries(
  Object.entries(OFTEN).map(([state, often]) => [
    state,
    Object.entries(often).flatMap(([type, times]) => new Array(times).fill(type)),
  ]),
);

function randomEvent(world) {
  // What was switched off or cannot be read is soon as it was, else most of the history would be about that.
  if (world.off && once(4)) return { type: 'switch', on: true };
  if (world.fails && once(3)) return { type: 'reads_fail', on: false };
  const type = oneOf(DECKS[world.test?.state ?? 'none']);
  return { type, ...RANDOM[type]?.(world) };
}

const challenger = ({ test }) =>
  oneOf(Object.keys(test?.figures.shares ?? { b: 1 }).filter((key) => key !== 'a'));

const ODD_FACTS = {
  price: [0, 400, 900, 1500, 5000, '1000', 9.5, null],
  tax: ['other', null],
  features: [[], ['mail'], ['core'], 'core', null],
  links: [1, 3, null],
  language: ['fr', null],
  words: [['free'], ['hello', 'never'], 7, null],
  reviewed: [false, 'yes', null],
  currency: ['', null],
};

function oddFacts() {
  const name = oneOf(Object.keys(ODD_FACTS));
  return { [name]: oneOf(ODD_FACTS[name]) };
}

function randomLimits({ currencies }) {
  const values = {};
  for (const currency of currencies) {
    values[`price_floor:${currency}`] = oneOf([500, 800, 950]);
    values[`price_cap:${currency}`] = oneOf([1000, 1600, 9000]);
  }
  values.features_always = oneOf([[], ['core'], ['core', 'mail']]);
  values.words_never = oneOf([[], ['free'], ['never', 'free']]);
  values.reviewed = true;
  const code = oneOf(Object.keys(values));
  if (once(5)) delete values[code];
  else if (once(8)) values[code] = 'not of this type';
  return values;
}

/** The members of a random event. */
const RANDOM = {
  start: () => ({
    goal: oneOf(['share', 'amount']),
    guard: once(3),
    challengers: oneOf([1, 1, 2, 3]),
    by: oneOf(['ai', 'kind']),
    ...(once(2) && { facts: { [oneOf(CHALLENGERS)]: oneOf([{ price: 1200 }, oddFacts()]) } }),
  }),
  draw: (world) => ({
    n: oneOf([20, 100, 1000, 40_000]),
    ...(once(8) && { key: challenger(world), skew: 0.5 }),
  }),
  winner: (world) => ({
    key: challenger(world),
    n: oneOf([1000, 5000, 20_000]),
    factor: oneOf([1.5, 1.8]),
    uncut: oneOf([1, 1, 0.8, 0.5]),
  }),
  worse: (world) => ({
    key: challenger(world),
    n: oneOf([40, 60, 500, 5000, 20_000]),
    ...(once(3) ? { guard: 3 } : { factor: oneOf([0, 0.2, 0.5]) }),
  }),
  act: ({ test, currencies }) => ({
    act: once(60) ? 'unknown' : oneOf(['sell', 'send']),
    part: !once(4),
    unit: once(8) ? null : oneOf(Object.keys(test?.versions ?? { a: 1 })),
    ...(once(3) && { currency: oneOf([...currencies, 'USD', 'GBP']) }),
    ...(once(3) && { facts: { [oneOf(['a', 'b', 'c', test?.winner ?? 'b'])]: oddFacts() } }),
  }),
  made_incomplete: ({ limits }) => ({
    code: oneOf([...Object.keys(limits.values), 'reviewed']),
  }),
  new_currency: () => ({ currency: oneOf(['USD', 'GBP']) }),
  limits_saved: (world) => ({ values: randomLimits(world) }),
  limits_late: () => ({ ms: oneOf([1, 9, 10, 11, 60]) * SECOND }),
  reads_fail: () => ({ on: true, ms: oneOf([1, 9, 10, 11, 60]) * SECOND }),
  switch: ({ off }) => ({ on: off }),
  watcher_silent: () => ({ ms: oneOf([0.5, 1, 2, 30]) * HOUR }),
  version_dropped: (world) => ({ key: challenger(world) }),
  mode: ({ mode }) => ({ to: mode === 'staff_first' ? 'ai_applies' : 'staff_first' }),
  applied: () => ({ use: !once(6) }),
  touch: (world) => ({
    key: challenger(world),
    ...oneOf([
      { code: 'price_tax' },
      { code: 'price_cap:EUR', refused: 12, acts: 100, base: { refused: 0, acts: 100 } },
      { code: 'price_cap:EUR', refused: 12, acts: 100, base: { refused: 8, acts: 100 } },
    ]),
  }),
  undo: () => (once(4) ? { changed: true } : {}),
  time: () => ({
    ms: oneOf([5 * SECOND, 60 * SECOND, HOUR, DAY, 5 * DAY, 15 * DAY, 15 * DAY, 31 * DAY]),
    figures: once(2),
  }),
};
