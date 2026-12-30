// @vitest-environment node
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  type Auction,
  auctionEnd,
  auctionResult,
  canMove,
  checkAuctionPlan,
  checkBid,
  type DealSide,
  dealState,
  MARKET_MOVES,
  type MarketMoveKind,
  type MarketMover,
  nextBid,
  resumed,
  shownState,
} from '../src/index.ts';

const ASKERS: MarketMover[] = ['seller', 'buyer', 'time', 'platform'];

/** By hand from the rules: the states of each kind, and "from>to" with who may; `-` is null. */
const EXPECTED: Record<MarketMoveKind, { states: string[]; moves: Record<string, string> }> = {
  listing: {
    states: ['live', 'held', 'agreed', 'withdrawn', 'ended', 'cancelled'],
    moves: {
      'live>held': 'platform',
      'live>agreed': 'seller time',
      'live>withdrawn': 'seller platform',
      'live>ended': 'time',
      'live>cancelled': 'seller platform',
      'held>live': 'platform',
      'held>withdrawn': 'seller platform',
      'held>cancelled': 'seller platform',
    },
  },
  offer: {
    states: ['outbid', 'open', 'accepted', 'declined', 'taken_back', 'expired', 'void'],
    moves: {
      'outbid>open': 'platform',
      'outbid>void': 'platform',
      'outbid>expired': 'time',
      'open>outbid': 'platform',
      'open>accepted': 'seller time',
      'open>declined': 'seller',
      'open>taken_back': 'buyer',
      'open>expired': 'time',
      'open>void': 'platform seller',
    },
  },
  auction: {
    states: ['planned', 'open', 'closed', 'cancelled'],
    moves: {
      'planned>open': 'time',
      'planned>cancelled': 'seller platform',
      'open>closed': 'time',
      'open>cancelled': 'seller platform',
    },
  },
  seller_says: {
    states: ['-', 'handed_over', 'cancel', 'problem'],
    moves: Object.fromEntries(
      [
        '->handed_over',
        '->cancel',
        '->problem',
        'handed_over>cancel',
        'handed_over>problem',
        'cancel>-',
        'cancel>handed_over',
        'cancel>problem',
        'problem>-',
        'problem>handed_over',
        'problem>cancel',
      ].map((m) => [m, 'seller']),
    ),
  },
  buyer_says: {
    states: ['-', 'received', 'cancel', 'problem'],
    moves: Object.fromEntries(
      [
        '->received',
        '->cancel',
        '->problem',
        'cancel>-',
        'cancel>received',
        'cancel>problem',
        'problem>-',
        'problem>received',
        'problem>cancel',
      ].map((m) => [m, 'buyer']),
    ),
  },
};

const stateOf = (name: string) => (name === '-' ? null : name);

describe('canMove', () => {
  it.each(Object.keys(EXPECTED) as MarketMoveKind[])('knows every pair of %s', (kind) => {
    const { states, moves } = EXPECTED[kind];
    for (const from of [...states, 'constructor']) {
      for (const to of [...states, 'constructor']) {
        for (const by of ASKERS) {
          const may = (moves[`${from}>${to}`]?.split(' ') ?? []).includes(by);
          expect(canMove(kind, stateOf(from), stateOf(to), by), `${from}>${to} ${by}`).toBe(may);
        }
      }
    }
  });

  it('has these kinds and refuses other names', () => {
    expect(Object.keys(MARKET_MOVES).sort()).toEqual(Object.keys(EXPECTED).sort());
    for (const kind of ['constructor', '__proto__', 'toString']) {
      expect(canMove(kind as MarketMoveKind, 'open', 'closed', 'time')).toBe(false);
    }
  });
});

const DAY = 86_400_000;
const AGREED = 1_800_000_000_000;

const side = (over: Partial<NonNullable<DealSide>> = {}): DealSide => ({
  says: null,
  at: null,
  cancelAt: null,
  active: true,
  quietFrom: null,
  ...over,
});
const says = (word: DealSide['says'], at = AGREED, over: Partial<DealSide> = {}) =>
  side({ says: word, at, cancelAt: word === 'cancel' ? at : null, ...over });

const read = (
  seller: DealSide | null,
  buyer: DealSide | null,
  now: number,
  handedOverAt: number | null = null,
) => {
  const { state, why } = dealState(seller, buyer, AGREED, handedOverAt, now);
  return why ? `${state} ${why}` : state;
};

describe('dealState', () => {
  const late = AGREED + 400 * DAY;

  it('is disputed first of all', () => {
    for (const other of [null, side(), says('cancel'), says('received'), says('problem')]) {
      expect(read(says('problem'), other, late, AGREED)).toBe('disputed');
    }
    expect(read(says('cancel'), says('problem'), late)).toBe('disputed');
    expect(read(null, says('problem'), late)).toBe('disputed');
  });

  it('is cancelled by two, or by one when the other is deleted', () => {
    expect(read(says('cancel'), says('cancel'), AGREED, AGREED)).toBe('cancelled');
    // Also when the time after the hand-over would make it done.
    expect(read(says('cancel'), says('cancel'), late, AGREED)).toBe('cancelled');
    expect(read(says('cancel'), null, AGREED)).toBe('cancelled party_gone');
    expect(read(null, says('cancel'), late, AGREED)).toBe('cancelled party_gone');
    expect(read(says('handed_over'), null, AGREED, AGREED)).toBe('handed_over');
    expect(read(null, null, AGREED)).toBe('agreed');
  });

  describe.each([
    ['seller', (one: DealSide, other: DealSide) => [one, other] as const],
    ['buyer', (one: DealSide, other: DealSide) => [other, one] as const],
  ])('a cancel of the %s without an answer', (_who, order) => {
    const found = (one: DealSide, other: DealSide, now: number, handed: number | null = null) =>
      read(...order(one, other), now, handed);
    const edge = (at: number, one: DealSide, other: DealSide) => [
      found(one, other, at - 1),
      found(one, other, at),
      found(one, other, at + 1),
    ];
    const turns = ['agreed', 'cancelled no_answer', 'cancelled no_answer'];
    const asked = says('cancel', AGREED + 20 * DAY);

    it('waits 14 days since the cancel', () => {
      expect(edge(AGREED + 34 * DAY, asked, side())).toEqual(turns);
    });

    it('waits 30 days since the agreement while the other is active', () => {
      expect(edge(AGREED + 30 * DAY, says('cancel'), side())).toEqual(turns);
      expect(edge(AGREED + 14 * DAY, says('cancel'), side({ active: false }))).toEqual(turns);
    });

    it('waits 14 days since the other was quiet', () => {
      const quiet = side({ quietFrom: AGREED + 40 * DAY });
      expect(edge(AGREED + 54 * DAY, asked, quiet)).toEqual(turns);
    });

    it('does not apply to an active side that spoke, a hand-over or a receipt', () => {
      expect(found(asked, side({ at: AGREED }), late)).toBe('agreed');
      expect(found(asked, side({ at: AGREED, active: false }), late)).toBe('cancelled no_answer');
      expect(found(asked, side(), late, late)).toBe('handed_over');
    });
  });

  it('keeps a receipt before a cancel that the buyer never answers', () => {
    const buyer = says('received', AGREED, { active: false });
    expect(read(says('cancel'), buyer, late)).toBe('done');
  });

  it('is done 14 days after the hand-over and after the buyer was quiet', () => {
    const at = (now: number, buyer: DealSide | null) => read(side(), buyer, now, AGREED + DAY);
    const turns = (edge: number, buyer: DealSide | null) => [
      at(edge - 1, buyer),
      at(edge, buyer),
      at(edge + 1, buyer),
    ];
    const expected = ['handed_over', 'done', 'done'];
    expect(turns(AGREED + 15 * DAY, side())).toEqual(expected);
    expect(turns(AGREED + 15 * DAY, null)).toEqual(expected);
    expect(turns(AGREED + 24 * DAY, side({ quietFrom: AGREED + 10 * DAY }))).toEqual(expected);
    // The quiet time of the seller does not count, and one cancel changes nothing.
    expect(read(side({ quietFrom: late }), side(), late, AGREED)).toBe('done');
    expect(read(says('cancel'), side({ at: AGREED }), late, AGREED)).toBe('done');
  });

  it('follows the receipt, then the hand-over, whatever the seller says now', () => {
    expect(read(side(), says('received'), AGREED)).toBe('done');
    expect(read(says('handed_over'), says('received'), AGREED, AGREED)).toBe('done');
    expect(read(null, says('received'), AGREED, AGREED)).toBe('done');
    expect(read(side(), side(), AGREED, AGREED)).toBe('handed_over');
    expect(read(says('cancel'), side(), AGREED, AGREED)).toBe('handed_over');
    expect(read(side(), side(), late)).toBe('agreed');
  });
});

const time = fc.integer({ min: -5, max: 80 }).map((days) => AGREED + days * DAY);
const maybe = fc.option(time);
const sideOf = fc.option(
  fc.record({
    says: fc.constantFrom<DealSide['says']>(null, 'handed_over', 'received', 'cancel', 'problem'),
    at: maybe,
    cancelAt: maybe,
    active: fc.boolean(),
    quietFrom: maybe,
  }),
);

describe('any input', () => {
  it('never leaves done or cancelled by time alone', () => {
    const times = fc.array(time, { minLength: 2, maxLength: 6 });
    void fc.assert(
      fc.property(sideOf, sideOf, maybe, times, (seller, buyer, handed, at) => {
        let end: string | undefined;
        for (const now of at.sort((a, b) => a - b)) {
          const state = read(seller, buyer, now, handed);
          if (end !== undefined) expect(state).toBe(end);
          if (state === 'done' || state.startsWith('cancelled')) end = state;
        }
      }),
      { numRuns: 10_000 },
    );
  });

  it('makes no function throw', () => {
    const n = fc.oneof(fc.integer(), fc.double(), fc.constant(1_000_000_000_000));
    void fc.assert(
      fc.property(fc.anything(), n, n, fc.option(n), (junk, a, b, c) => {
        const auction: Auction = {
          state: 'open',
          startsAt: a,
          endsAt: b,
          extended: 0,
          start: a,
          reserve: c,
          steps: { kind: 'table', rows: [{ from: 0, step: 1 }] },
          currency: 'EUR',
          high: c,
          bids: 1,
        };
        checkAuctionPlan(junk, a);
        checkAuctionPlan({ startsAt: junk, endsAt: a, start: b, reserve: c, steps: junk }, a);
        checkBid(auction, { amount: a, currency: 'EUR', own: false }, b);
        nextBid(auction);
        auctionEnd(auction, a);
        auctionResult(auction);
        shownState(auction);
        resumed(auction, a);
        canMove('offer', String(a), null, 'time');
        dealState(null, null, a, c, b);
      }),
      { numRuns: 10_000 },
    );
  });
});
