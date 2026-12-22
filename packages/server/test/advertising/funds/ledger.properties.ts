/**
 * The rules of the advertising ledger as properties over generated histories (`fast-check`): one
 * for each rule 1 to 7 of Q41.503, one for each sentence of Q41.505, and two for the booking. The
 * expected figures are added up here from the rows, never asked of the implementation.
 *
 * Every property counts the moments its rule is about and fails when the histories had too few of
 * them, so none can pass by never meeting its rule. The seed is fixed; a failure names
 * it with the path and the counterexample.
 */
import { deepStrictEqual, ok } from 'node:assert/strict';
import * as fc from 'fast-check';
import type {
  LedgerApi,
  LedgerEntry,
  LedgerKind,
  Parts,
  SpendInput,
} from '../../../src/advertising/funds/types.ts';
import { book, type Expectation, refusal, settle, spendStateOf } from './ledger.cases.ts';

export const SEED = 41_503;

// ---- Histories ----

type Triple = readonly [media: number, fee: number, tax: number];
type Outside = 'refunded' | 'disputed';

/** One thing that happens. Sizes are shares in percent, so that it always fits its charge. */
export type Happening =
  | { what: 'pay'; amount: Triple }
  | { what: 'take' | 'give back'; kind: Outside; charge: number; share: Triple }
  | { what: 'settle'; account: number; day: number; total: number }
  | { what: 'adjust'; media: number };

const cents = fc.oneof(
  { weight: 8, arbitrary: fc.integer({ min: 0, max: 1_000 }) },
  { weight: 1, arbitrary: fc.integer({ min: 0, max: 1_000_000_000_000 }) },
);
const percent = fc.oneof(
  { weight: 1, arbitrary: fc.constantFrom(0, 100) },
  { weight: 2, arbitrary: fc.integer({ min: 1, max: 99 }) },
);
const pick = fc.nat({ max: 5 });
const outside = fc.constantFrom<Outside>('refunded', 'disputed');
const pay = fc.record({
  what: fc.constant('pay' as const),
  amount: fc.tuple(
    cents.map((n) => n + 1),
    cents,
    cents,
  ),
});
const move = fc.record({
  what: fc.constantFrom('take' as const, 'give back' as const),
  kind: outside,
  charge: pick,
  share: fc.tuple(percent, percent, percent),
});
const settled = fc.record({
  what: fc.constant('settle' as const),
  account: fc.nat({ max: 1 }),
  day: fc.nat({ max: 1 }),
  total: fc.oneof(
    { weight: 1, arbitrary: fc.constant(0) },
    { weight: 5, arbitrary: fc.integer({ min: 0, max: 2_500 }) },
  ),
});
const adjusted = fc.record({
  what: fc.constant('adjust' as const),
  media: fc.integer({ min: -500, max: 500 }).filter((n) => n !== 0),
});

/** Any history of up to 15 happenings; it begins with a payment. */
export const histories: fc.Arbitrary<Happening[]> = fc
  .tuple(
    pay,
    fc.array(
      fc.oneof(
        { weight: 2, arbitrary: pay },
        { weight: 5, arbitrary: move },
        { weight: 5, arbitrary: settled },
        { weight: 1, arbitrary: adjusted },
      ),
      { maxLength: 14 },
    ),
  )
  .map(([first, rest]) => [first, ...rest]);

// ---- Adding up ----

const PARTS = ['mediaMinor', 'feeMinor', 'taxMinor'] as const;
const partsOf = ([mediaMinor, feeMinor, taxMinor]: Triple): Parts => ({
  mediaMinor,
  feeMinor,
  taxMinor,
});
const eachPart = (of: (part: keyof Parts, at: 0 | 1 | 2) => number): Parts =>
  partsOf([of('mediaMinor', 0), of('feeMinor', 1), of('taxMinor', 2)]);

function sum(rows: readonly LedgerEntry[], part: keyof Parts, ...kinds: LedgerKind[]): number {
  return rows
    .filter((row) => kinds.length === 0 || kinds.includes(row.kind))
    .reduce((all, row) => all + row[part], 0);
}
const left = (rows: readonly LedgerEntry[]) => sum(rows, 'mediaMinor');
const absorbed = (rows: readonly LedgerEntry[]) => sum(rows, 'mediaMinor', 'absorbed');
const ofCharge = (rows: readonly LedgerEntry[], chargeId: string | null) =>
  rows.filter((row) => row.chargeId === chargeId);
/** What a loss may still take of a charge. */
const restOf = (rows: readonly LedgerEntry[], chargeId: string | null) =>
  eachPart((part) => sum(ofCharge(rows, chargeId), part, 'received', 'refunded', 'disputed'));
/** What a gain may still bring back to it. */
const takenOf = (rows: readonly LedgerEntry[], chargeId: string | null, kind: Outside) =>
  eachPart((part) => 0 - sum(ofCharge(rows, chargeId), part, kind));

// ---- Entries ----

const NAMES = { currency: 'EUR', accountId: null, day: null, chargeId: null, note: null };
const NOTHING: Parts = { mediaMinor: 0, feeMinor: 0, taxMinor: 0 };

const payment = (chargeId: string, amount: Triple): LedgerEntry => ({
  ...NAMES,
  ...partsOf(amount),
  kind: 'received',
  sourceKey: `paid:in_${chargeId}`,
  chargeId,
});
const adjustment = (key: string, mediaMinor: number): LedgerEntry => ({
  ...NAMES,
  ...NOTHING,
  kind: 'adjusted',
  sourceKey: `adjust:${key}`,
  mediaMinor,
});
const SOURCES = {
  refunded: { loss: 'refund', gain: 'refund_failed' },
  disputed: { loss: 'dispute', gain: 'dispute_won' },
} as const;
/** A loss of a charge (`sign` -1) or money that comes back to it (1). */
function movement(
  kind: Outside,
  sign: 1 | -1,
  chargeId: string,
  key: string | number,
  size: Parts,
): LedgerEntry {
  const source = SOURCES[kind][sign === 1 ? 'gain' : 'loss'];
  const amount = eachPart((part) => sign * size[part] + 0);
  return { ...NAMES, ...amount, kind, sourceKey: `${source}:${chargeId}:${key}`, chargeId };
}
const settlement = (account: number, day: number, spendMinor: number): SpendInput => ({
  accountId: `a${account}`,
  day: `2026-12-0${day + 1}`,
  spendMinor,
  currency: 'EUR',
});
const absorbedRow = (of: LedgerEntry, mediaMinor: number): LedgerEntry => ({
  ...of,
  ...NOTHING,
  kind: 'absorbed',
  sourceKey: `absorbed:${of.sourceKey}`,
  mediaMinor,
  note: null,
});

// ---- Playing a history ----

interface Moment {
  entry: LedgerEntry;
  before: readonly LedgerEntry[];
  written: LedgerEntry[];
  after: readonly LedgerEntry[];
}

const chargesOf = (rows: readonly LedgerEntry[]) =>
  rows.flatMap((row) => (row.kind === 'received' && row.chargeId ? [row.chargeId] : []));

/** The entry a happening makes at this point; null when there is nothing to book. */
function entryOf(
  api: LedgerApi,
  rows: readonly LedgerEntry[],
  it: Happening,
  at: number,
): LedgerEntry | null {
  if (it.what === 'pay') return payment(`c${at}`, it.amount);
  if (it.what === 'settle') {
    const input = settlement(it.account, it.day, it.total);
    return api.planSpend(spendStateOf(rows, input), input);
  }
  if (it.what === 'adjust') {
    const media = Math.max(it.media, -left(rows));
    return media === 0 ? null : adjustment(`q${at}`, media);
  }
  const charges = chargesOf(rows);
  const chargeId = charges[it.charge % charges.length] as string;
  const limit = it.what === 'take' ? restOf(rows, chargeId) : takenOf(rows, chargeId, it.kind);
  const size = eachPart((part, i) => Math.floor((Math.max(0, limit[part]) * it.share[i]) / 100));
  if (PARTS.every((part) => size[part] === 0)) return null;
  return movement(it.kind, it.what === 'take' ? -1 : 1, chargeId, at, size);
}

/** Books a history. Every entry of it is valid, so a refusal is an error of the ledger. */
export function play(api: LedgerApi, history: readonly Happening[]): Moment[] {
  let rows: readonly LedgerEntry[] = [];
  const moments: Moment[] = [];
  history.forEach((it, at) => {
    const entry = entryOf(api, rows, it, at);
    if (entry === null) return;
    const before = rows;
    const written = book(api, before, entry);
    rows = [...before, ...written];
    moments.push({ entry, before, written, after: rows });
  });
  return moments;
}
const lastRows = (moments: readonly Moment[]) => moments.at(-1)?.after ?? [];
const count = <T>(all: readonly T[], test: (one: T) => boolean) => all.filter(test).length;

// ---- Rule 7: histories whose order can be changed ----

interface Sources {
  charges: { amount: Triple; moves: { gain: boolean; kind: Outside; share: Triple }[] }[];
  days: number[][];
  adjustments: number[];
  spare: number;
  orders: [number[], number[]];
}
const orders = fc.array(fc.nat({ max: 1_000 }), { minLength: 40, maxLength: 40 });
const sources: fc.Arbitrary<Sources> = fc.record({
  charges: fc.array(
    fc.record({
      amount: pay.map((it) => it.amount),
      moves: fc.array(
        fc.record({
          gain: fc.boolean(),
          kind: outside,
          share: fc.tuple(percent, percent, percent),
        }),
        { maxLength: 4 },
      ),
    }),
    { minLength: 1, maxLength: 3 },
  ),
  days: fc.array(fc.array(cents, { minLength: 1, maxLength: 4 }), { minLength: 1, maxLength: 3 }),
  adjustments: fc.array(
    adjusted.map((it) => it.media),
    { maxLength: 3 },
  ),
  spare: fc.constantFrom(0, 0, 1, 500),
  orders: fc.tuple(orders, orders),
});

/**
 * Rule 7 holds only while no moment needs an `absorbed` row, and these histories have none in any
 * order. The money that comes first covers the highest total of every day and every adjustment
 * down, and a charge never gives back more than it brought. With `spare` 0 it covers them just so.
 * Rows of one source keep their order: a payment comes before its refund, a day's first total
 * before its correction.
 */
function playInOrder(api: LedgerApi, from: Sources, order: readonly number[]): Moment[] {
  type Next = (rows: readonly LedgerEntry[]) => LedgerEntry | null;
  const queues: Next[][] = [
    ...from.charges.map(({ amount, moves }, c): Next[] => [
      () => payment(`c${c}`, amount),
      ...moves.map(({ gain, kind, share }, n): Next => {
        return (rows) => {
          const limit = gain ? takenOf(rows, `c${c}`, kind) : restOf(rows, `c${c}`);
          const size = eachPart((part, i) => Math.floor((limit[part] * share[i]) / 100));
          if (PARTS.every((part) => size[part] === 0)) return null;
          return movement(kind, gain ? 1 : -1, `c${c}`, n, size);
        };
      }),
    ]),
    ...from.days.map((totals, d) =>
      totals.map((total): Next => {
        const input = settlement(0, d, total);
        return (rows) => api.planSpend(spendStateOf(rows, input), input);
      }),
    ),
    ...from.adjustments.map((media, q): Next[] => [() => adjustment(`q${q}`, media)]),
  ];
  const highest = from.days.reduce((all, totals) => all + Math.max(...totals), 0);
  const down = from.adjustments.reduce((all, media) => all + Math.max(0, -media), 0);
  const first = highest + down + from.spare;
  const moments: Moment[] = [];
  let rows: readonly LedgerEntry[] = [];
  const write = (entry: LedgerEntry | null) => {
    if (entry === null) return;
    const before = rows;
    const written = book(api, before, entry);
    rows = [...before, ...written];
    moments.push({ entry, before, written, after: rows });
  };
  if (first > 0) write(payment('first', [first, 0, 0]));
  for (let step = 0; queues.some((queue) => queue.length > 0); step++) {
    const open = queues.filter((queue) => queue.length > 0);
    const next = open[(order[step % order.length] as number) % open.length]?.shift();
    if (next) write(next(rows));
  }
  return moments;
}

// ---- Settled totals, one after the other ----

interface Settlement {
  input: SpendInput;
  /** How many rows the day has, and the total last given for it. */
  rows: number;
  last: number;
  before: readonly LedgerEntry[];
  written: LedgerEntry[];
}
const settlements = fc.record({
  money: cents,
  totals: fc.array(settled, { minLength: 1, maxLength: 12 }),
});

/** Settles the totals and keeps its own account of each day. */
function settleAll(api: LedgerApi, given: { money: number; totals: SettledTotal[] }): Settlement[] {
  const days = new Map<string, { rows: number; last: number }>();
  let rows: readonly LedgerEntry[] = book(api, [], payment('c0', [given.money + 1, 0, 0]));
  return given.totals.map(({ account, day, total }) => {
    const input = settlement(account, day, total);
    const known = days.get(`${account}:${day}`) ?? { rows: 0, last: 0 };
    const before = rows;
    const written = settle(api, before, input);
    rows = [...before, ...written];
    const changes = known.rows === 0 || known.last !== total;
    days.set(`${account}:${day}`, { rows: known.rows + (changes ? 1 : 0), last: total });
    return { input, ...known, before, written };
  });
}
type SettledTotal = { account: number; day: number; total: number };
const spendRow = (kind: 'spent' | 'corrected', { input, rows }: Settlement, media: number) => ({
  ...NAMES,
  ...NOTHING,
  kind,
  sourceKey: `spent:${input.accountId}:${input.day}:${rows + 1}`,
  mediaMinor: media,
  accountId: input.accountId,
  day: input.day,
});

// ---- The properties ----

/**
 * Runs a property to its end before it returns. `fc.assert` of version 5 answers a promise, and a
 * `run()` that nobody awaits would pass whatever the ledger does. The property itself is
 * synchronous, so its result is there when `fc.assert` returns; when it is not, this throws.
 */
function runNow<T>(name: string, rule: fc.Property<T>, runs: number): void {
  let result: fc.RunDetails<T> | undefined;
  const keep: fc.Plugin<T> = () => ({
    onAllRunsComplete: (details) => {
      result = details;
    },
  });
  const only = { plugins: [keep], noDefaultPlugins: true, noGlobalPlugins: true };
  void fc.assert(rule, { seed: SEED, numRuns: runs, ...only });
  if (result === undefined) throw new Error(`${name}: the property did not run to its end`);
  if (!result.failed) return;
  const where = `seed ${result.seed}, path "${result.counterexamplePath}"`;
  const example = fc.stringify(result.counterexample);
  throw new Error(`${name}: failed after ${result.numRuns} histories (${where}) with ${example}`, {
    cause: result.errorInstance,
  });
}

export function ledgerProperties(api: LedgerApi, runs: number): Expectation[] {
  const properties: Expectation[] = [];
  /** `check` throws when the rule is broken and returns how many moments the rule was about. */
  const property = <T>(name: string, from: fc.Arbitrary<T>, check: (value: T) => number) => {
    const run = () => {
      let met = 0;
      const rule = fc.property(from, (value) => {
        met += check(value);
      });
      runNow(name, rule, runs);
      ok(met >= runs / 5, `${name}: only ${met} moments in ${runs} histories (seed ${SEED})`);
    };
    properties.push({ name, run });
  };

  property('Q41.503 rule 1: left is received less spent and never below 0', histories, (it) => {
    const moments = play(api, it);
    for (const { after } of moments) {
      const view = api.ledgerView(after);
      const spentMinor = 0 - sum(after, 'mediaMinor', 'spent', 'corrected');
      const into = ['received', 'adjusted', 'absorbed', 'refunded', 'disputed'] as const;
      deepStrictEqual(view, {
        receivedMinor: sum(after, 'mediaMinor', ...into),
        spentMinor,
        leftMinor: left(after),
        absorbedMinor: absorbed(after),
        feeMinor: sum(after, 'feeMinor'),
        taxMinor: sum(after, 'taxMinor'),
        currency: 'EUR',
      });
      deepStrictEqual(view.leftMinor, view.receivedMinor - view.spentMinor);
      ok(view.leftMinor >= 0, `left is ${view.leftMinor}`);
      ok(view.absorbedMinor >= 0, `absorbed is ${view.absorbedMinor}`);
    }
    return count(moments, ({ after }) => absorbed(after) > 0);
  });

  property('Q41.503 rule 2: a loss below 0 is absorbed, only the difference', histories, (it) => {
    const losses = play(api, it).filter(
      ({ entry }) => entry.kind !== 'adjusted' && entry.mediaMinor < 0,
    );
    const missing = ({ before, entry }: Moment) => -(left(before) + entry.mediaMinor);
    for (const loss of losses) {
      const short = missing(loss);
      const { entry, written } = loss;
      deepStrictEqual(written, short > 0 ? [entry, absorbedRow(entry, short)] : [entry]);
    }
    return count(losses, (loss) => missing(loss) > 0);
  });

  // Two of three histories end with a day that is settled high and then lower.
  const corrections = fc.option(fc.tuple(cents, cents), { freq: 3 });
  const returns = fc.tuple(histories, corrections).map(([it, last]) => {
    if (last === null) return it;
    const [low, more] = last;
    const day = { what: 'settle', account: 1, day: 2 } as const;
    return [...it, { ...day, total: low + more + 5_000 }, { ...day, total: low }];
  });
  property('Q41.503 rule 3: money that comes back first pays the hole', returns, (it) => {
    const gains = play(api, it).filter(
      ({ entry }) => entry.kind !== 'received' && entry.kind !== 'adjusted' && entry.mediaMinor > 0,
    );
    for (const { entry, before, written } of gains) {
      const back = Math.min(absorbed(before), entry.mediaMinor);
      deepStrictEqual(written, back > 0 ? [entry, absorbedRow(entry, -back)] : [entry]);
    }
    return count(gains, ({ before }) => absorbed(before) > 0);
  });

  property('Q41.503 rule 4: a payment or adjustment pays no hole', histories, (it) => {
    // One more of each at the end, so that every history with a hole meets the rule.
    const rows = lastRows(play(api, it));
    for (const entry of [payment('new', [700, 70, 7]), adjustment('new', 700)]) {
      deepStrictEqual(book(api, rows, entry), [entry]);
    }
    const inside = play(api, it).filter(({ entry }) =>
      ['received', 'adjusted'].includes(entry.kind),
    );
    for (const { entry, written } of inside) deepStrictEqual(written, [entry]);
    return absorbed(rows) > 0 ? 1 : 0;
  });

  // Each part tries 0 to 130 % of what it may be, and a cent or two more.
  const tries = fc.array(
    fc.record({
      sign: fc.constantFrom<1 | -1>(1, -1),
      kind: outside,
      charge: pick,
      percents: fc.tuple(...([0, 1, 2] as const).map(() => fc.constantFrom(0, 50, 100, 130))),
      more: fc.tuple(...([0, 1, 2] as const).map(() => fc.constantFrom(0, 0, 0, 0, 0, 1, 2))),
    }),
    { minLength: 4, maxLength: 8 },
  );
  property(
    'Q41.503 rule 5: a charge never loses more than it received, nor gets back more than it lost',
    fc.tuple(histories, tries),
    ([it, attempts]) => {
      let rows = lastRows(play(api, it));
      let refused = 0;
      attempts.forEach(({ sign, kind, charge, percents, more }, at) => {
        const charges = chargesOf(rows);
        const chargeId = charges[charge % charges.length] as string;
        const limit = sign === -1 ? restOf(rows, chargeId) : takenOf(rows, chargeId, kind);
        const size = eachPart(
          (part, i) =>
            Math.floor((limit[part] * (percents[i] as number)) / 100) + (more[i] as number),
        );
        if (PARTS.every((part) => size[part] === 0)) return;
        const fits = PARTS.every((part) => size[part] <= limit[part]);
        let written: LedgerEntry[] = [];
        const code = refusal(() => {
          written = book(api, rows, movement(kind, sign, chargeId, `try${at}`, size));
        });
        deepStrictEqual(code, fits ? null : 'over_rest');
        rows = [...rows, ...written];
        if (!fits) refused++;
      });
      for (const { chargeId, ...received } of rows.filter((row) => row.kind === 'received')) {
        const rest = restOf(rows, chargeId);
        for (const part of PARTS) ok(rest[part] >= 0 && rest[part] <= received[part]);
      }
      return refused;
    },
  );

  property('Q41.503 rule 6: another currency is an error', histories, (it) => {
    const rows = lastRows(play(api, it));
    const one: Parts = { mediaMinor: 1, feeMinor: 0, taxMinor: 0 };
    const others = [
      payment('new', [700, 70, 7]),
      adjustment('new', 700),
      movement('refunded', -1, 'c0', 'new', one),
      movement('disputed', -1, 'c0', 'new', one),
    ].map((entry) => ({ ...entry, currency: 'USD' }));
    for (const entry of others) {
      // A charge that is given back in full refuses the cent for its rest as well.
      const both = entry.mediaMinor < 0 && restOf(rows, 'c0').mediaMinor < 1;
      if (!both)
        deepStrictEqual(
          refusal(() => book(api, rows, entry)),
          'currency',
        );
      deepStrictEqual(
        refusal(() => api.ledgerView([...rows, entry])),
        'currency',
      );
    }
    return 1;
  });

  property('Q41.503 rule 7: the order of the sources changes nothing', sources, (from) => {
    const [one, other] = from.orders.map((order) => playInOrder(api, from, order));
    const [rows, others] = [lastRows(one ?? []), lastRows(other ?? [])];
    deepStrictEqual(api.ledgerView(others), api.ledgerView(rows));
    deepStrictEqual([absorbed(rows), absorbed(others)], [0, 0]);
    const keys = [rows, others].map((all) => all.map((row) => row.sourceKey).join());
    return keys[0] === keys[1] ? 0 : 1;
  });

  property('Q41.505: the first booking of a day is spent', settlements, (it) => {
    const firsts = settleAll(api, it).filter(({ rows }) => rows === 0);
    for (const first of firsts) {
      deepStrictEqual(first.written[0], spendRow('spent', first, 0 - first.input.spendMinor));
    }
    return firsts.length;
  });

  property('Q41.505: the same total writes nothing', settlements, (it) => {
    // Every total is given twice.
    const twice = settleAll(api, { ...it, totals: it.totals.flatMap((one) => [one, one]) });
    const same = twice.filter(({ rows, last, input }) => rows > 0 && last === input.spendMinor);
    for (const { written } of same) deepStrictEqual(written, []);
    return same.length;
  });

  property('Q41.505: another total books only the difference', settlements, (it) => {
    // Every total is followed by another one for the same day.
    const pairs = it.totals.flatMap((one, n) => [one, { ...one, total: one.total + n - 3 }]);
    const totals = pairs.map((one) => ({ ...one, total: Math.max(0, one.total) }));
    const all = settleAll(api, { ...it, totals });
    for (const one of all) {
      const { input, before, written } = one;
      const day = spendStateOf([...before, ...written], input);
      deepStrictEqual(day.bookedMinor, input.spendMinor);
      if (one.rows === 0 || one.last === input.spendMinor) continue;
      deepStrictEqual(written[0], spendRow('corrected', one, one.last - input.spendMinor));
    }
    return count(all, ({ rows, last, input }) => rows > 0 && last !== input.spendMinor);
  });

  property('Q41.505: a day with 0 is accepted and remembered', settlements, (it) => {
    // The days begin with 0.
    const zeros = it.totals.map((one) => ({ ...one, total: 0 }));
    const all = settleAll(api, { ...it, totals: [...zeros, ...it.totals] });
    const firsts = all.filter(({ rows }) => rows === 0);
    for (const first of firsts) deepStrictEqual(first.written, [spendRow('spent', first, 0)]);
    for (const { input, before, written } of all) {
      ok(spendStateOf([...before, ...written], input).rows > 0, 'the day is forgotten');
    }
    return firsts.length;
  });

  property('Q41.505: a second currency throws', settlements, (it) => {
    const all = settleAll(api, it);
    for (const { input, before, written } of all) {
      // For a day that is new to the ledger, and for one it has, also with the same total.
      const inUsd = { ...input, currency: 'USD' };
      deepStrictEqual(
        refusal(() => settle(api, before, inUsd)),
        'currency',
      );
      deepStrictEqual(
        refusal(() => settle(api, [...before, ...written], inUsd)),
        'currency',
      );
    }
    return all.length;
  });

  property('Q41.504: a key that exists writes nothing and is no error', histories, (it) => {
    const moments = play(api, it);
    const rows = lastRows(moments);
    for (const { entry, after } of moments) {
      deepStrictEqual(book(api, after, entry), []);
      deepStrictEqual(book(api, rows, entry), []);
    }
    return moments.length;
  });

  property('contract 3: no figure is ever -0', histories, (it) => {
    const zero = (n: number) => (n === 0 ? -0 : n);
    const moments = play(api, it);
    let zeros = 0;
    for (const { entry, before, written } of moments) {
      const minus = eachPart((part) => zero(entry[part]));
      const again = book(api, before, { ...entry, ...minus });
      deepStrictEqual(again, written);
      const figures = [...again, api.ledgerView([...before, ...again])].flatMap(Object.values);
      ok(!figures.some((n) => Object.is(n, -0)), 'a figure is -0');
      zeros += count(PARTS, (part) => entry[part] === 0);
    }
    return zeros;
  });

  return properties;
}
