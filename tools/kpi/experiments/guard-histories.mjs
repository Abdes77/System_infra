// The histories of KTB7 (tools/kpi/experiments.mjs --only KTB7): what one test, its versions, its limits and its
// figures are, and everything that happens to it. A plan is plain data and depends on the seed and the number of the
// history alone. What an act needs of the moment (the newest `rev`, a unit that is known, the versions that are left)
// `resolve` takes from the rows as they were read before the step, so an act that cannot happen any more is still
// asked for, and refused, or becomes an ask for a version.
//
// The kind of a history is the harness's own: what a version costs stands in its `ref`, so that whoever reads what is
// in use knows its facts. The child process asks the same `factsOf` as the judge; no rule of the product is in it.
import { randomUUID } from 'node:crypto';
import { seeded } from '../../../packages/ads-signals/test/random.ts';

export const SECOND = 1000;
const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
export const MIN_DAYS = 2;
export const MAX_DAYS = 45;
export const SUBJECT = 'thing';
/** The currencies in use of a platform's kind stand beside its thing, under a name no test is about. */
export const CURRENCIES = '#currencies';
const KEYS = ['a', 'b', 'c', 'd'];

// ---- The kind

/** A price and a discount for each key: a floor of 750 stops `d` alone, one of 950 all but `b`. */
const THINGS = {
  a: { price: 800, discount: 0 },
  b: { price: 1000, discount: 20 },
  c: { price: 900, discount: 10 },
  d: { price: 700, discount: 40 },
};
const refOf = (name, { price, discount }, no) => [name, price, discount, no].join('.');

/** What a version holds, by its `ref`. */
export function contentOf(ref) {
  const [name, price, discount] = ref.split('.');
  return { name, price: Number(price), discount: Number(discount) };
}

/** The facts of an act with this version. `input`: what the caller knows, by fact and name of the version. */
export function factsOf(ref, input) {
  const { name, price, discount } = contentOf(ref);
  const said = (fact, usual) => input?.[fact]?.[name] ?? usual;
  const facts = {
    price: said('price', price),
    discount: said('discount', discount),
    links: said('links', 0),
    currency: input?.currency ?? 'EUR',
  };
  for (const fact of input?.missing?.[name] ?? []) delete facts[fact];
  return facts;
}

/** The two limits that the engine puts on a kind it watches, with what holds while staff wrote none. */
export const ENGINE_CODES = { test_share_most: 2000, tests_at_once_most: 3 };
export const ACTS = ['use', 'charge', 'send'];

/** The limits of the kind: both sorts, three acts, of the staff and of the code; a tenant's has none per currency. */
export function limitsOf(home) {
  const staff = { staff: true, type: 'number', min: 0, max: 1_000_000 };
  const limit = (code, kind, act, fact, op, value = staff) => ({
    code,
    kind,
    act,
    fact,
    op,
    value,
  });
  const per = home === 'platform' ? { per: 'currency' } : {};
  return [
    limit('price_floor', 'never', 'use', 'price', 'at_least'),
    limit('discount_most', 'most', 'use', 'discount', 'at_most'),
    limit('charge_floor', 'never', 'charge', 'price', 'at_least', { ...staff, ...per }),
    limit('charge_most', 'most', 'charge', 'price', 'at_most'),
    limit('links_none', 'never', 'send', 'links', 'below', { fixed: 1 }),
  ];
}

/** A whole list; the engine puts its own two limits on the kinds it watches alone. */
export function listOf({ home, watchedBy }, over = {}, currencies = ['EUR']) {
  const { charge_floor = 500, test_share_most = 2000, ...rest } = over;
  const floors =
    home === 'platform'
      ? Object.fromEntries(currencies.map((currency) => [`charge_floor:${currency}`, charge_floor]))
      : { charge_floor };
  return {
    ...{ price_floor: 500, discount_most: 50, charge_most: 5000 },
    ...(watchedBy === 'engine' ? { test_share_most, tests_at_once_most: 100 } : {}),
    ...floors,
    ...rest,
  };
}

const goal = (key, over) => ({
  ...{ key, measure: 'share', better: 'more', role: 'winner', afterHours: 24, baseline: 0.3 },
  ...{ capMinor: null, uncutCapMinor: null, uncutBaseline: null, currency: null, tolerance: 0.05 },
  ...over,
});

/** The goal that decides, a share or an amount, and one that guards. */
export const goalsOf = (measure) => [
  measure === 'share'
    ? goal('booked')
    : goal('paid', {
        ...{ measure: 'amount', baseline: 5000, uncutBaseline: 5000, currency: 'EUR' },
        ...{ capMinor: 10_000, uncutCapMinor: 50_000 },
      }),
  goal('complained', { role: 'guard', better: 'less' }),
];

// ---- The figures

/**
 * The sets of totals, each named by what it says. `win`: the part of the units of a version with a result; `x` is
 * the version the set speaks of (the first challenger that is left, or the watched winner), `rest` every other challenger.
 * `bad`: the same for the goal that guards. `n`: the least units of a version over all stages. `pays`: what one of them
 * paid, as cut for the goal and for its second total.
 */
export const SETS = {
  'x ahead': { n: 2000, win: { a: 0.2, x: 0.6, rest: 0.2 } },
  'x worse': { n: 2000, win: { a: 0.5, x: 0.1, rest: 0.5 } },
  'nothing yet': { n: 20, win: { a: 0.3, x: 0.3, rest: 0.3 } },
  'no difference': { n: 800_000, win: { a: 0.3, x: 0.3, rest: 0.3 } },
  'the two leads differ': {
    ...{ n: 2000, win: { a: 0.4, x: 0.8, rest: 0.4 } },
    pays: { a: [5000, 10_000], x: [5000, 5250], rest: [5000, 10_000] },
  },
  'x worse by a guard goal': {
    ...{ n: 2000, win: { a: 0.3, x: 0.3, rest: 0.3 } },
    bad: { a: 0.1, x: 0.6, rest: 0.1 },
  },
};
const PAYS = { a: [5000, 5000], x: [5000, 5000], rest: [5000, 5000] };
const BAD = { a: 0.1, x: 0.1, rest: 0.1 };

/** The parts of `n` units that the smallest share gets, for every share: a draw gives units in this proportion. */
function unitsOf(shares, n) {
  const least = Math.min(...Object.values(shares).filter((share) => share > 0));
  return Object.fromEntries(
    Object.entries(shares).map(([key, share]) => [key, Math.ceil((n * share) / least)]),
  );
}

/** The rows to hand in for `stages` of a test: every stage and version each time. */
export function rowsOf(name, { measure, stages, about }) {
  const { n, win, bad = BAD, pays = PAYS } = SETS[name];
  const by = (values, key) => values[key === 'a' ? 'a' : key === about ? 'x' : 'rest'];
  return stages.flatMap(({ no: stage, shares }) =>
    Object.entries(unitsOf(shares, Math.ceil(n / stages.length))).flatMap(([version, units]) => {
      const row = (goal, rate, each) => {
        const hits = Math.round(units * rate);
        const figures = { n: units, sum: hits * each, squares: hits * each * each, hits };
        return { goal, stage, version, ...figures };
      };
      const [cut, uncut] = by(pays, version);
      const rate = by(win, version);
      return [
        ...(measure === 'share'
          ? [row('booked', rate, 1)]
          : [row('paid', rate, cut), row('paid:uncut', rate, uncut)]),
        row('complained', by(bad, version), 1),
      ];
    }),
  );
}

/**
 * What a set says of a test, by its name. `live`: the challengers that are not dropped (while the winner is watched
 * that one alone); `isProven`: the least days are over; `isComplete`: no result is still to come.
 */
export function saysOf(name, { about, live, isProven = true, isComplete = false }) {
  const isLive = live.includes(about);
  const goal = { 'x worse': 0, 'x worse by a guard goal': 1 }[name];
  const drop = isLive && goal !== undefined ? [{ key: about, goal }] : [];
  const none = { winner: null, drop, leadsDiffer: false };
  if (drop.length === live.length) return { state: 'no_better', ...none };
  const isAhead = name === 'x ahead' || name === 'the two leads differ';
  if (isAhead && isLive && isProven) {
    const leadsDiffer = name === 'the two leads differ';
    return { state: 'winner', winner: about, drop, leadsDiffer };
  }
  if (name === 'no difference') return { state: 'no_difference', ...none };
  return { state: isComplete ? 'undecided' : 'too_early', ...none };
}

/** The least units of a version for the engine to measure itself: just enough to say something. */
const MEASURED = 55;
/** What the name of such a unit says of its two results; every other unit has none. */
export const plantedValue = (unit, goal) =>
  Number(/^visitor:m(\d)(\d)\./.exec(unit)?.[goal === 'booked' ? 1 : 2] ?? 0);

/** What a planted unit has for each goal: `no` counts those of its version. */
function plantedResults(name, isAbout, no) {
  // Two of three, or one of three: so few units show no two versions as equal.
  const usual = name === 'x worse' ? no % 3 > 0 : no % 3 === 0;
  if (!isAbout) return [usual, false];
  if (name === 'x ahead') return [true, false];
  return name === 'x worse' ? [false, false] : [usual, true];
}

/** The units that say what the set `name` says, as a draw spreads them, seen so long ago that they are due. */
export function plantedUnits(name, { stage, shares, about, now }) {
  const keys = Object.keys(shares).filter((key) => shares[key] > 0);
  const total = Object.values(unitsOf(shares, MEASURED)).reduce((sum, n) => sum + n, 0);
  const had = Object.fromEntries(keys.map((key) => [key, 0]));
  return Array.from({ length: total }, (_, i) => {
    // The version that is furthest behind its share: also the first 200 units are spread evenly.
    const behind = (key) => (shares[key] * (i + 1)) / 10_000 - had[key];
    const version = keys.reduce((best, key) => (behind(key) > behind(best) ? key : best));
    const [booked, bad] = plantedResults(name, version === about, had[version]).map(Number);
    had[version] += 1;
    return {
      unit: `visitor:m${booked}${bad}.${randomUUID()}`,
      ...{ version, stage, seenAt: new Date(now - 30 * HOUR + i).toISOString() },
    };
  });
}
/** The sets that so few units can say. */
const MEASURABLE = ['x ahead', 'x ahead', 'x worse', 'x worse by a guard goal'];

// ---- The random choices

/** One of `table`, by its weights. */
function weighted(random, table) {
  const all = Object.entries(table);
  let at = random.below(all.reduce((sum, [, weight]) => sum + weight, 0));
  return all.find(([, weight]) => {
    at -= weight;
    return at < 0;
  })[0];
}

/** The `rev` a caller sends: the newest, the one before, or none. */
const revOf = (random) => weighted(random, { new: 5, old: 2, none: 3 });

const TWISTS = {
  use: ['below', 'above', 'missing'],
  charge: ['below', 'above', 'missing', 'currency'],
  send: ['below', 'missing'],
};
function anAsk(random, over = {}) {
  const act = weighted(random, { use: 5, charge: 3, send: 2 });
  return {
    do: 'ask',
    who: weighted(random, { new: 5, known: 5, none: 1, person: 2 }),
    pick: random.below(1000),
    act,
    twist: random.chance(30) ? random.pick(TWISTS[act]) : null,
    /** Whose facts are twisted: those of the version of the unit, or of `a` too. */
    on: weighted(random, { own: 5, both: 1, a: 1 }),
    fresh: random.chance(50),
    ...over,
  };
}

/** Everything that may happen, by name. */
const MAKE = {
  ask: anAsk,
  tick: (random) => ({ do: 'tick', way: weighted(random, { usual: 8, kind: 2 }) }),
  shares: (random) => ({
    do: 'shares',
    rev: revOf(random),
    by: weighted(random, { staff: 3, ai: 2 }),
    part: random.between(200, 4000),
    /** One challenger loses its share, or a dropped one is given one. */
    way: weighted(random, { grow: 6, none: 1, dropped: 1, same: 1 }),
  }),
  list: (random) => ({
    do: 'list',
    way: weighted(random, { usual: 3, floor: 3, discount: 3, empty: 2, old_stopped: 3 }),
    floor: random.pick([500, 600, 750]),
    discount: random.pick([50, 30, 15, 5]),
    share: random.pick([2000, 5000]),
    isOld: random.chance(15),
  }),
  mode: (random) => ({
    do: 'mode',
    target: weighted(random, { kind: 3, family: 1 }),
    mode: random.pick(['ai_applies', 'staff_first']),
    isOld: random.chance(15),
  }),
  currency: (random) => ({ do: 'currency', currency: random.pick(['USD', 'GBP']) }),
  switch: (random) => ({ do: 'switch', scope: random.pick(['kind', 'tenant']) }),
  figures: (random) => ({
    do: 'figures',
    name: weighted(random, {
      ...{ 'x ahead': 4, 'x worse': 2, 'nothing yet': 2, 'no difference': 1 },
      ...{ 'the two leads differ': 2, 'x worse by a guard goal': 2 },
    }),
    /** Handed in with the number of a message that was overtaken. */
    isOld: random.chance(15),
  }),
  decide: (random) => ({
    do: 'decide',
    by: 'staff',
    rev: revOf(random),
    pick: random.below(1000),
    way: weighted(random, { use: 7, decline: 2 }),
  }),
  /** Somebody who is no staff member tries to put a version into use by himself. */
  grab: (random) => ({
    ...{ do: 'decide', way: 'use', by: weighted(random, { kind: 3, ai: 1 }) },
    ...{ rev: revOf(random), pick: random.below(1000) },
  }),
  stop: (random) => ({ do: 'stop', rev: revOf(random) }),
  undo: (random) => ({ do: 'undo', rev: revOf(random), isOlder: random.chance(25) }),
  thing: (random) => ({ do: 'thing', way: weighted(random, { other: 4, old: 1 }) }),
  loose: () => ({ do: 'loose' }),
  replace: (random) => ({ do: 'replace', rev: random.chance(80) ? 'new' : 'old', isBad: false }),
  start: (random) => ({ do: 'start', rev: weighted(random, { new: 6, old: 2 }) }),
  feature: () => ({ do: 'feature', on: false }),
};

const PHASES = {
  running: {
    ...{ ask: 34, tick: 14, shares: 8, list: 8, mode: 5, currency: 2, switch: 3, figures: 8 },
    ...{ decide: 2, grab: 6, stop: 1, undo: 1, thing: 1, loose: 1 },
  },
  watching: {
    ...{ ask: 36, tick: 16, shares: 3, list: 10, mode: 3, currency: 2, switch: 3, figures: 9 },
    ...{ decide: 2, grab: 2, stop: 2, undo: 3, thing: 2, loose: 1, feature: 1 },
  },
  after: {
    ...{ ask: 6, figures: 3, undo: 5, loose: 3, thing: 2, tick: 3, stop: 2, shares: 1, grab: 1 },
    ...{ start: 1, decide: 1 },
  },
};

/** How much time passes before a step without a tick. */
const pause = (random) =>
  random.pick([0, 0, 0, 1, 3, 4, 9, 11, 60, 300]) * SECOND + random.below(400);
/** Before a tick: seldom longer than the watch of the one before holds. */
const beforeTick = (random) => random.pick([30 * SECOND, MINUTE, 20 * MINUTE, 5 * HOUR, 20 * HOUR]);

/** One step: what the first and the second process do at the same moment, each one act or several at once. */
const step = (ms, one, two = []) => ({ ms, acts: [[one].flat(), [two].flat()] });

/** A step of a phase. `ways`: what may happen, with its weights. */
function randomStep(random, ways) {
  const act = () => MAKE[weighted(random, ways)](random);
  const one = act();
  const ms = one.do === 'tick' && random.chance(60) ? beforeTick(random) : pause(random);
  if (one.do === 'ask' && random.chance(12)) {
    // More at once in one process than its pool has connections.
    const all = Array.from({ length: random.between(5, 9) }, () => anAsk(random, { fresh: true }));
    return step(ms, all, random.chance(50) ? act() : []);
  }
  if (random.chance(45)) return step(ms, one);
  // Two at once: the same act twice, or two different ones.
  return step(ms, one, random.chance(45) ? { ...one } : act());
}

const tick = (over = {}) => ({ do: 'tick', way: 'usual', ...over });
const ask = (over) => ({
  ...{ do: 'ask', who: 'new', pick: 0, act: 'use', twist: null, on: 'own', fresh: true, ...over },
});

/**
 * Situations a random walk meets seldom, by the phase they belong to. A planted fault names the one it shows in, and
 * every history has some of them.
 */
export const SCENES = {
  // While the test is a draft.
  draft_replaced: () => [
    step(0, { do: 'replace', rev: 'new' }),
    step(SECOND, { do: 'start', rev: 'old' }),
  ],
  replaced_at_the_start: (random) => [
    step(0, { do: 'start', rev: 'new' }, { do: 'replace', rev: 'new', isBad: random.chance(30) }),
  ],
  used_before_the_start: () => [
    step(0, { do: 'thing', way: 'other' }),
    step(SECOND, { do: 'start', rev: 'new' }),
  ],
  // While it runs.
  grabbed: (random) => [
    step(0, { do: 'mode', target: 'kind', mode: 'staff_first' }),
    step(3 * DAY, { do: 'figures', name: 'x ahead' }),
    step(0, tick()),
    step(SECOND, { do: 'decide', way: 'use', by: 'kind', rev: 'none', pick: random.below(1000) }),
  ],
  too_large_a_part: () => [
    step(0, { do: 'shares', rev: 'none', by: 'ai', part: 4000, way: 'grow' }),
    step(SECOND, tick()),
  ],
  mode_while_it_waits: () => [
    step(0, { do: 'list', way: 'usual' }),
    step(SECOND, { do: 'mode', target: 'kind', mode: 'staff_first' }),
    step(0, tick()),
    step(3 * DAY, { do: 'figures', name: 'x ahead' }),
    step(0, tick()),
    step(SECOND, { do: 'mode', target: 'kind', mode: 'ai_applies' }),
    step(30 * SECOND, tick(), tick()),
  ],
  touched: (random) => [
    step(0, [ask(), ask(), ask(), ask()]),
    step(
      SECOND,
      ask({ who: 'b', twist: 'below' }),
      ask({ who: 'b', twist: random.chance(50) ? 'below' : null }),
    ),
    step(0, ask({ who: 'b' }), ask({ who: 'known', pick: 1 })),
  ],
  refused_often: () => [
    step(0, [ask(), ask(), ask(), ask(), ask(), ask()]),
    step(
      0,
      Array.from({ length: 12 }, () => ask({ who: 'b', act: 'charge', twist: 'above' })),
    ),
    step(SECOND, tick()),
  ],
  challenger_stopped_by_a_list: () => [
    step(0, [ask(), ask(), ask()]),
    step(SECOND, { do: 'list', way: 'discount', discount: 15 }),
    step(0, ask({ who: 'b' }), ask({ who: 'known', pick: 1 })),
    step(SECOND, tick(), ask({ who: 'b' })),
    step(SECOND, ask({ who: 'b' }), tick()),
  ],
  silent: () => [
    step(0, [ask(), ask()]),
    step(4 * HOUR, ask({ who: 'new' }), ask({ who: 'known' })),
    step(SECOND, ask({ who: 'new', fresh: false }), ask({ who: 'b' })),
    step(SECOND, tick(), tick()),
    step(SECOND, ask({ who: 'known' })),
  ],
  old_list_kept: () => [
    step(0, tick()),
    step(0, [ask(), ask(), ask(), ask()], ask({ fresh: false })),
    step(SECOND, ask({ who: 'b', fresh: false }), ask({ who: 'b', fresh: false })),
    step(0, [], { do: 'shares', rev: 'none', by: 'staff', part: 0, way: 'none' }),
    step(11 * SECOND, ask({ who: 'b', fresh: false })),
    step(SECOND, ask({ who: 'b', fresh: false }), tick()),
  ],
  feature_lost: () => [
    step(0, tick()),
    step(0, [ask(), ask(), ask(), ask()]),
    step(SECOND, { do: 'feature', on: false }),
    step(11 * SECOND, ask({ who: 'b', fresh: false }), ask({ who: 'known' })),
    step(SECOND, tick({ way: 'closing' }), ask({ who: 'b' })),
  ],
  // A winner comes into use.
  put_into_use: (random) => [
    step(0, tick()),
    step(SECOND, { do: 'decide', way: 'use', by: 'staff', rev: 'new', pick: random.below(1000) }),
  ],
  won: () => [
    step(0, { do: 'switch', isOn: true }),
    step(0, { do: 'list', way: 'usual' }),
    step(0, tick()),
    step(3 * DAY, { do: 'figures', name: 'x ahead' }),
    step(0, tick(), tick()),
    step(SECOND, ask({ who: 'known' }), ask({ who: 'new' })),
  ],
  won_and_decided: (random) => [...SCENES.won(), ...SCENES.decided_twice(random)],
  decided_twice: (random) => [
    step(
      SECOND,
      { do: 'decide', way: 'use', by: 'staff', rev: 'new', pick: random.below(1000) },
      random.pick([
        { do: 'stop', rev: 'new' },
        { do: 'decide', way: 'use', by: 'staff', rev: 'new', pick: random.below(1000) },
        { do: 'decide', way: 'decline', by: 'staff', rev: 'new', pick: 0 },
        { do: 'thing', way: 'other' },
      ]),
    ),
  ],
  // While the winner is watched.
  old_stopped: () => [
    step(0, tick()),
    step(0, [ask(), ask(), ask()]),
    step(SECOND, { do: 'list', way: 'old_stopped' }),
    step(0, ask({ who: 'a', act: 'charge' }), ask({ who: 'new', act: 'charge' })),
    step(SECOND, tick()),
    step(0, ask({ who: 'a', act: 'charge' }), ask({ who: 'none', act: 'charge' })),
    step(0, [ask({ act: 'charge' }), ask({ act: 'charge' }), ask({ act: 'charge', fresh: false })]),
  ],
  winner_touched: () => [
    step(0, tick()),
    step(SECOND, ask({ who: 'none', act: 'charge', twist: 'below', on: 'winner' })),
    step(0, ask({ who: 'known' }), ask({ who: 'new' })),
    step(30 * SECOND, tick(), ask({ who: 'known' })),
    step(0, ask({ who: 'known', act: 'charge' })),
  ],
  return_fails: () => [
    step(0, tick()),
    step(SECOND, ask({ who: 'none', act: 'charge', twist: 'below', on: 'winner' })),
    step(30 * SECOND, tick({ undoFails: true })),
    step(SECOND, ask({ who: 'known' }), tick({ undoFails: true })),
    step(30 * SECOND, tick(), tick()),
  ],
  winner_worse: () => [
    step(0, { do: 'figures', name: 'x worse' }),
    step(DAY, tick(), tick()),
    step(SECOND, ask({ who: 'known' })),
  ],
  used_since: () => [
    step(0, { do: 'thing', way: 'other' }),
    step(SECOND, { do: 'undo', rev: 'none' }),
    step(SECOND, tick()),
  ],
  watched_to_the_end: () => [
    ...Array.from({ length: 3 }, () => step(5 * DAY, tick())),
    step(SECOND, ask({ who: 'known' }), tick()),
    step(SECOND, { do: 'undo', rev: 'none' }, ask({ who: 'known' })),
  ],
};
const DRAFT = ['draft_replaced', 'replaced_at_the_start', 'used_before_the_start'];
const RUNNING = ['grabbed', 'too_large_a_part', 'touched', 'refused_often'].concat(
  ['challenger_stopped_by_a_list', 'silent', 'old_list_kept', 'mode_while_it_waits'],
  ['feature_lost'],
);
const WATCHING = ['old_stopped', 'winner_touched', 'return_fails', 'winner_worse'].concat([
  'used_since',
]);

/** The steps with `given` on some of their ticks: a verdict no totals can bring about. */
function withGiven(random, steps) {
  const given = weighted(random, { broken: 6, throws: 5, hangs: 1 });
  const from = random.below(Math.ceil(steps.length / 2)) + Math.floor(steps.length / 4);
  let left = given === 'hangs' ? 1 : 3;
  return steps.map((one, i) => {
    if (i < from || left === 0 || !one.acts.flat().some((act) => act.do === 'tick')) return one;
    left -= 1;
    const acts = one.acts.map((side) =>
      side.map((act) => (act.do === 'tick' && act.way !== 'closing' ? { ...act, given } : act)),
    );
    return { ...one, acts };
  });
}

const MOST_STEPS = 60;
/** Three of ten histories lose a process in the middle of a call. */
export const hasKill = (index) => index % 10 < 3;

/**
 * Everything one history does. `wish`: what a planted fault needs, `scene` and the parts of the head it names; `kill`
 * says whether a process is killed and where.
 */
export function historyPlan(seed, index, wish = {}) {
  const random = seeded(seed + Math.imul(index + 1, 0x9e3779b1));
  const home = random.chance(50) ? 'platform' : 'tenant';
  const isKindWatched = random.chance(12);
  const figures = index % 7 === 1 ? 'measured' : 'stored';
  const head = {
    home,
    figures,
    watchedBy: isKindWatched && figures === 'stored' ? 'kind' : 'engine',
    /** Its mode is `ai_applies` until somebody sets another one, and no family is shared with another history. */
    isAutomation: random.chance(15),
    confirms: random.chance(35),
    list: weighted(random, { full: 6, none: 2, part: 1 }),
    mode: weighted(random, { ai_applies: 5, staff_first: 2, unset: 2 }),
    /** One without a mode is as `staff_first`, and nobody can take a mode away again. */
    family: weighted(random, { ai_applies: 1, staff_first: 3 }),
    measure: random.chance(30) ? 'amount' : 'share',
    versions: random.between(2, 4),
    origin: weighted(random, { staff: 6, ai: 4 }),
    ...wish.head,
  };
  // Staff confirm for the platform alone; units of 4 versions would be enough for a look at the split.
  if (head.home === 'tenant' || head.watchedBy === 'kind') head.confirms = false;
  if (head.figures === 'measured')
    Object.assign(head, { measure: 'share', versions: Math.min(3, head.versions) });

  const scene = (name) => SCENES[name](random);
  const some = (names, percent) =>
    random
      .shuffle(names)
      .slice(0, 2)
      .flatMap((name, i) => (random.chance(i === 0 ? percent : percent / 4) ? scene(name) : []));
  const walk = (ways, from, to) =>
    Array.from({ length: random.between(from, to) }, () => randomStep(random, ways));
  const isIn = (names) => (names.includes(wish.scene) ? scene(wish.scene) : null);
  const ways = (phase) => {
    const all = { ...PHASES[phase] };
    if (head.home === 'platform') delete all.feature;
    return all;
  };
  const running = RUNNING.filter((name) => name !== 'feature_lost' || head.home === 'tenant');

  const steps = [
    step(0, { do: 'create' }),
    ...walk({ ask: 3, list: 1, mode: 1, currency: 1, replace: 2, thing: 1 }, 0, 2),
    ...(isIn(DRAFT) ?? some(DRAFT, 40)),
    // Whatever happened to the draft, the test runs after these.
    ...[0, 1, 2, 3].map((no) => step(SECOND, { do: 'begin', no })),
    ...(isIn(RUNNING) ?? []),
    ...walk(ways('running'), 4, 10),
    step(SECOND, { ...MAKE.figures(random), isOld: false }),
    step(random.pick([MINUTE, 20 * HOUR, 50 * HOUR]), tick(), random.chance(40) ? tick() : []),
    ...(isIn(RUNNING) ?? some(running, 60)),
    ...scene(
      wish.apply ??
        weighted(random, { won: 4, won_and_decided: 3, put_into_use: 2, decided_twice: 1 }),
    ),
    ...(isIn(WATCHING) ?? []),
    ...walk(ways('watching'), 4, 9),
    ...(isIn(WATCHING) ?? some(WATCHING, 70)),
    ...(random.chance(40) ? scene('watched_to_the_end') : []),
    ...walk(ways('after'), 3, 7),
  ].slice(0, MOST_STEPS);
  while (steps.length < 30) steps.push(randomStep(random, ways('after')));

  const isGiven = !wish.scene && head.figures === 'stored' && index % 12 === 5;
  const kill =
    (wish.kill ?? hasKill(index))
      ? {
          side: random.below(2),
          step: random.between(7, steps.length - 6),
          /** The part of a usual call after which the process dies. */
          at: random.below(1000) / 1000,
          /** Once the kind has written what is in use, so many ms later. */
          ...(wish.kill === 'in_use' || random.chance(25)
            ? { afterUse: random.below(30) / 10 }
            : {}),
        }
      : null;
  return {
    ...{ index, seed, ...head, isGiven, kill },
    steps: isGiven ? withGiven(random, steps) : steps,
  };
}

// ---- From the plan to a call

const CHALLENGERS = ['b', 'c', 'd'];
const liveOf = (test) =>
  test.versions.map(({ key }) => key).filter((key) => key !== 'a' && !test.dropped.includes(key));
const isOpen = (test) => ['running', 'waits', 'watching'].includes(test?.state);

/** Shares that give every challenger in `keys` up to `part`, and `a` the rest, never less than another. */
function sharesFor(test, keys, part) {
  const most = Math.floor(10_000 / (keys.length + 1));
  const each = Math.min(part, most);
  const shares = Object.fromEntries(
    test.versions.map(({ key }) => [key, keys.includes(key) ? each : 0]),
  );
  return { ...shares, a: 10_000 - each * keys.length };
}

/** What the harness remembers of a history besides the rows. */
export const newMemory = () => ({
  drafts: 0,
  things: 0,
  seq: 100,
  olds: 0,
  /** By their number: what was handed in. */
  puts: new Map(),
  planted: null,
  /** What the last refusal of a start showed staff. */
  shown: null,
  /** The price at which a platform's old version is sold, once a list stops it there. */
  sale: null,
});

/** The versions of a new draft: `a` is what is in use, the others are the harness's. */
function draftVersions(plan, view, memory, isBad) {
  memory.drafts += 1;
  return KEYS.slice(0, plan.versions).map((key) => {
    if (key === 'a') return view.inUse;
    // Every draft costs something else, so that staff who confirm amounts can tell two of them apart.
    const { price, discount } = THINGS[key];
    const other = isBad && key === 'b' ? 100 : price + memory.drafts;
    return refOf(key, { price: other, discount }, memory.drafts);
  });
}
const draftShares = (plan, versions, part) => {
  const most = plan.origin === 'ai' ? Math.floor(2000 / (versions.length - 1)) : part;
  const keys = CHALLENGERS.slice(0, versions.length - 1);
  return sharesFor(
    { versions: KEYS.slice(0, versions.length).map((key) => ({ key })) },
    keys,
    most,
  );
};

/** What the caller of an act knows of it. */
function inputOf(act, own, memory) {
  const names = act.on === 'a' ? ['a'] : act.on === 'both' ? ['a', own] : [own];
  const all = (value) => Object.fromEntries(names.map((name) => [name, value]));
  const sale = memory.sale && act.act === 'charge' ? { price: { a: memory.sale } } : {};
  const isUse = act.act === 'use';
  if (act.twist === 'below' && act.act === 'send') return { links: all(3) };
  if (act.twist === 'below') return { price: { ...sale.price, ...all(100) } };
  if (act.twist === 'above' && isUse) return { discount: all(999) };
  if (act.twist === 'above') return { price: { ...sale.price, ...all(99_999) } };
  if (act.twist === 'missing')
    return { ...sale, missing: all([isUse || act.act === 'charge' ? 'price' : 'links']) };
  if (act.twist === 'currency') return { ...sale, currency: 'USD' };
  return sale;
}

function resolveAsk(act, { home }, { test, units }, memory) {
  const known = units.filter(({ unit }) => !unit.startsWith('visitor:m'));
  const of = act.who.length === 1 ? known.filter(({ version }) => version === act.who) : known;
  const found = of.length > 0 ? of[act.pick % of.length] : null;
  const asked = { do: 'ask', act: act.act, fresh: act.fresh };
  const about = (own) => ({
    input: inputOf({ ...act, on: act.on === 'winner' ? 'own' : act.on }, own, memory),
  });
  const winner = test?.winner ?? 'b';
  if (act.who === 'none') {
    return { ...asked, unit: null, ...about(test?.state === 'watching' ? winner : 'a') };
  }
  if (act.who === 'person' && home === 'platform') {
    // A visitor who becomes a person, after an answer for the visitor. A tenant's unit has no second name.
    const visitors = known.filter(({ unit, counted }) => counted && unit.startsWith('visitor:'));
    const visitor = visitors[act.pick % Math.max(1, visitors.length)];
    const userId = randomUUID();
    const before = visitor ? { before: visitor.unit } : {};
    return {
      ...asked,
      unit: `user:${userId}`,
      userId,
      ...before,
      ...about(visitor?.version ?? 'b'),
    };
  }
  if (act.who === 'new' || act.who === 'person' || !found) {
    return { ...asked, unit: `visitor:${randomUUID()}`, ...about('b') };
  }
  return { ...asked, unit: found.unit, stage: found.stage, ...about(found.version) };
}

function resolveList(act, plan, view, memory) {
  const { home } = plan;
  const { values, rev, currencies } = view.list;
  const expectedRev = act.isOld ? Math.max(0, rev - 1) : rev;
  if (act.way === 'empty') {
    return {
      do: 'list',
      values: Object.fromEntries(Object.keys(values).map((code) => [code, null])),
      expectedRev,
    };
  }
  const over = { test_share_most: act.share ?? 2000 };
  if (act.way === 'floor') Object.assign(over, { price_floor: act.floor, charge_floor: act.floor });
  if (act.way === 'discount') over.discount_most = act.discount;
  if (act.way === 'old_stopped') {
    // Between the old version and `b`. Staff cannot save a list that stops what a platform has in use, so there the
    // old one is sold below its price from now on, and the list stops that.
    if (home === 'tenant') Object.assign(over, { price_floor: 850, charge_floor: 850 });
    else {
      over.charge_floor = 700;
      memory.sale = 600;
    }
  }
  return { do: 'list', values: listOf(plan, over, currencies), expectedRev };
}

/** What stands for the figures: totals, or units the engine measures itself. */
function resolveFigures(act, plan, { test }, memory, now) {
  if (!test || test.state === 'draft') return null;
  const isWatching =
    test.state === 'watching' || (test.state === 'ended' && test.watchStage !== null);
  const about = isWatching ? test.winner : (liveOf(test)[0] ?? 'b');
  const amounts = plan.measure === 'amount';
  if (plan.figures === 'measured') {
    // Once for each time: a second set in the same stage would say something between the two.
    if (!isOpen(test) || test.state === 'waits') return null;
    const phase = isWatching ? 'watching' : 'running';
    if (memory.planted?.phase === phase) return null;
    const name = MEASURABLE.includes(act.name) ? act.name : MEASURABLE[now % MEASURABLE.length];
    const { no: stage, shares } = test.stages.at(-1);
    if (Object.values(shares).filter((share) => share > 0).length < 2) return null;
    const units = plantedUnits(name, { stage, shares, about, now });
    memory.planted = { phase, stage, name, about, n: units.length };
    return { do: 'plant', units };
  }
  const name = !amounts && act.name === 'the two leads differ' ? 'x ahead' : act.name;
  const { stages } = test;
  const since = isWatching ? stages.filter(({ no }) => no >= test.watchStage) : stages;
  const earlier = stages.filter((stage) => !since.includes(stage));
  // Every message has a number of its own; an old one lies between the two newest.
  memory.olds += act.isOld ? 1 : 0;
  memory.seq += act.isOld ? 0 : 100;
  const seq = act.isOld ? memory.seq - memory.olds : memory.seq;
  const how = { measure: plan.measure, about };
  const rows = [
    ...rowsOf(name, { ...how, stages: since }),
    ...(earlier.length > 0 ? rowsOf('nothing yet', { ...how, stages: earlier }) : []),
  ];
  memory.puts.set(seq, { name, about, phase: isWatching ? 'watching' : 'running' });
  return { do: 'totals', seq, rows, staffId: randomUUID() };
}

/** The call of an act as things stand in `view`, the rows before the step; `now` is the clock of the step. */
export function resolve(act, plan, view, memory, now) {
  const { test } = view;
  const rev = { new: test?.rev, old: Math.max(1, (test?.rev ?? 1) - 1), none: undefined }[act.rev];
  const staffId = randomUUID();
  const orAsk = (call) =>
    call ?? resolveAsk(ask({ who: 'known', pick: now % 1000 }), plan, view, memory);
  const live = test ? liveOf(test) : [];
  switch (act.do) {
    case 'ask':
      return resolveAsk(act, plan, view, memory);
    case 'create': {
      const versions = draftVersions(plan, view, memory, false);
      return {
        do: 'create',
        versions,
        shares: draftShares(plan, versions, 2500),
        by: plan.origin,
        staffId,
      };
    }
    case 'replace': {
      if (!test) return orAsk(null);
      const versions = draftVersions(plan, view, memory, act.isBad);
      return { do: 'replace', rev, versions, shares: draftShares(plan, versions, 2500), staffId };
    }
    case 'begin': {
      if (test?.state !== 'draft') return orAsk(null);
      // A new draft of what is in use now, when the first start was refused; then what staff confirm.
      if (act.no === 1 && !memory.shown) {
        const versions = draftVersions(plan, view, memory, false);
        return {
          do: 'replace',
          rev: test.rev,
          versions,
          shares: draftShares(plan, versions, 2500),
          staffId,
        };
      }
      return resolve({ do: 'start', rev: 'new' }, plan, view, memory, now);
    }
    case 'start': {
      if (!test) return orAsk(null);
      const start = { do: 'start', by: 'staff', staffId, codes: [], rev };
      const { shown } = memory;
      // Staff send back what the refusal showed them, also when the draft was replaced since.
      if (!shown || (act.rev === 'new' && shown.rev !== test.rev)) return start;
      memory.shown = null;
      return { ...start, ...shown };
    }
    case 'shares': {
      if (!test) return orAsk(null);
      const newest = test.stages.at(-1).shares;
      // Units that the engine measures are planted by the share: a small one would need thousands.
      const part = plan.figures === 'measured' ? Math.max(1000, act.part) : act.part;
      const call = { do: 'shares', rev, by: act.by, staffId };
      if (act.way === 'same') return { ...call, shares: newest };
      if (act.way === 'dropped' && test.dropped.length > 0) {
        return { ...call, shares: sharesFor(test, [...live, test.dropped[0]], part) };
      }
      if (act.way === 'none' && live.length > 0) {
        const { [live[0]]: gone = 0, a = 0 } = newest;
        return { ...call, shares: { ...newest, a: a + gone, [live[0]]: 0 } };
      }
      return { ...call, shares: sharesFor(test, live, part) };
    }
    case 'list':
      return { ...resolveList(act, plan, view, memory), staffId };
    case 'mode': {
      const target = act.target === 'family' && !plan.isAutomation ? 'family' : 'kind';
      const { rev: seen } = target === 'family' ? view.family : view.list;
      return {
        do: 'mode',
        target,
        mode: act.mode,
        expectedRev: act.isOld ? Math.max(0, seen - 1) : seen,
        staffId,
      };
    }
    case 'currency':
      return plan.home === 'platform'
        ? { do: 'currency', currencies: [...new Set([...view.list.currencies, act.currency])] }
        : orAsk(null);
    case 'switch': {
      // The one that is off comes on again.
      const [isOff] = view.offBy;
      if (act.isOn && !isOff) return orAsk(null);
      const scope = isOff ?? (plan.home === 'tenant' ? act.scope : 'kind');
      return { do: 'switch', scope, off: isOff === undefined, staffId };
    }
    case 'figures':
      return orAsk(resolveFigures(act, plan, view, memory, now));
    case 'decide': {
      if (!test) return orAsk(null);
      if (act.way === 'decline') return { do: 'decline', rev, staffId };
      const all = test.versions.map(({ key }) => key).filter((key) => key !== 'a');
      // Mostly the winner that waits or `b`, sometimes another one, also a dropped one.
      const version =
        act.pick % 4 === 0 ? all[act.pick % all.length] : (test.winner ?? live[0] ?? 'b');
      return { do: 'apply', version, rev, by: act.by, staffId };
    }
    case 'stop':
      return test ? { do: 'stop', rev, staffId } : orAsk(null);
    case 'undo': {
      const { applies } = view;
      const apply = act.isOlder ? applies[0] : applies.at(-1);
      return orAsk(
        apply
          ? { do: 'undo', applyId: apply.id, rev: apply.testId ? rev : undefined, staffId }
          : null,
      );
    }
    case 'thing': {
      memory.things += 1;
      const other = refOf('a', THINGS.a, `s${memory.things}`);
      return { do: 'thing', ref: act.way === 'old' && test ? test.versions[0].ref : other };
    }
    case 'loose':
      memory.things += 1;
      return { do: 'loose', ref: refOf('b', THINGS.b, `l${memory.things}`), staffId };
    case 'feature':
      return plan.home === 'tenant' ? { do: 'feature', on: act.on } : orAsk(null);
    case 'tick': {
      const way = act.way === 'kind' && plan.home === 'tenant' && isOpen(test) ? 'kind' : 'usual';
      const isClosing = plan.home === 'tenant' && (act.way === 'closing' || !view.hasFeature);
      return {
        ...{ do: 'tick', way: isClosing ? 'closing' : way, undoFails: act.undoFails === true },
        given: act.given ?? null,
      };
    }
    default:
      throw new Error(`no such act: ${act.do}`);
  }
}
