// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  type Auction,
  auctionEnd,
  auctionResult,
  checkAuctionPlan,
  checkBid,
  nextBid,
  resumed,
  type Steps,
  shownState,
} from '../src/index.ts';

const HOUR = 3_600_000;
const DAY = 86_400_000;
const MAX = 1_000_000_000_000;
const NOW = 1_800_000_000_000;

const table: Steps = {
  kind: 'table',
  rows: [
    { from: 0, step: 10 },
    { from: 1000, step: 50 },
    { from: 5000, step: 250 },
  ],
};

const auction = (over: Partial<Auction> = {}): Auction => ({
  state: 'open',
  startsAt: NOW,
  endsAt: NOW + DAY,
  extended: 0,
  start: 100,
  reserve: null,
  steps: { kind: 'fixed', step: 10 },
  currency: 'EUR',
  high: null,
  bids: 0,
  ...over,
});

describe('nextBid', () => {
  it.each([
    [null, 100],
    [100, 110],
    [999, 1009],
    [1000, 1050],
    [1001, 1051],
    [4999, 5049],
    [5000, 5250],
    [5001, 5251],
  ])('after %s is %s', (high, next) => {
    expect(nextBid({ start: 100, high, steps: table })).toBe(next);
  });

  it('adds the one step of a fixed rule', () => {
    expect(nextBid({ start: 1, high: 7, steps: { kind: 'fixed', step: 1 } })).toBe(8);
  });
});

describe('checkAuctionPlan', () => {
  const plan = (over: Record<string, unknown> = {}) => ({
    startsAt: NOW,
    endsAt: NOW + DAY,
    start: 100,
    reserve: null,
    steps: { kind: 'fixed', step: 10 },
    ...over,
  });
  const codes = (input: unknown, now = NOW) => {
    const found = checkAuctionPlan(input, now);
    return found.ok ? [] : found.issues.map((i) => `${i.path.join('.')}:${i.code}`);
  };
  const rows = (n: number) => ({
    kind: 'table',
    rows: Array.from({ length: n }, (_, i) => ({ from: i * 100, step: 1 })),
  });
  const bad = (path: string) => [`${path}:out_of_range`];

  it.each([
    ['1 hour - 1', { endsAt: NOW + HOUR - 1 }, bad('endsAt')],
    ['1 hour', { endsAt: NOW + HOUR }, []],
    ['1 hour + 1', { endsAt: NOW + HOUR + 1 }, []],
    ['14 days - 1', { endsAt: NOW + 14 * DAY - 1 }, []],
    ['14 days', { endsAt: NOW + 14 * DAY }, []],
    ['14 days + 1', { endsAt: NOW + 14 * DAY + 1 }, bad('endsAt')],
    ['start time now - 1', { startsAt: NOW - 1 }, bad('startsAt')],
    ['start time now + 1', { startsAt: NOW + 1 }, []],
    ['60 days - 1', { startsAt: NOW + 60 * DAY - 1, endsAt: NOW + 61 * DAY }, []],
    ['60 days', { startsAt: NOW + 60 * DAY, endsAt: NOW + 61 * DAY }, []],
    ['60 days + 1', { startsAt: NOW + 60 * DAY + 1, endsAt: NOW + 61 * DAY }, bad('startsAt')],
    ['start 0', { start: 0 }, bad('start')],
    ['start 1', { start: 1 }, []],
    ['start 2', { start: 2 }, []],
    ['start max - 1', { start: MAX - 1 }, []],
    ['start max', { start: MAX }, []],
    ['start max + 1', { start: MAX + 1 }, bad('start')],
    ['reserve start - 1', { reserve: 99 }, bad('reserve')],
    ['reserve at start', { reserve: 100 }, []],
    ['reserve start + 1', { reserve: 101 }, []],
    ['reserve max - 1', { reserve: MAX - 1 }, []],
    ['reserve max', { reserve: MAX }, []],
    ['reserve max + 1', { reserve: MAX + 1 }, bad('reserve')],
    ['step 0', { steps: { kind: 'fixed', step: 0 } }, bad('steps.step')],
    ['step 1', { steps: { kind: 'fixed', step: 1 } }, []],
    ['step max', { steps: { kind: 'fixed', step: MAX } }, []],
    ['step max + 1', { steps: { kind: 'fixed', step: MAX + 1 } }, bad('steps.step')],
    ['0 rows', { steps: rows(0) }, ['steps.rows:too_few']],
    ['1 row', { steps: rows(1) }, []],
    ['11 rows', { steps: rows(11) }, []],
    ['12 rows', { steps: rows(12) }, []],
    ['13 rows', { steps: rows(13) }, ['steps.rows:too_many']],
  ])('%s', (_name, over, expected) => {
    expect(codes(plan(over))).toEqual(expected);
  });

  const tableOf = (...pairs: [number, number][]) => ({
    steps: { kind: 'table', rows: pairs.map(([from, step]) => ({ from, step })) },
  });

  it.each([
    ['first row not from 0', tableOf([1, 1]), bad('steps.rows.0.from')],
    ['first row from -1', tableOf([-1, 1]), bad('steps.rows.0.from')],
    ['equal rows', tableOf([0, 1], [5, 1], [5, 1]), ['steps.rows.2.from:not_rising']],
    ['falling rows', tableOf([0, 1], [5, 1], [4, 1]), ['steps.rows.2.from:not_rising']],
    ['rising by 1', tableOf([0, 1], [1, 1]), []],
    ['row step 0', tableOf([0, 0]), bad('steps.rows.0.step')],
    ['row from max', tableOf([0, 1], [MAX, 1]), []],
    ['row from max + 1', tableOf([0, 1], [MAX + 1, 1]), bad('steps.rows.1.from')],
    ['fraction', { start: 1.5 }, ['start:not_whole']],
    ['not a number', { start: '1' }, ['start:wrong_type']],
    ['no reserve member', { reserve: undefined }, ['reserve:missing']],
    ['unknown member', { note: 1 }, ['note:unknown_member']],
    ['unknown kind', { steps: { kind: 'x' } }, ['steps.kind:bad_form']],
    [
      'rows of a fixed rule',
      { steps: { kind: 'fixed', step: 1, rows: [] } },
      ['steps.rows:unknown_member'],
    ],
    [
      'unknown member of a row',
      { steps: { kind: 'table', rows: [{ from: 0, step: 1, x: 1 }] } },
      ['steps.rows.0.x:unknown_member'],
    ],
    ['rows not a list', { steps: { kind: 'table', rows: {} } }, ['steps.rows:wrong_type']],
  ])('refuses or takes %s', (_name, over, expected) => {
    expect(codes(plan(over))).toEqual(expected);
  });

  it('passes no start time without a whole now', () => {
    expect(codes(plan(), Number.NaN)).toEqual(bad('startsAt'));
  });

  it('takes any input without throwing', () => {
    const revoked = Proxy.revocable({}, {});
    revoked.revoke();
    const throwing = {
      get start(): number {
        throw new Error('no');
      },
    };
    const inputs = [undefined, null, 1, 'a', [], () => 1, new Map(), revoked.proxy, throwing];
    for (const input of inputs) expect(checkAuctionPlan(input, NOW).ok).toBe(false);
    expect(codes(throwing)).toEqual([':not_readable']);
  });

  it('does not take rows whose length is no count', () => {
    for (const length of [Number.NaN, 'a', undefined, 0.5]) {
      const list = new Proxy([] as unknown[], {
        get: (target, key) => (key === 'length' ? length : Reflect.get(target, key)),
      });
      expect(codes(plan({ steps: { kind: 'table', rows: list } }))).toEqual([
        'steps.rows:not_readable',
      ]);
    }
  });

  it('F-TSHO18-2: refuses what hides a member in its prototype', () => {
    const hiding = <T extends object>(value: T, base: object | null): T =>
      Object.setPrototypeOf(
        value,
        Object.assign(Object.create(base), { note: 1, isPrototypeOf: 1 }),
      );
    expect(codes(hiding(plan(), null))).toEqual([':wrong_type']);
    const rows = hiding([{ from: 0, step: 1 }], Array.prototype);
    expect(codes(plan({ steps: { kind: 'table', rows } }))).toEqual(['steps.rows:wrong_type']);
  });

  it('cuts a long name of an unknown member between two characters', () => {
    const name = `a${'\u{1F600}'.repeat(60)}`;
    expect(codes(plan({ [name]: 1 }))).toEqual([`a${'\u{1F600}'.repeat(39)}:unknown_member`]);
  });
});

describe('checkBid', () => {
  const bid = { amount: 100, currency: 'EUR', own: false };
  const code = (a: Partial<Auction>, over: Partial<typeof bid> = {}, now = NOW + 1) => {
    const found = checkBid(auction(a), { ...bid, ...over }, now);
    return found.ok ? 'ok' : found.code;
  };
  const end = NOW + DAY;

  it('is open from the start to just before the end', () => {
    expect(code({}, {}, NOW - 1)).toBe('not_open');
    expect(code({}, {}, NOW)).toBe('ok');
    expect(code({}, {}, NOW + 1)).toBe('ok');
    expect(code({}, {}, end - 1)).toBe('ok');
    expect(code({}, {}, end)).toBe('too_late');
    expect(code({}, {}, end + 1)).toBe('too_late');
    for (const state of ['planned', 'closed', 'cancelled'] as const) {
      expect(code({ state })).toBe('not_open');
    }
    expect(code({}, {}, NOW + 0.5)).toBe('not_open');
    expect(code({}, {}, Number.NaN)).toBe('not_open');
  });

  it('holds the amount between the next bid and the largest', () => {
    expect(code({}, { amount: 99 })).toBe('too_low');
    expect(code({}, { amount: 100 })).toBe('ok');
    expect(code({}, { amount: 101 })).toBe('ok');
    expect(code({ high: 100 }, { amount: 109 })).toBe('too_low');
    expect(code({ high: 100 }, { amount: 110 })).toBe('ok');
    expect(code({ high: 100 }, { amount: 111 })).toBe('ok');
    expect(code({}, { amount: MAX - 1 })).toBe('ok');
    expect(code({}, { amount: MAX })).toBe('ok');
    expect(code({}, { amount: MAX + 1 })).toBe('too_high');
    expect(code({}, { amount: Number.POSITIVE_INFINITY })).toBe('too_high');
    for (const amount of [0, -1, 100.5, MAX + 1.5, Number.NaN, Number.NEGATIVE_INFINITY]) {
      expect(code({}, { amount })).toBe('too_low');
    }
  });

  it('gives the earlier code of two', () => {
    expect(code({ state: 'closed' }, {}, end)).toBe('not_open');
    expect(code({}, { own: true }, end)).toBe('too_late');
    expect(code({}, { own: true, currency: 'SEK' })).toBe('own_listing');
    expect(code({}, { currency: 'SEK', amount: 1 })).toBe('currency');
    expect(code({ high: MAX }, { amount: MAX + 1 })).toBe('too_low');
  });

  it('says the end, the extensions and whether the reserve is reached', () => {
    const at = (reserve: number | null, amount: number) =>
      checkBid(auction({ reserve }), { ...bid, amount }, end - 1);
    const moved = { ok: true, endsAt: end - 1 + 120_000, extended: 1 };
    expect(at(200, 199)).toEqual({ ...moved, reached: false });
    expect(at(200, 200)).toEqual({ ...moved, reached: true });
    expect(at(200, 201)).toEqual({ ...moved, reached: true });
  });
});

describe('an auction without a reserve', () => {
  it('F-TSHO18-1: never answers a bid that a reserve is reached', () => {
    const answer = (reserve: number | null, amount: number) =>
      checkBid(auction({ reserve }), { amount, currency: 'EUR', own: false }, NOW);
    for (const amount of [100, 101, MAX]) {
      expect(answer(null, amount)).toEqual({
        ok: true,
        endsAt: NOW + DAY,
        extended: 0,
        reached: false,
      });
    }
    // The answer is the one under a reserve; that there is none is said by `shownState` alone.
    expect(answer(null, 100)).toEqual(answer(MAX, 100));
    expect(shownState(auction({ high: 100, bids: 1 })).reserve).toBe('none');
  });
});

describe('auctionEnd', () => {
  const end = NOW + DAY;
  it.each([
    [end - 120_001, end, 0],
    [end - 120_000, end, 0],
    [end - 119_999, end + 1, 1],
    [end - 1, end + 119_999, 1],
    [end, end, 0],
    [end + 1, end, 0],
  ])('a bid at %s', (bidAt, endsAt, extended) => {
    expect(auctionEnd({ endsAt: end, extended: 0 }, bidAt)).toEqual({ endsAt, extended });
  });

  it.each([
    [58, 59],
    [59, 60],
    [60, 60],
  ])('after %s extensions there are %s', (before, after) => {
    const found = auctionEnd({ endsAt: end, extended: before }, end - 1);
    expect(found.extended).toBe(after);
    expect(found.endsAt).toBe(after === before ? end : end + 119_999);
  });
});

describe('auctionResult', () => {
  it.each([
    [null, null, 0, 'no_bids'],
    [null, 100, 0, 'no_bids'],
    [1, null, 1, 'sold'],
    [99, 100, 1, 'not_reached'],
    [100, 100, 1, 'sold'],
    [101, 100, 2, 'sold'],
  ])('high %s, reserve %s, %s bids', (high, reserve, bids, result) => {
    expect(auctionResult({ high, reserve, bids })).toBe(result);
  });
});

describe('shownState', () => {
  it('has four members and never the reserve', () => {
    for (const high of [null, 500]) {
      const shown = shownState(auction({ reserve: 7_777_777, high, bids: high ? 1 : 0 }));
      expect(Object.keys(shown).sort()).toEqual(['bids', 'endsAt', 'high', 'reserve']);
      expect(shown.reserve).toBe('not_yet');
      expect(JSON.stringify(shown)).not.toContain('7777777');
    }
  });

  it.each([
    [null, 500, 'none'],
    [100, null, 'not_yet'],
    [100, 99, 'not_yet'],
    [100, 100, 'reached'],
    [100, 101, 'reached'],
  ])('reserve %s, high %s', (reserve, high, said) => {
    expect(shownState(auction({ reserve, high })).reserve).toBe(said);
  });
});

describe('resumed', () => {
  it.each([
    [-1, 1000],
    [0, 1000],
    [1, 1001],
    [1.5, 1000],
    [Number.NaN, 1000],
    [Number.POSITIVE_INFINITY, 1000],
  ])('after a stop of %s', (stopped, endsAt) => {
    expect(resumed({ endsAt: 1000 }, stopped)).toEqual({ endsAt });
  });
});
