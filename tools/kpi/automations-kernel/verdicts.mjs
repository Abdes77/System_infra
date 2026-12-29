// The cells of KSI 2, their targets, and what a run says about them: met, missed, or not measured.
// Nothing here simulates anything.
import { COUNTS } from './trials.mjs';

export const SECONDS_MOST = 60;
export const HISTORIES = 100_000;
export const TARGETS = {
  KSI1: '0 broken in 100,000 histories, the eight rules of design 5.7 checked after every event; each of 8 planted faults found; under 60 s',
  KSI2: 'per base rate 2, 5, 10, 20, 50, 80, 95 % and offset 0, +2 and -2 points, caps reached with 20 times the units, grades in pairs, traffic in working hours or with an hour of four times the mean, weekends at a fifth: four figures <= 5 %, each count <= 3.5 %, all causes <= 15 %; halved result found in >= 95 % at 5, 20, 80 %; in 14 days after the trial, means 0.1 to 50 and 1, 2, 5, 20 and 200 tenants: a burst sends back <= 1 %, after failures 3, 5 and 10 times as many for good <= 1 % a week from the third week on, one tenant with 60 failing units <= 2 % from 5 tenants on, a breakdown sent back within 15 minutes (median) from a mean of 1 on; under 60 s',
};

export const OFFSETS = [0, 2, -2];
const TRAFFIC_NAMES = ['busy', 'quiet'];
export const TENANTS = [1, 2, 5, 20, 200];
export const MEANS = [0.1, 1, 5, 50];
const PATTERN_NAMES = ['working', 'peak'];

/** Per kind of cell: the target in percent (a median: in minutes), which side of it is met, the fewest
 * histories or trials that count as measured, and the words of the kind. */
export const KINDS = {
  figures: { target: 5, side: 'most', least: 3334, say: 'four figures' },
  count: { target: 3.5, side: 'most', least: 3334, say: 'one count' },
  all: { target: 15, side: 'most', least: 3334, say: 'all causes' },
  halved: { target: 95, side: 'least', least: 1000, say: 'halved result found' },
  burst: { target: 1, side: 'most', least: 100, say: 'sent back by a burst in 14 days' },
  late: { target: 1, side: 'most', least: 200, say: 'burst a week, more for good' },
  odd: { target: 2, side: 'most', least: 100, say: 'one odd tenant' },
  breakdown: { target: 15, side: 'median', least: 100, say: 'breakdown, minutes' },
};

const signed = (offset) => (offset > 0 ? `+${offset}` : String(offset));
export const trialName = ({ rate, offset, traffic }) => `${rate} % ${signed(offset)} ${traffic}`;
export const dayName = ({ mean, tenants, pattern }) =>
  `mean ${mean}, ${tenants} ${tenants === 1 ? 'tenant' : 'tenants'}, ${pattern}`;

const grid = (halved, rates) =>
  rates.flatMap((rate) =>
    OFFSETS.flatMap((offset) =>
      TRAFFIC_NAMES.map((traffic) => ({ sim: 'trials', rate, offset, traffic, halved })),
    ),
  );
/** Every simulation of KSI 2, with its number: the seed of its trials comes from it. */
export const SIMULATIONS = [
  ...grid(false, [2, 5, 10, 20, 50, 80, 95]),
  ...grid(true, [5, 20, 80]),
  ...[1, 3, 5, 10].flatMap((times) =>
    PATTERN_NAMES.flatMap((pattern) =>
      MEANS.flatMap((mean) =>
        TENANTS.map((tenants) => ({ sim: 'days', mean, tenants, pattern, times })),
      ),
    ),
  ),
].map((simulation, cell) => ({ ...simulation, cell }));

/** The cells a simulation measures; `judged` false: its reading is printed only. */
function cellsOf(simulation) {
  if (simulation.sim === 'trials') {
    const name = trialName(simulation);
    if (simulation.halved) return [{ cell: `halved ${name}`, kind: 'halved', from: 'figures' }];
    return [
      { cell: `${name}: figures`, kind: 'figures', from: 'figures' },
      ...COUNTS.map(({ key }) => ({ cell: `${name}: ${key}`, kind: 'count', from: key })),
      { cell: `${name}: all`, kind: 'all', from: 'all' },
      { cell: `${name}: burst`, kind: 'all', from: 'burst', judged: false },
    ];
  }
  const name = dayName(simulation);
  const { times, tenants, mean } = simulation;
  if (times !== 1) {
    return [
      { cell: `${times} times for good, ${name}`, kind: 'late', from: 'lateBursts', per: 'weeks' },
    ];
  }
  return [
    { cell: `burst by chance, ${name}`, kind: 'burst', from: 'burst' },
    { cell: `odd tenant, ${name}`, kind: 'odd', from: 'odd', judged: tenants >= 5 },
    { cell: `breakdown, ${name}`, kind: 'breakdown', from: 'minutes', judged: mean >= 1 },
  ];
}
export const CELLS = SIMULATIONS.flatMap((simulation) =>
  cellsOf(simulation).map((cell) => ({ judged: true, ...cell, simulation })),
);
export const JUDGED = CELLS.filter((cell) => cell.judged);

/** The median; a run that was not sent back is endless. */
export function medianOf(minutes) {
  const sorted = minutes.map((one) => one ?? Number.POSITIVE_INFINITY).sort((a, b) => a - b);
  if (sorted.length === 0) return Number.NaN;
  const middle = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** 1.96 standard errors of a part of `of` trials, in points. */
export const errorOf = (percent, of) =>
  1.96 * Math.sqrt((percent * Math.max(0, 100 - percent)) / of);

/** The upper end of the one-sided 95 % interval for `count` of `of` (Clopper and Pearson), in percent. */
export function upperLimit(count, of) {
  if (count >= of) return 100;
  let low = count / of;
  let high = 1;
  for (let i = 0; i < 50; i++) {
    const p = (low + high) / 2;
    let term = Math.exp(of * Math.log1p(-p));
    let sum = term;
    for (let k = 1; k <= count; k++) {
      term *= (((of - k + 1) / k) * p) / (1 - p);
      sum += term;
    }
    if (sum > 0.05) low = p;
    else high = p;
  }
  return 100 * high;
}

export function meets(kind, reading) {
  const { target, side } = KINDS[kind];
  return side === 'least' ? reading >= target : reading <= target;
}

/** The readings of a run: `sums` by the number of the simulation. A cell without a sum is left out. */
export function readingsOf(sums) {
  const readings = [];
  for (const { cell, kind, from, per = 'n', judged, simulation } of CELLS) {
    const sum = sums.get(simulation.cell);
    if (!sum) continue;
    const of = sum[per];
    const median = KINDS[kind].side === 'median';
    const count = median ? null : sum[from];
    const reading = median ? medianOf(sum.minutes) : (100 * count) / of;
    readings.push({ cell, kind, judged, reading, of, count, met: meets(kind, reading) });
  }
  return readings;
}

/** In a file an endless median is a word: JSON has no number for it. */
export const written = (reading) =>
  reading === Number.POSITIVE_INFINITY ? 'endless' : Math.round(reading * 1000) / 1000;
const readBack = (reading) => (reading === 'endless' ? Number.POSITIVE_INFINITY : reading);

/** More than 3 standard errors of the listed reading worse than it; a median: more than 10 %. */
export function isWorse(kind, reading, listed) {
  const before = readBack(listed.reading);
  const { side } = KINDS[kind];
  if (side === 'median') return reading > before * 1.1;
  const three = (3 / 1.96) * errorOf(before, listed.of);
  return side === 'least' ? reading < before - three : reading > before + three;
}

/** The cells that count as measured: every judged one, with enough histories or trials. */
export function notMeasured(readings) {
  const found = new Map(readings.map((one) => [one.cell, one]));
  return JUDGED.filter(({ cell, kind }) => {
    const one = found.get(cell);
    return !one || Number.isNaN(one.reading) || !(one.of >= KINDS[kind].least);
  }).map(({ cell }) => cell);
}
export const missesOf = (readings) => readings.filter((one) => one.judged && !one.met);

const tooSlow = (seconds) =>
  seconds > SECONDS_MOST ? [`it took ${seconds.toFixed(1)} s, more than ${SECONDS_MOST}`] : [];

/** What `--gate` refuses in KSI 2. */
export function gateProblems({ readings, seconds }) {
  return [
    ...notMeasured(readings).map((cell) => `not measured: ${cell}`),
    ...missesOf(readings).map(({ cell, reading }) => `missed: ${cell} (${written(reading)})`),
    ...tooSlow(seconds),
  ];
}

/** What `--gate-known` refuses: a miss is accepted when `listed` (misses.json) has it as it is. */
export function gateKnownProblems({ readings, seconds }, listed) {
  const problems = notMeasured(readings).map((cell) => `not measured: ${cell}`);
  const known = new Map(listed.map((one) => [one.cell, one]));
  if (known.size !== listed.length) problems.push('misses.json lists a cell twice');
  const found = new Map(readings.filter((one) => one.judged).map((one) => [one.cell, one]));
  for (const { cell, kind, reading } of missesOf(readings)) {
    const one = known.get(cell);
    if (!one) problems.push(`missed and not listed: ${cell} (${written(reading)})`);
    else if (isWorse(kind, reading, one)) {
      problems.push(`worse than listed: ${cell} (${written(reading)}, listed ${one.reading})`);
    }
  }
  for (const { cell, why } of listed) {
    const one = found.get(cell);
    if (!one) problems.push(`listed, but no cell that was judged: ${cell}`);
    else if (one.met) problems.push(`listed, but it now meets its target: ${cell}`);
    if (!why) problems.push(`listed without a reason: ${cell}`);
  }
  return [...problems, ...tooSlow(seconds)];
}

/** What a gate refuses in KSI 1. */
export function ksi1Problems({ sum, seconds, neverHappened }) {
  return [
    ...(sum.n < HISTORIES ? [`${sum.n} histories, fewer than ${HISTORIES}`] : []),
    ...(sum.broken > 0 ? [`${sum.broken} histories break a rule`] : []),
    ...neverHappened.map((what) => `never happened, so not tested: ${what}`),
    ...tooSlow(seconds),
  ];
}

const isPercent = (kind) => KINDS[kind].side !== 'median';
export const spoken = (kind, reading) =>
  isPercent(kind) ? `${reading.toFixed(1)} %` : `${written(reading)} min`;

/** The reading of KSI 2 for `autobuild/kpi.json`. */
export function ksi2Reading({ readings, seconds }) {
  const misses = missesOf(readings);
  const worst = Object.entries(KINDS).flatMap(([kind, { side, say }]) => {
    const own = misses.filter((one) => one.kind === kind);
    if (own.length === 0) return [];
    const sign = side === 'least' ? -1 : 1;
    const top = own.reduce((a, b) => (sign * b.reading > sign * a.reading ? b : a));
    return [`${say}: ${own.length} missed, worst ${spoken(kind, top.reading)} (${top.cell})`];
  });
  const judged = readings.filter((one) => one.judged).length;
  return {
    value: misses.length,
    target: TARGETS.KSI2,
    pass: misses.length === 0 && gateProblems({ readings, seconds }).length === 0,
    detail: [
      `${misses.length} cells missed of ${judged}`,
      ...worst,
      `${seconds.toFixed(1)} s`,
    ].join('; '),
  };
}

export function ksi1Reading({ sum, seconds, neverHappened }, found, faults) {
  return {
    value: sum.broken,
    target: TARGETS.KSI1,
    pass: ksi1Problems({ sum, seconds, neverHappened }).length === 0 && found === faults,
    detail: `${sum.broken} of ${sum.n} histories (${sum.events} events) break a rule; ${found} of ${faults} planted faults found; ${seconds.toFixed(1)} s`,
  };
}
