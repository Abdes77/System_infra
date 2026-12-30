// @vitest-environment node
// An auction runs as its rules say: the code against a second model that was written from the rules
// without reading the code (`auction-model.ts`), through 10,000 auctions from seeds. After every
// event both have to tell the same.
import { isDeepStrictEqual } from 'node:util';
import { describe, expect, it } from 'vitest';
import {
  type Auction,
  auctionEnd,
  auctionResult,
  checkBid,
  nextBid,
  resumed,
  type Steps,
  shownState,
} from '../src/index.ts';
import { ModelAuction, type ModelPhase, type ModelPlan, type ModelSteps } from './auction-model.ts';
import { type Chance, chance } from './chance.ts';

const LATE = 120_000;
const LARGEST = 1_000_000_000_000;
const SELLER = 'seller';

describe('the model by hand', () => {
  const plan: ModelPlan = {
    startsAt: 1_000_000,
    endsAt: 5_000_000,
    start: 100,
    reserve: 150,
    steps: { kind: 'fixed', step: 10 },
    currency: 'SEK',
    seller: SELLER,
  };
  const open = (change: Partial<ModelPlan> = {}) => {
    const model = new ModelAuction({ ...plan, ...change });
    model.phase = 'open';
    return model;
  };
  const sek = (by: string, amount: number) => ({ by, amount, currency: 'SEK' });

  it('1: nobody bids', () => {
    const model = open();
    expect(model.lowestNext()).toBe(100);
    expect(model.told()).toEqual({ high: null, bids: 0, reserve: 'not_yet', endsAt: 5_000_000 });
    expect([model.outcome(), model.leader()]).toEqual(['no_bids', null]);
  });

  it('2: the start price is the first bid, the step counts from the highest', () => {
    const model = open();
    expect(model.bid(sek('a', 99), 2_000_000)).toBe('too_low');
    expect(model.bid(sek('a', 100), 2_000_000)).toBe(null);
    expect(model.bid(sek('b', 109), 2_000_001)).toBe('too_low');
    expect(model.bid(sek('b', 110), 2_000_001)).toBe(null);
    expect(model.bid(sek('b', 137), 2_000_002)).toBe(null);
    expect(model.lowestNext()).toBe(147);
    expect(model.told()).toEqual({ high: 137, bids: 3, reserve: 'not_yet', endsAt: 5_000_000 });
    expect([model.outcome(), model.leader()]).toEqual(['not_reached', 'b']);
  });

  it('3: at the reserve is sold, one under it is not', () => {
    const model = open();
    model.bid(sek('a', 149), 2_000_000);
    expect([model.reserveWord(), model.outcome()]).toEqual(['not_yet', 'not_reached']);
    const other = open();
    other.bid(sek('a', 150), 2_000_000);
    expect([other.reserveWord(), other.outcome()]).toEqual(['reached', 'sold']);
  });

  it('4: without a reserve any bid sells', () => {
    const model = open({ reserve: null });
    expect(model.reserveWord()).toBe('none');
    model.bid(sek('a', 100), 2_000_000);
    expect([model.reserveWord(), model.outcome()]).toEqual(['none', 'sold']);
  });

  it('5: the moment of the end is late, the one before is not', () => {
    const model = open();
    expect(model.bid(sek('a', 100), 5_000_000)).toBe('too_late');
    expect(model.bid(sek('a', 100), 4_999_999)).toBe(null);
    expect(model.end()).toEqual({ at: 5_119_999, moves: 1 });
    expect(model.bid(sek('b', 110), 5_000_000)).toBe(null);
    expect(model.end()).toEqual({ at: 5_120_000, moves: 2 });
  });

  it('6: exactly two minutes before the end nothing moves', () => {
    const model = open();
    model.bid(sek('a', 100), 4_880_000);
    expect(model.end()).toEqual({ at: 5_000_000, moves: 0 });
    model.bid(sek('b', 110), 4_880_001);
    expect(model.end()).toEqual({ at: 5_000_001, moves: 1 });
  });

  it('7: the 61st late bid counts and moves nothing', () => {
    const model = open();
    for (let i = 0; i < 61; i += 1) {
      expect(model.bid(sek('a', 100 + 10 * i), 4_990_000 + i)).toBe(null);
    }
    expect(model.end()).toEqual({ at: 5_110_059, moves: 60 });
    expect(model.told().bids).toBe(61);
    expect(model.bid(sek('b', 9_000), 5_110_059)).toBe('too_late');
  });

  it('8: the first reason in the order of the rules is told', () => {
    const wrong = { by: SELLER, amount: 1, currency: 'EUR' };
    const model = open();
    expect(model.bid(wrong, 999_999)).toBe('not_open');
    expect(model.bid(wrong, 5_000_000)).toBe('too_late');
    expect(model.bid(wrong, 2_000_000)).toBe('own_listing');
    expect(model.bid({ ...wrong, by: 'a' }, 2_000_000)).toBe('currency');
    expect(model.bid(sek('a', 1), 2_000_000)).toBe('too_low');
    expect(model.bid(sek('a', LARGEST + 1), 2_000_000)).toBe('too_high');
    for (const phase of ['planned', 'closed', 'cancelled'] as const) {
      model.phase = phase;
      expect(model.bid(sek('a', 100), 2_000_000)).toBe('not_open');
    }
    expect(model.told().bids).toBe(0);
  });

  it('9: the step is that of the last row not above the highest bid', () => {
    const model = open({
      steps: {
        kind: 'table',
        rows: [
          { from: 0, step: 5 },
          { from: 200, step: 20 },
          { from: 1_000, step: 100 },
        ],
      },
    });
    const after = (amount: number) => {
      expect(model.bid(sek('a', amount), 2_000_000)).toBe(null);
      return model.lowestNext();
    };
    expect([after(199), after(204), after(999), after(1_019)]).toEqual([204, 224, 1_019, 1_119]);
    const edge = open({
      steps: {
        kind: 'table',
        rows: [
          { from: 0, step: 5 },
          { from: 200, step: 20 },
        ],
      },
    });
    edge.bid(sek('a', 200), 2_000_000);
    expect(edge.lowestNext()).toBe(220);
  });

  it('10: a stop moves the end by its length and is no extension', () => {
    const model = open();
    model.stop(70_000);
    expect(model.end()).toEqual({ at: 5_070_000, moves: 0 });
    expect(model.bid(sek('a', 100), 4_950_000)).toBe(null);
    expect(model.end()).toEqual({ at: 5_070_000, moves: 0 });
    expect(model.bid(sek('a', 110), 5_000_000)).toBe(null);
    model.stop(1);
    expect(model.end()).toEqual({ at: 5_120_001, moves: 1 });
  });
});

/** What has to be among the 10,000, each with the fewest times it must have happened. */
const WANTED = {
  'more than 60 late bids': 200,
  'a stop': 1_000,
  'a stop after an extension': 300,
  'the seller bids': 1_000,
  'a wrong currency': 1_000,
  'over the largest': 300,
  'at the largest': 100,
  'before the start': 300,
  'planned, closed or cancelled': 1_000,
  'one before the end': 300,
  'at the end': 300,
  'one after the end': 300,
  'one before the last 120,000 ms': 300,
  'at the last 120,000 ms': 300,
  'one within the last 120,000 ms': 300,
  'one under the next bid': 1_000,
  'at the next bid': 1_000,
  'one over the next bid': 1_000,
  'one under the reserve': 300,
  'at the reserve': 300,
  'one over the reserve': 300,
  'the highest one under a row': 100,
  'the highest at a row': 100,
  'the leader raises': 1_000,
  'no reserve': 1_000,
  'ends as no_bids': 100,
  'ends as sold': 1_000,
  'ends as not_reached': 300,
};
type Seen = Record<keyof typeof WANTED, number>;
const nothingSeen = () => Object.fromEntries(Object.keys(WANTED).map((name) => [name, 0])) as Seen;

function stepsOf(c: Chance, start: number): ModelSteps {
  const step = () => c.pick([1, c.int(1, 20), c.int(1, 50_000)]);
  if (c.next() < 0.5) return { kind: 'fixed', step: step() };
  const rows = [{ from: 0, step: step() }];
  let from = c.pick([0, start]);
  for (let i = c.int(0, 11); i > 0; i -= 1) {
    from += c.pick([1, c.int(1, 100), c.int(1, 100_000)]);
    rows.push({ from, step: step() });
  }
  return { kind: 'table', rows };
}

type Shape = 'plain' | 'many late bids' | 'large' | 'stops' | 'short';
const SHAPES: readonly Shape[] = ['plain', 'many late bids', 'large', 'stops', 'short'];

function planOf(c: Chance, shape: Shape): ModelPlan {
  const startsAt = 1_800_000_000_000 + c.int(0, 1_000_000_000);
  const length =
    shape === 'short'
      ? c.pick([1, 60_000, LATE - 1, LATE, LATE + 1])
      : c.pick([3_600_000, c.int(3_600_000, 1_209_600_000), 1_209_600_000]);
  const start = shape === 'large' ? LARGEST - c.int(0, 200_000) : c.pick([1, c.int(1, 1_000_000)]);
  return {
    startsAt,
    endsAt: startsAt + length,
    start,
    reserve: c.next() < 0.25 ? null : start + c.pick([0, 1, c.int(1, 100), c.int(1, 300_000)]),
    steps: stepsOf(c, start),
    currency: c.pick(['SEK', 'EUR', 'JPY']),
    seller: SELLER,
  };
}

const NEAR = [-1, 0, 1];

/** Runs the auction of a seed through both; the first difference, or null. */
function run(seed: number, seen: Seen): string | null {
  const c = chance(seed);
  const shape = SHAPES[seed % SHAPES.length] as Shape;
  const plan = planOf(c, shape);
  const model = new ModelAuction(plan);
  let code: Auction = {
    state: 'planned',
    startsAt: plan.startsAt,
    endsAt: plan.endsAt,
    extended: 0,
    start: plan.start,
    reserve: plan.reserve,
    steps: plan.steps as Steps,
    currency: plan.currency,
    high: null,
    bids: 0,
  };
  let leader: string | null = null;
  let lateBids = 0;
  let now = plan.startsAt - c.int(0, 5);
  const log: string[] = [];

  const setPhase = (phase: ModelPhase) => {
    model.phase = phase;
    code = { ...code, state: phase };
    log.push(`${now} ${phase}`);
  };

  /** What both tell between two events. */
  const compare = (): string | null => {
    const pairs: [string, unknown, unknown][] = [
      ['winner', leader, model.leader()],
      ['end', code.endsAt, model.end().at],
      ['extension', code.extended, model.end().moves],
      ['next bid', nextBid(code), model.lowestNext()],
      ['told', shownState(code), model.told()],
      ['result', auctionResult(code), model.outcome()],
    ];
    for (const [name, one, other] of pairs) {
      if (!isDeepStrictEqual(one, other)) {
        return `${name}: ${JSON.stringify(one)}, the model ${JSON.stringify(other)}`;
      }
    }
    return null;
  };

  const nextTime = (): number => {
    const end = model.end().at;
    const running = end - now;
    const targets = [
      now,
      now + c.int(0, 5),
      now + c.int(0, Math.max(0, running - 1)),
      plan.startsAt + c.pick(NEAR),
      end - LATE + c.pick(NEAR),
      end - LATE + c.pick(NEAR),
      end - c.int(1, LATE),
    ];
    if (shape === 'many late bids') targets.push(...Array(60).fill(end - c.int(1, LATE - 1)));
    if (shape !== 'many late bids' || c.next() < 0.1) targets.push(end + c.pick(NEAR));
    const later = targets.filter((time) => time >= now);
    return c.pick(later);
  };

  const amountOf = (): number => {
    const next = model.lowestNext();
    const { reserve, steps } = plan;
    const targets = [next, next, next, next, next + c.int(0, 1_000)];
    if (shape !== 'many late bids') {
      targets.push(next, LARGEST, (model.told().high ?? next) - 1);
      if (reserve !== null) targets.push(reserve, reserve);
      if (steps.kind === 'table') targets.push(c.pick(steps.rows).from);
    }
    const near = shape === 'many late bids' && c.next() < 0.8 ? c.int(0, 1) : c.pick(NEAR);
    return Math.max(1, c.pick(targets) + near);
  };

  const notice = (by: string, amount: number, currency: string) => {
    const end = model.end().at;
    const next = model.lowestNext();
    const count = (name: keyof Seen, holds: boolean) => {
      if (holds) seen[name] += 1;
    };
    count('planned, closed or cancelled', model.phase !== 'open');
    if (model.phase !== 'open') return;
    count('before the start', now < plan.startsAt);
    count('one before the end', now === end - 1);
    count('at the end', now === end);
    count('one after the end', now === end + 1);
    if (now < plan.startsAt || now >= end) return;
    count('the seller bids', by === SELLER);
    if (by === SELLER) return;
    count('a wrong currency', currency !== plan.currency);
    if (currency !== plan.currency) return;
    count('one under the next bid', amount === next - 1);
    count('at the next bid', amount === next);
    count('one over the next bid', amount === next + 1);
    if (amount < next) return;
    count('over the largest', amount > LARGEST);
    count('at the largest', amount === LARGEST);
    if (amount > LARGEST) return;
    count('one before the last 120,000 ms', now === end - LATE - 1);
    count('at the last 120,000 ms', now === end - LATE);
    count('one within the last 120,000 ms', now === end - LATE + 1);
    if (plan.reserve !== null) {
      count('one under the reserve', amount === plan.reserve - 1);
      count('at the reserve', amount === plan.reserve);
      count('one over the reserve', amount === plan.reserve + 1);
    }
    if (plan.steps.kind === 'table') {
      const { rows } = plan.steps;
      count(
        'the highest one under a row',
        rows.some(({ from }) => from === amount + 1),
      );
      count(
        'the highest at a row',
        rows.some(({ from }) => from === amount),
      );
    }
    count('the leader raises', by === model.leader());
    if (now > end - LATE) lateBids += 1;
    count('more than 60 late bids', lateBids === 61);
  };

  const bid = (): string | null => {
    const by = c.next() < 0.06 ? SELLER : c.pick(['a', 'b', 'c']);
    const currency = c.next() < 0.06 ? 'USD' : plan.currency;
    const amount = amountOf();
    log.push(`${now} ${by} bids ${amount} ${currency}`);
    notice(by, amount, currency);
    const answer = checkBid(code, { amount, currency, own: by === SELLER }, now);
    const moved = auctionEnd(code, now);
    const refusal = model.bid({ by, amount, currency }, now);
    const { at, moves } = model.end();
    // No rule says what `reached` is without a reserve. It is read as the one rule that speaks of
    // it: at or above the reserve, or without one, the auction would end as sold.
    const reached = model.outcome() === 'sold';
    const expected =
      refusal === null
        ? { ok: true, endsAt: at, extended: moves, reached }
        : { ok: false, code: refusal };
    if (!isDeepStrictEqual(answer, expected)) {
      return `bid: ${JSON.stringify(answer)}, the model ${JSON.stringify(expected)}`;
    }
    if (!answer.ok) return null;
    if (!isDeepStrictEqual(moved, { endsAt: at, extended: moves })) {
      return `auctionEnd: ${JSON.stringify(moved)}, the model ${at} after ${moves}`;
    }
    code = {
      ...code,
      high: amount,
      bids: code.bids + 1,
      endsAt: answer.endsAt,
      extended: answer.extended,
    };
    leader = by;
    return null;
  };

  const stop = () => {
    const ms = c.pick([1, c.int(1, 1_000), c.int(1, 100_000_000)]);
    log.push(`${now} stopped for ${ms}`);
    seen['a stop'] += 1;
    if (code.extended > 0) seen['a stop after an extension'] += 1;
    model.stop(ms);
    code = { ...code, ...resumed(code, ms) };
    now += ms;
  };

  const events = (): string | null => {
    const opensAt = plan.startsAt + c.pick([-3, -1, 0, 0, 1, 500]);
    const count = shape === 'many late bids' ? c.int(80, 120) : c.int(0, 24);
    let afterEnd = 0;
    for (let i = 0; i < count && afterEnd < 3; i += 1) {
      now = nextTime();
      if (model.phase === 'planned' && now >= opensAt) setPhase('open');
      if (now >= model.end().at) {
        afterEnd += 1;
        if (model.phase === 'open' && c.next() < 0.3) setPhase('closed');
      }
      const isRunning = model.phase === 'open' && now >= plan.startsAt && now < model.end().at;
      if (isRunning && c.next() < 0.004) setPhase('cancelled');
      else if (isRunning && c.next() < (shape === 'stops' ? 0.4 : 0.03)) stop();
      const found = bid() ?? compare();
      if (found) return found;
    }
    if (model.phase !== 'cancelled') {
      now = Math.max(now, model.end().at);
      setPhase('closed');
    }
    return bid() ?? compare();
  };

  const found = compare() ?? events();
  seen[`ends as ${model.outcome()}`] += 1;
  if (plan.reserve === null) seen['no reserve'] += 1;
  return found && `auction ${seed}, ${found}\n${JSON.stringify(plan)}\n${log.join('\n')}`;
}

describe('the code and the model', () => {
  const AUCTIONS = 10_000;
  const BLOCK = 500;
  const seen = nothingSeen();
  let compared = 0;

  it.each(Array.from({ length: AUCTIONS / BLOCK }, (_, i) => i * BLOCK))(
    'run alike through the 500 auctions from %i',
    (from) => {
      const different: string[] = [];
      for (let seed = from; seed < from + BLOCK; seed += 1) {
        const found = run(seed, seen);
        if (found) different.push(found);
        compared += 1;
      }
      const smallest = [...different].sort((a, b) => a.length - b.length)[0];
      expect(different.length, `the smallest: ${smallest}`).toBe(0);
    },
  );

  it('were compared through 10,000 auctions, with everything that has to be among them', () => {
    console.log(`auctions compared: ${compared}\n${JSON.stringify(seen, null, 2)}`);
    expect(compared).toBe(AUCTIONS);
    const rare = Object.entries(WANTED).filter(([name, least]) => seen[name as keyof Seen] < least);
    expect(rare).toEqual([]);
  });
});
