// The answers of the functions calculated another way than the spec's formulas (Q41.211, section 4 of
// the track's contract). It never imports `src`. Figures are exact fractions of `bigint`, where a
// number is read from its shortest decimal text; the Poisson sum adds the cells of `simple-statistics`.
// States and verdicts are worked out from the returned, rounded numbers, because those decide.
import { poissonDistribution } from 'simple-statistics';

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
const apart = (a: Exact, b: Exact): Exact => exact(size(compare(a, b)), a.d * b.d);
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
 * A threshold as `round6` gives it, in millionths. Within 10^-7 of a tie a calculation in doubles may
 * go either way, so both neighbours are given there.
 */
function thresholds(value: number): Exact[] {
  const millionths = times(read(value), MILLION);
  const below = floor(millionths);
  const rest = apart(millionths, exact(below));
  const half = exact(1n, 2n);
  if (isBelow(apart(rest, half), exact(1n, 10n ** 7n))) return [exact(below), exact(below + 1n)];
  return [exact(isBelow(rest, half) ? below : below + 1n)];
}

const millionths = (returned: number): Exact => times(read(returned), MILLION);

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

const totals: Check = (args, result) => {
  const [series, from, to] = args as [{ days: Row[] }, string, string];
  const wrong = shape(result, ['days', ...WHOLES, ...PARTS]);
  if (wrong.length > 0) return wrong;
  const got = result as Record<string, unknown>;
  const rows = series.days.filter(
    ({ day }) => dateNumber(day) >= dateNumber(from) && dateNumber(day) <= dateNumber(to),
  );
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

/** One check per function of the package, by its name. */
export const REFERENCE: Record<string, Check> = { totals, rates, smoothedRate, pacing, waste };
