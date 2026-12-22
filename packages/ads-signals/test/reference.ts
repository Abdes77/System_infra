// The answers of the functions calculated another way than the spec's formulas (Q41.211, section 4 of
// the track's contract). It never imports `src`. Figures are exact fractions of `bigint`, where a
// number is read from its shortest decimal text; the Poisson sum adds the cells of `simple-statistics`,
// and its `median` and `medianAbsoluteDeviation` stand behind `anomaly`. States and verdicts are worked
// out from the returned, rounded numbers, because those decide. A split is held against the promises
// of Q41.209, not worked out again.
import { median, medianAbsoluteDeviation, poissonDistribution } from 'simple-statistics';

/** The disagreements with `result`, empty when it is right; `null` when it was not checked. */
export type Check = (args: unknown[], result: unknown) => string[] | null;

// ---------- exact fractions ----------

/** n / d, without a common factor; d is above 0. */
interface Exact {
  readonly n: bigint;
  readonly d: bigint;
}

const size = (x: bigint): bigint => (x < 0n ? -x : x);

function exact(n: bigint, d = 1n): Exact {
  let a = size(n);
  let b = size(d);
  while (b !== 0n) [a, b] = [b, a % b];
  const common = d < 0n ? -a : a;
  return { n: n / common, d: d / common };
}

const DECIMAL = /^(-?\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/;

/** The number that the shortest decimal text of `x` names: 0.1 is 1/10. */
function read(x: number): Exact {
  const parts = DECIMAL.exec(String(x));
  if (!parts) throw new Error(`no finite number: ${x}`);
  const [, whole = '', part = '', power = '0'] = parts;
  const digits = BigInt(whole + part);
  const shift = Number(power) - part.length;
  return shift < 0 ? exact(digits, 10n ** BigInt(-shift)) : exact(digits * 10n ** BigInt(shift));
}

const ZERO = exact(0n);
const ONE = exact(1n);
const MILLION = exact(1_000_000n);

const add = (a: Exact, b: Exact): Exact => exact(a.n * b.d + b.n * a.d, a.d * b.d);
const times = (a: Exact, b: Exact): Exact => exact(a.n * b.n, a.d * b.d);
const over = (a: Exact, b: Exact): Exact => exact(a.n * b.d, a.d * b.n);
/** Below 0, 0 or above 0 as `a` is below, equal to or above `b`. */
const compare = (a: Exact, b: Exact): bigint => a.n * b.d - b.n * a.d;
const isBelow = (a: Exact, b: Exact): boolean => compare(a, b) < 0n;
const minus = (a: Exact, b: Exact): Exact => exact(compare(a, b), a.d * b.d);
const apart = (a: Exact, b: Exact): Exact => exact(size(compare(a, b)), a.d * b.d);
const square = (a: Exact): Exact => times(a, a);
const sumOf = (list: readonly Exact[]): Exact => list.reduce(add, ZERO);
/** The whole part of a fraction that is not below 0. */
const floor = (a: Exact): bigint => a.n / a.d;

/** The nearest double to a fraction of 0 or more, by its first 30 decimals. */
const toDouble = (a: Exact): number => Number(`${(a.n * 10n ** 30n) / a.d}e-30`);

// ---------- comparing with a returned value ----------

/** Half a unit of the 6th decimal, and a little for the last digits of a calculation in doubles. */
const HALF_UNIT = exact(5_000_001n, 10n ** 13n);
const RELATIVE = exact(1n, 10n ** 12n);
/** From 2^52 / 10^6 on a result is returned as it is, so it may have more than 6 decimals. */
const UNROUNDED_FROM = 4503599627;
/** From here on a quotient rounds to infinity as a double. */
const TOO_LARGE = exact(2n ** 1024n - 2n ** 970n);

/** Why `got` cannot be a returned figure at all: no finite number, `-0`, or not rounded. */
function badNumber(got: unknown): string | null {
  if (typeof got !== 'number' || !Number.isFinite(got)) return 'is no finite number';
  if (Object.is(got, -0)) return 'is -0';
  if (Math.abs(got) < UNROUNDED_FROM && times(read(got), MILLION).d !== 1n) return 'is not rounded';
  return null;
}

/** Disagreement of a returned number with its exact value. */
function figure(at: string, got: unknown, want: Exact, within: Exact = HALF_UNIT): string[] {
  const bad = badNumber(got);
  if (bad) return [`${at} ${bad}: ${String(got)}`];
  const relative = times(exact(size(want.n), want.d), RELATIVE);
  const most = isBelow(within, relative) ? relative : within;
  if (!isBelow(most, apart(read(got as number), want))) return [];
  return [`${at} is ${String(got)}, not ${toText(want)}`];
}

/** Disagreement of a returned whole number, which must be exact. */
function whole(at: string, got: unknown, want: bigint): string[] {
  const same = Number.isSafeInteger(got) && !Object.is(got, -0) && BigInt(got as number) === want;
  return same ? [] : [`${at} is ${String(got)}, not ${want}`];
}

/** 12 decimals of a fraction, for the messages. */
function toText(a: Exact): string {
  const digits = String((size(a.n) * 10n ** 12n) / a.d).padStart(13, '0');
  return `${a.n < 0n ? '-' : ''}${digits.slice(0, -12)}.${digits.slice(-12)}`;
}

/** Disagreement in shape: `result` must be an object with exactly these members. */
function shape(result: unknown, names: readonly string[]): string[] {
  if (typeof result !== 'object' || result === null) return ['the result is no object'];
  const have = Object.keys(result).sort().join(' ');
  const want = [...names].sort().join(' ');
  return have === want ? [] : [`the members are ${have}, not ${want}`];
}

/**
 * A number of 0 or more as `round6` gives it, in millionths. Within 10^-7 of a tie a calculation in
 * doubles may go either way, so both neighbours are given there.
 */
function rounded(value: Exact): Exact[] {
  const millionths = times(value, MILLION);
  const below = floor(millionths);
  const rest = apart(millionths, exact(below));
  const half = exact(1n, 2n);
  if (isBelow(apart(rest, half), exact(1n, 10n ** 7n))) return [exact(below), exact(below + 1n)];
  return [exact(isBelow(rest, half) ? below : below + 1n)];
}

/** The same for a threshold of `p`. */
const thresholds = (value: number): Exact[] => rounded(read(value));

const millionths = (returned: number): Exact => times(read(returned), MILLION);

/** Disagreement of a state, a verdict or a yes or no with every answer that is right. */
function word(at: string, got: unknown, wants: readonly unknown[]): string[] {
  return wants.includes(got) ? [] : [`${at} is ${String(got)}, not ${String(wants[0])}`];
}

/** Disagreement of a member that must be `null`. */
const absent = (at: string, got: unknown): string[] => word(at, got, [null]);

// ---------- totals, rates, smoothedRate ----------

interface Row {
  day: string;
  spendMinor: number;
  impressions: number;
  clicks: number;
  leads: number;
  customers: number;
  valueMinor: number;
}
const WHOLES = ['spendMinor', 'impressions', 'clicks', 'valueMinor'] as const;
const PARTS = ['leads', 'customers'] as const;

/** 2026-03-01 as 20260301. */
const dateNumber = (day: string): number => Number(day.replaceAll('-', ''));

/** The rows from `from` to `to`, both included. */
const between = (rows: readonly Row[], from: string, to: string): Row[] =>
  rows.filter(
    ({ day }) => dateNumber(day) >= dateNumber(from) && dateNumber(day) <= dateNumber(to),
  );

/** The day `count` days before `day`. */
const dayBefore = (day: string, count: number): string =>
  new Date(Date.parse(day) - count * 86400000).toISOString().slice(0, 10);

const totals: Check = (args, result) => {
  const [series, from, to] = args as [{ days: Row[] }, string, string];
  const wrong = shape(result, ['days', ...WHOLES, ...PARTS]);
  if (wrong.length > 0) return wrong;
  const got = result as Record<string, unknown>;
  const rows = between(series.days, from, to);
  return [
    ...whole('days', got.days, BigInt(rows.length)),
    ...WHOLES.flatMap((name) =>
      whole(
        name,
        got[name],
        rows.reduce((sum, row) => sum + BigInt(row[name]), 0n),
      ),
    ),
    ...PARTS.flatMap((name) =>
      figure(
        name,
        got[name],
        rows.reduce((sum, row) => add(sum, read(row[name])), ZERO),
      ),
    ),
  ];
};

/** Member of `Rates`: dividend and divisor. */
const RATES = {
  clickRate: ['clicks', 'impressions'],
  leadRate: ['leads', 'clicks'],
  customerRate: ['customers', 'leads'],
  costPerClick: ['spendMinor', 'clicks'],
  costPerLead: ['spendMinor', 'leads'],
  costPerCustomer: ['spendMinor', 'customers'],
  returnOnSpend: ['valueMinor', 'spendMinor'],
} as const;

const rates: Check = (args, result) => {
  const [t] = args as [Omit<Row, 'day'>];
  const wrong = shape(result, Object.keys(RATES));
  if (wrong.length > 0) return wrong;
  const got = result as Record<string, unknown>;
  return Object.entries(RATES).flatMap(([name, [dividend, divisor]]) => {
    const by = read(t[divisor]);
    const want = by.n === 0n ? null : over(read(t[dividend]), by);
    if (want && isBelow(want, TOO_LARGE)) return figure(name, got[name], want);
    return got[name] === null ? [] : [`${name} is ${String(got[name])}, not null`];
  });
};

const smoothedRate: Check = (args, result) => {
  const [hits, tries, priorRate, weight] = (args as number[]).slice(0, 4).map(read) as [
    Exact,
    Exact,
    Exact,
    Exact,
  ];
  const by = add(tries, weight);
  const want = by.n === 0n ? priorRate : over(add(hits, times(weight, priorRate)), by);
  if (!isBelow(want, TOO_LARGE)) return ['the quotient is not finite: refused at tries'];
  return figure('the result', result, want);
};

// ---------- pacing ----------

interface PacingInput {
  limitMinor: number;
  spentMinor: number;
  dayOfMonth: number;
  daysInMonth: number;
  currentDailyMinor: number;
}

function pacingStates(input: PacingInput, ratio: number, p: { under: number; over: number }) {
  if (input.limitMinor === 0) return [input.spentMinor === 0 ? 'on_course' : 'over'];
  const at = millionths(ratio);
  return thresholds(p.under).flatMap((low) =>
    thresholds(p.over).map((high) => {
      if (isBelow(at, low)) return 'under';
      return isBelow(high, at) ? 'over' : 'on_course';
    }),
  );
}

const pacing: Check = (args, result) => {
  const [input, p = { under: 0.85, over: 1.1 }] = args as [
    PacingInput,
    { under: number; over: number }?,
  ];
  const wrong = shape(result, [
    'expectedMinor',
    'ratio',
    'projectedMinor',
    'dailyToFinishMinor',
    'state',
  ]);
  if (wrong.length > 0) return wrong;
  const got = result as Record<string, unknown>;
  const limit = BigInt(input.limitMinor);
  const spent = BigInt(input.spentMinor);
  const day = BigInt(input.dayOfMonth);
  const days = BigInt(input.daysInMonth);
  const left = days - day;
  const toFinish = left === 0n || spent >= limit ? 0n : (limit - spent) / left;
  const faults = [
    ...figure('expectedMinor', got.expectedMinor, exact(limit * day, days)),
    ...(limit === 0n
      ? whole('ratio', got.ratio, spent + 1n)
      : figure('ratio', got.ratio, exact(spent * days, limit * day))),
    ...whole('projectedMinor', got.projectedMinor, spent + BigInt(input.currentDailyMinor) * left),
    ...whole('dailyToFinishMinor', got.dailyToFinishMinor, toFinish),
  ];
  if (badNumber(got.ratio)) return faults;
  const states = pacingStates(input, got.ratio as number, p);
  if (!states.includes(String(got.state))) {
    faults.push(`state is ${String(got.state)}, not ${states[0]}`);
  }
  return faults;
};

// ---------- waste ----------

/** The library's own error goes up to 1e-9, so its probability gets a little more room. */
const PROBABILITY = exact(501n, 10n ** 9n);
const TABLE_FROM = exact(1n, 10n);
const TABLE_TO = exact(100_000n);

let lastTable: { lambda: number; cells: number[] } | undefined;

/** The library's cells for `lambda`; the last table is kept, because calls repeat it. */
function table(lambda: number): number[] {
  if (lastTable?.lambda !== lambda) {
    const cells = poissonDistribution(lambda);
    if (!cells) throw new Error(`no Poisson table for ${lambda}`);
    lastTable = { lambda, cells };
  }
  return lastTable.cells;
}

/** P(Poisson(lambda) ≤ n) for a lambda below 0.1, up to the term where the rest is below 10^-20. */
function smallProbability(lambda: Exact, n: bigint): Exact {
  let all = ZERO;
  let low = ZERO;
  let term = ONE;
  // The terms fall by more than a factor of 10, so the rest is below twice the next term.
  for (let k = 0n; !isBelow(term, exact(1n, 2n * 10n ** 20n)); k += 1n) {
    all = add(all, term);
    if (k <= n) low = add(low, term);
    term = over(times(term, lambda), exact(k + 1n));
  }
  return over(low, all);
}

function probabilityFaults(got: unknown, lambda: Exact, n: bigint): string[] {
  if (isBelow(lambda, TABLE_FROM)) return figure('probability', got, smallProbability(lambda, n));
  const cells = table(toDouble(lambda));
  if (n < BigInt(cells.length)) {
    const sum = cells.slice(0, Number(n) + 1).reduce((a, b) => a + b, 0);
    return figure('probability', got, read(sum), PROBABILITY);
  }
  const bad = badNumber(got);
  if (bad) return [`probability ${bad}: ${String(got)}`];
  const inside = (got as number) >= 0.9999 && (got as number) <= 1;
  return inside ? [] : [`probability is ${String(got)}, not 0.9999 to 1`];
}

const waste: Check = (args, result) => {
  const [input, p = { alpha: 0.05, tolerance: 1.5, minSpendMinor: 2000 }] = args as [
    { spendMinor: number; leads: number; targetCostMinor: number },
    { alpha: number; tolerance: number; minSpendMinor: number }?,
  ];
  const wrong = shape(result, ['wasteful', 'probability', 'expected']);
  if (wrong.length > 0) return wrong;
  const got = result as Record<string, unknown>;
  const lambda = over(
    read(input.spendMinor),
    times(read(input.targetCostMinor), read(p.tolerance)),
  );
  const checked = !isBelow(TABLE_TO, lambda);
  const faults = [
    ...figure('expected', got.expected, lambda),
    ...(checked ? probabilityFaults(got.probability, lambda, floor(read(input.leads))) : []),
  ];
  if (badNumber(got.probability)) return faults.length > 0 ? faults : ['probability is no figure'];
  const at = millionths(got.probability as number);
  const answers = thresholds(p.alpha).map(
    (alpha) => input.spendMinor >= p.minSpendMinor && isBelow(at, alpha),
  );
  if (!answers.some((answer) => answer === got.wasteful)) {
    faults.push(`wasteful is ${String(got.wasteful)}, not ${String(answers[0])}`);
  }
  // Above the table only the probability is open; what is wrong beside it is still reported.
  return checked || faults.length > 0 ? faults : null;
};

// ---------- anomaly ----------

/** What a metric is made of: a figure, or a dividend and its divisor. */
const METRICS: Record<string, readonly [keyof Row, keyof Row] | readonly [keyof Row]> = {
  spend: ['spendMinor'],
  clicks: ['clicks'],
  leads: ['leads'],
  costPerClick: ['spendMinor', 'clicks'],
  clickRate: ['clicks', 'impressions'],
};

/** The value of each row that has one. */
function valuesOf(rows: readonly Row[], metric: string): number[] {
  const [figureName, divisor] = METRICS[metric] as [keyof Row, keyof Row | undefined];
  return rows
    .filter((row) => divisor === undefined || row[divisor] !== 0)
    .map((row) => Number(row[figureName]) / (divisor === undefined ? 1 : Number(row[divisor])));
}

/** The right scores: one, or more where a rounding tie decides which rule holds. */
function scores(x: number, points: number[], threshold: number): Exact[] {
  // Counted from the median as a double, then from what its rounding left out. Points near it lose no
  // digit that way; counted from the lowest point, one small value would round all the others.
  const middle = median(points);
  const beside = points.map((point) => point - middle);
  const mad = medianAbsoluteDeviation(beside);
  const away = read(x - middle - median(beside));
  return thresholds(mad).flatMap((roundedMad) => {
    if (roundedMad.n !== 0n) return [over(times(read(0.6745), away), read(mad))];
    return rounded(exact(size(away.n), away.d)).flatMap((distance) =>
      thresholds(middle / 2).map((half) => {
        if (!isBelow(half, distance)) return ZERO;
        return read(away.n < 0n ? -threshold : threshold);
      }),
    );
  });
}

const anomaly: Check = (args, result) => {
  const [series, metric, day, p = { window: 28, minPoints: 14, threshold: 3.5 }] = args as [
    { days: Row[] },
    string,
    string,
    { window: number; minPoints: number; threshold: number }?,
  ];
  const wrong = shape(result, ['state', 'score', 'median']);
  if (wrong.length > 0) return wrong;
  const got = result as Record<string, unknown>;
  const points = valuesOf(
    between(series.days, dayBefore(day, p.window), dayBefore(day, 1)),
    metric,
  );
  const [x] = valuesOf(between(series.days, day, day), metric);
  if (x === undefined || points.length < p.minPoints) {
    return [
      ...word('state', got.state, ['insufficient_data']),
      ...absent('score', got.score),
      ...absent('median', got.median),
    ];
  }
  const tries = scores(x, points, p.threshold).map((want) => figure('score', got.score, want));
  const faults = [
    ...figure('median', got.median, read(median(points))),
    ...(tries.some((found) => found.length === 0) ? [] : (tries[0] as string[])),
  ];
  if (badNumber(got.score)) return faults;
  const at = millionths(got.score as number);
  const states = thresholds(p.threshold).map((limit) => {
    if (!isBelow(at, limit)) return 'high';
    return isBelow(ZERO, add(at, limit)) ? 'normal' : 'low';
  });
  return [...faults, ...word('state', got.state, states)];
};

// ---------- fatigue, compareRates ----------

/** Tries and hits; the hits are cut to the tries. */
interface Share {
  readonly tries: Exact;
  readonly hits: Exact;
}

const shareOf = (tries: Exact, hits: Exact): Share => ({
  tries,
  hits: isBelow(tries, hits) ? tries : hits,
});

/** From here down a share is 0 as a double. */
const VANISHED = exact(1n, 2n ** 1075n);

/** Share b less share a, the square of its z, and the difference in parts of the common share. */
interface Step {
  readonly step: Exact;
  readonly zSquare: Exact;
  readonly difference: Exact;
  /** The part of z that is lost before any calculation: near 1, a double cannot hold the hits in parts. */
  readonly loss: Exact;
}

function twoShares(a: Share, b: Share): Step {
  const step = minus(over(b.hits, b.tries), over(a.hits, a.tries));
  const common = over(add(a.hits, b.hits), add(a.tries, b.tries));
  const isWhole = a.hits.d === 1n && b.hits.d === 1n;
  if (step.n === 0n) return { step, zSquare: ZERO, difference: ZERO, loss: ZERO };
  const spread = times(
    times(common, minus(ONE, common)),
    add(over(ONE, a.tries), over(ONE, b.tries)),
  );
  return {
    step,
    zSquare: over(square(step), spread),
    difference: isBelow(VANISHED, common) ? over(step, common) : ZERO,
    loss: isWhole ? ZERO : over(exact(1n, 2n ** 53n), minus(ONE, common)),
  };
}

/**
 * Whether a z with this square is `limit` or more in size, both rounded; `null` within one part in 10^6
 * of the square of the limit.
 */
function reaches(zSquare: Exact, limit: number): boolean | null {
  const limitSquare = square(read(limit));
  const near = times(limitSquare, exact(1n, 1_000_000n));
  if (!isBelow(near, apart(zSquare, limitSquare))) return null;
  // Rounded, z is the limit from half a millionth below it on.
  const answers = thresholds(limit).map(
    (at) => !isBelow(times(zSquare, square(MILLION)), square(minus(at, exact(1n, 2n)))),
  );
  return answers.every((answer) => answer === answers[0]) ? (answers[0] as boolean) : null;
}

interface FatigueParams {
  recent: number;
  before: number;
  drop: number;
  minImpressions: number;
  z: number;
}

const fatigue: Check = (args, result) => {
  const [series, today, p = { recent: 7, before: 21, drop: 0.3, minImpressions: 2000, z: 2.33 }] =
    args as [{ days: Row[] }, string, FatigueParams?];
  const wrong = shape(result, ['tired', 'recentRate', 'beforeRate']);
  if (wrong.length > 0) return wrong;
  const got = result as Record<string, unknown>;
  const windowOf = (first: number, last: number): Share => {
    const rows = between(series.days, dayBefore(today, first), dayBefore(today, last));
    const sum = (name: 'impressions' | 'clicks') => sumOf(rows.map((row) => read(row[name])));
    return shareOf(sum('impressions'), sum('clicks'));
  };
  const recent = windowOf(p.recent, 1);
  const before = windowOf(p.recent + p.before, p.recent + 1);
  const rate = (at: string, { tries, hits }: Share) =>
    tries.n === 0n ? absent(at, got[at]) : figure(at, got[at], over(hits, tries));
  const faults = [...rate('recentRate', recent), ...rate('beforeRate', before)];
  if (faults.length > 0) return faults;

  const least = read(p.minImpressions);
  if (isBelow(recent.tries, least) || isBelow(before.tries, least)) {
    return word('tired', got.tired, [false]);
  }
  const at = millionths(got.recentRate as number);
  const kept = times(minus(ONE, read(p.drop)), read(got.beforeRate as number));
  const dropped = rounded(kept).map((limit) => !isBelow(limit, at));
  const { step, zSquare } = twoShares(before, recent);
  if (step.n >= 0n || !dropped.includes(true)) return word('tired', got.tired, [false]);
  const isSure = reaches(zSquare, p.z);
  if (isSure === null) return null;
  return word('tired', got.tired, isSure ? dropped : [false]);
};

/** Disagreement of a returned z with the exact square of z and the sign of the step from a to b. */
function zFaults(got: unknown, { step, zSquare, loss }: Step): string[] {
  const bad = badNumber(got);
  if (bad) return [`z ${bad}: ${String(got)}`];
  const z = read(got as number);
  const long = exact(size(z.n), z.d);
  const relative = times(long, RELATIVE);
  const room = isBelow(HALF_UNIT, relative) ? relative : HALF_UNIT;
  // Only for hits in parts and a common share within about 0.0001 of 1 the loss is more than RELATIVE.
  const most = add(room, times(long, loss));
  const isShort = isBelow(square(add(long, most)), zSquare);
  const isLong = isBelow(most, long) && isBelow(zSquare, square(minus(long, most)));
  const isTurned = z.n !== 0n && z.n > 0n !== step.n > 0n;
  if (!isShort && !isLong && !isTurned) return [];
  return [`z is ${String(got)}, its square is ${toText(zSquare)}, b less a is ${toText(step)}`];
}

interface CompareParams {
  minTries: number;
  minHits: number;
  minDays: number;
  maxDays: number;
  z: number;
  sameWithin: number;
}

/** The verdicts that agree with the returned z and difference, once there is enough to judge. */
function verdicts(z: number, difference: number, days: number, p: CompareParams): string[] {
  const at = millionths(z);
  const apartBy = millionths(Math.abs(difference));
  return thresholds(p.z).flatMap((limit) =>
    thresholds(p.sameWithin).map((same) => {
      if (!isBelow(at, limit)) return 'b_better';
      if (!isBelow(ZERO, add(at, limit))) return 'a_better';
      if (days < p.maxDays) return 'insufficient_data';
      return isBelow(apartBy, same) ? 'no_difference' : 'inconclusive';
    }),
  );
}

const compareRates: Check = (args, result) => {
  const [
    first,
    second,
    days,
    p = { minTries: 200, minHits: 20, minDays: 7, maxDays: 28, z: 2.81, sameWithin: 0.1 },
  ] = args as [
    { tries: number; hits: number },
    { tries: number; hits: number },
    number,
    CompareParams?,
  ];
  const wrong = shape(result, ['verdict', 'z', 'difference']);
  if (wrong.length > 0) return wrong;
  const got = result as Record<string, unknown>;
  const a = shareOf(read(first.tries), read(first.hits));
  const b = shareOf(read(second.tries), read(second.hits));
  const minHits = millionths(p.minHits);
  const enough = rounded(add(a.hits, b.hits)).map(
    (hits) =>
      Math.min(first.tries, second.tries) >= p.minTries &&
      days >= p.minDays &&
      !isBelow(hits, minHits),
  );
  const tooFew = [
    ...word('verdict', got.verdict, ['insufficient_data']),
    ...absent('z', got.z),
    ...absent('difference', got.difference),
  ];
  if (!enough.includes(true)) return tooFew;
  if (enough.includes(false) && tooFew.length === 0) return [];

  const exactly = twoShares(a, b);
  const faults = [
    ...zFaults(got.z, exactly),
    ...figure('difference', got.difference, exactly.difference),
  ];
  if (badNumber(got.z) || badNumber(got.difference)) return faults;
  const right = verdicts(got.z as number, got.difference as number, days, p);
  return [...faults, ...word('verdict', got.verdict, right)];
};

// ---------- splitBudget ----------

interface Item {
  id: string;
  dailyMinor: number;
  minMinor: number;
  maxMinor: number;
  locked: boolean;
  clicks: number;
  leads: number;
  customers: number;
  spendMinor: number;
}
interface SplitParams {
  maxShift: number;
  customerWeight: number;
  weight: number;
  floor: number;
}
/** A bound in whole units. The two differ only where the last digit of a double decides. */
interface Bound {
  readonly least: bigint;
  readonly most: bigint;
}
interface Part {
  readonly item: Item;
  readonly amount: bigint;
  readonly lo: Bound;
  readonly hi: Bound;
}

/** The shares are worked out for this many items, and amounts held against them up to this size. */
const MOST_SHARES = 4;
const MOST_AMOUNT = 1_000_000n;

const lower = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const higher = (a: bigint, b: bigint): bigint => (a > b ? a : b);
const addUp = (list: readonly bigint[]): bigint => list.reduce((sum, x) => sum + x, 0n);
const only = (value: bigint): Bound => ({ least: value, most: value });

/** The next whole number for a fraction of 0 or more. */
const ceiling = (x: Exact): bigint => (x.n + x.d - 1n) / x.d;

/** Step 4: `dailyMinor × factor`, rounded and made whole by `toWhole`, brought inside min to max. */
function boundOf(item: Item, factor: Exact, toWhole: (x: Exact) => bigint): Bound {
  const middle = times(read(item.dailyMinor), factor);
  // More than the error of the two operations in doubles.
  const slack = over(read(item.dailyMinor), exact(2n ** 51n));
  const wholes = [minus(middle, slack), add(middle, slack)]
    .map((x) => (x.n < 0n ? ZERO : x))
    .flatMap((x) => {
      const steps = rounded(x).map((at) => over(at, MILLION));
      return isBelow(x, exact(BigInt(UNROUNDED_FROM))) ? steps : [...steps, x];
    })
    .map(toWhole)
    .map((x) => lower(higher(x, BigInt(item.minMinor)), BigInt(item.maxMinor)));
  return { least: wholes.reduce(lower), most: wholes.reduce(higher) };
}

/** Step 2: the score of each item. */
function splitScores(items: readonly Item[], p: SplitParams): Exact[] {
  const hits = (item: Item) =>
    add(read(item.leads), times(read(p.customerWeight), read(item.customers)));
  const known = items.filter((item) => item.spendMinor > 0);
  const clicks = sumOf(known.map((item) => read(item.clicks)));
  const prior = clicks.n === 0n ? ZERO : over(sumOf(known.map(hits)), clicks);
  const weight = read(p.weight);
  const score = (item: Item): Exact => {
    if (item.clicks === 0) return ZERO;
    const rate = over(add(hits(item), times(weight, prior)), add(read(item.clicks), weight));
    return over(times(rate, read(item.clicks)), read(item.spendMinor));
  };
  const mean =
    known.length === 0 ? ZERO : over(sumOf(known.map(score)), exact(BigInt(known.length)));
  return items.map((item) => (item.spendMinor > 0 ? score(item) : mean));
}

/**
 * Step 3 without its loop: a share is the larger of the floor and k × score, with the one k that makes
 * the sum 1. The k is tried for the best item alone, the best two, and so on up to all.
 */
function sharesOf(items: readonly Item[], p: SplitParams): Exact[] {
  const each = exact(1n, BigInt(items.length));
  const list = splitScores(items, p);
  if (sumOf(list).n === 0n) {
    const daily = sumOf(items.map((item) => read(item.dailyMinor)));
    return items.map((item) => (daily.n === 0n ? each : over(read(item.dailyMinor), daily)));
  }
  const least = isBelow(read(p.floor), each) ? read(p.floor) : each;
  const best = list.toSorted((a, b) => Number(isBelow(a, b)) - Number(isBelow(b, a)));
  const factors = best.map((_, i) => {
    const atFloor = times(least, exact(BigInt(best.length - i - 1)));
    return over(minus(ONE, atFloor), sumOf(best.slice(0, i + 1)));
  });
  const factor = factors.findLast((k, i) => !isBelow(times(k, best[i] as Exact), least)) ?? ZERO;
  return list.map((score) => {
    const share = times(factor, score);
    return isBelow(share, least) ? least : share;
  });
}

/** One unit, and a little for the rounding of step 7. */
const UNIT = exact(1_000_001n, 1_000_000n);

/**
 * Whether one factor f makes every amount f × share to within a unit, where an amount at its lower bound
 * may be more than that and one at its upper bound less. Items without a share get more than their
 * lower bound only when all others are at their upper one, and then even parts.
 */
function isProportional(parts: readonly Part[], shares: readonly Exact[]): boolean {
  const isAtLo = ({ amount, lo }: Part) => amount <= lo.most;
  const isAtHi = ({ amount, hi }: Part) => amount >= hi.least;
  const pairs = parts.map((part, i) => ({ part, share: shares[i] as Exact }));
  const sharing = pairs.filter(({ share }) => share.n !== 0n);
  const from = sharing
    .filter(({ part }) => !isAtLo(part))
    .map(({ part, share }) => over(minus(exact(part.amount), UNIT), share));
  const to = sharing
    .filter(({ part }) => !isAtHi(part))
    .map(({ part, share }) => over(add(exact(part.amount), UNIT), share));
  if (from.some((low) => to.some((high) => isBelow(high, low)))) return false;
  const others = pairs.filter(({ share }) => share.n === 0n).map(({ part }) => part);
  if (others.every(isAtLo)) return true;
  const areFull = sharing.every(({ part }) => isAtHi(part));
  return (
    areFull &&
    isProportional(
      others,
      others.map(() => ONE),
    )
  );
}

/** Step 5: the items left out must have the smallest shares, and none is left out without need. */
function leftOutFaults(parts: readonly Part[], shares: readonly Exact[], pool: bigint): string[] {
  const pairs = parts
    .map((part, i) => ({ ...part, share: shares[i] as Exact }))
    .filter(({ item }) => item.minMinor > 0);
  const out = pairs.filter(({ amount }) => amount === 0n);
  const kept = pairs.filter(({ amount }) => amount > 0n);
  // Shares this close may change places in doubles.
  const almost = exact(999_999_999n, 1_000_000_000n);
  const figures = ({ item }: Part) =>
    [item.dailyMinor, item.clicks, item.leads, item.customers, item.spendMinor].join();
  const faults = out.flatMap((gone) =>
    kept
      .filter((other) =>
        figures(gone) === figures(other)
          ? gone.item.id < other.item.id
          : isBelow(other.share, times(gone.share, almost)),
      )
      .map((other) => `${gone.item.id} is left out before ${other.item.id}`),
  );
  const need = addUp(kept.map(({ item }) => BigInt(item.minMinor)));
  const isLast = (gone: { share: Exact }) =>
    out.every((other) => !isBelow(gone.share, times(other.share, almost)));
  const last = out.filter(isLast);
  if (last.length > 0 && last.every(({ item }) => need + BigInt(item.minMinor) <= pool)) {
    faults.push('there is room for an item that is left out');
  }
  return faults;
}

function unlockedFaults(
  items: readonly Item[],
  got: Map<string, bigint>,
  pool: bigint,
  p: SplitParams,
) {
  const step4 = items.map((item): Part => {
    const shift = read(p.maxShift);
    const lo = boundOf(item, minus(ONE, shift), ceiling);
    const hi = boundOf(item, add(ONE, shift), floor);
    return { item, amount: got.get(item.id) as bigint, lo, hi };
  });
  const isEnough = addUp(step4.map(({ lo }) => lo.most)) <= pool;
  const isShort = addUp(step4.map(({ lo }) => lo.least)) > pool;
  const parts = isEnough
    ? step4
    : step4.map((part): Part => ({ ...part, lo: only(BigInt(part.item.minMinor)) }));
  const isOut = ({ item, amount }: Part) => !isEnough && amount === 0n && item.minMinor > 0;
  const faults = parts
    .filter((part) => !isOut(part) && (part.amount < part.lo.least || part.amount > part.hi.most))
    .map(({ item, amount, lo, hi }) => `${item.id} is ${amount}, not ${lo.least} to ${hi.most}`);

  const inside = parts.filter((part) => !isOut(part));
  const sum = addUp(inside.map(({ amount }) => amount));
  const least = lower(pool, addUp(inside.map(({ hi }) => hi.least)));
  const most = lower(pool, addUp(inside.map(({ hi }) => hi.most)));
  if (sum < least || sum > most) faults.push(`the unlocked items add up to ${sum}, not ${most}`);

  if (items.length > MOST_SHARES || isEnough === isShort) return faults;
  const shares = sharesOf(items, p);
  if (isShort) faults.push(...leftOutFaults(parts, shares, pool));
  const insideShares = shares.filter((_, i) => !isOut(parts[i] as Part));
  const areSmall = inside.every(({ amount }) => amount <= MOST_AMOUNT);
  if (areSmall && !isProportional(inside, insideShares)) {
    faults.push('the amounts are not in proportion to the shares');
  }
  return faults;
}

const splitBudget: Check = (args, result) => {
  const [items, totalMinor, p = { maxShift: 0.2, customerWeight: 5, weight: 50, floor: 0.05 }] =
    args as [Item[], number, SplitParams?];
  if (!Array.isArray(result)) return ['the result is no array'];
  const wrong = result.flatMap((entry) => shape(entry, ['id', 'dailyMinor']));
  if (wrong.length > 0) return wrong;
  const entries = result as { id: unknown; dailyMinor: unknown }[];
  // Without a comparison function `sort` compares texts by code units.
  const ids = items.map(({ id }) => id).sort();
  if (JSON.stringify(entries.map(({ id }) => id)) !== JSON.stringify(ids)) {
    return ['the ids are not those of the items, in order'];
  }
  const amounts = entries.flatMap(({ id, dailyMinor }) =>
    Number.isSafeInteger(dailyMinor) && !Object.is(dailyMinor, -0) && Number(dailyMinor) >= 0
      ? []
      : [`${String(id)} is ${String(dailyMinor)}, no amount`],
  );
  if (amounts.length > 0) return amounts;
  const got = new Map(
    entries.map((entry) => [String(entry.id), BigInt(entry.dailyMinor as number)]),
  );
  const locked = items.filter((item) => item.locked);
  const pool = BigInt(totalMinor) - addUp(locked.map((item) => BigInt(item.dailyMinor)));
  if (pool < 0n) return ['the locked items pass the total: refused at totalMinor'];
  return [
    ...locked.flatMap((item) => whole(item.id, Number(got.get(item.id)), BigInt(item.dailyMinor))),
    ...unlockedFaults(
      items.filter((item) => !item.locked),
      got,
      pool,
      p,
    ),
  ];
};

/** One check per function of the package, by its name. */
export const REFERENCE: Record<string, Check> = {
  totals,
  rates,
  smoothedRate,
  pacing,
  waste,
  anomaly,
  fatigue,
  compareRates,
  splitBudget,
};
