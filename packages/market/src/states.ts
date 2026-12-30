// Which state may follow which (Q56.1814), and what two sides of an agreement add up to.

export type MarketMoveKind = 'listing' | 'offer' | 'auction' | 'seller_says' | 'buyer_says';

export type MarketMover = 'seller' | 'buyer' | 'time' | 'platform';

type Move = Readonly<{ from: string | null; to: string | null; by: readonly MarketMover[] }>;

const move = (from: string | null, to: string | null, ...by: MarketMover[]): Move =>
  Object.freeze({ from, to, by: Object.freeze(by) });

/** Every move there is; what is not listed is refused. */
export const MARKET_MOVES: Readonly<Record<MarketMoveKind, readonly Move[]>> = Object.freeze({
  listing: Object.freeze([
    move('live', 'held', 'platform'),
    move('live', 'agreed', 'seller', 'time'),
    move('live', 'withdrawn', 'seller', 'platform'),
    move('live', 'ended', 'time'),
    move('live', 'cancelled', 'seller', 'platform'),
    move('held', 'live', 'platform'),
    move('held', 'withdrawn', 'seller', 'platform'),
    move('held', 'cancelled', 'seller', 'platform'),
  ]),
  offer: Object.freeze([
    move('outbid', 'open', 'platform'),
    move('outbid', 'void', 'platform'),
    move('outbid', 'expired', 'time'),
    move('open', 'outbid', 'platform'),
    move('open', 'accepted', 'seller', 'time'),
    move('open', 'declined', 'seller'),
    move('open', 'taken_back', 'buyer'),
    move('open', 'expired', 'time'),
    move('open', 'void', 'platform', 'seller'),
  ]),
  auction: Object.freeze([
    move('planned', 'open', 'time'),
    move('planned', 'cancelled', 'seller', 'platform'),
    move('open', 'closed', 'time'),
    move('open', 'cancelled', 'seller', 'platform'),
  ]),
  seller_says: Object.freeze([
    move(null, 'handed_over', 'seller'),
    move(null, 'cancel', 'seller'),
    move(null, 'problem', 'seller'),
    move('handed_over', 'cancel', 'seller'),
    move('handed_over', 'problem', 'seller'),
    move('cancel', null, 'seller'),
    move('cancel', 'handed_over', 'seller'),
    move('cancel', 'problem', 'seller'),
    move('problem', null, 'seller'),
    move('problem', 'handed_over', 'seller'),
    move('problem', 'cancel', 'seller'),
  ]),
  buyer_says: Object.freeze([
    move(null, 'received', 'buyer'),
    move(null, 'cancel', 'buyer'),
    move(null, 'problem', 'buyer'),
    move('cancel', null, 'buyer'),
    move('cancel', 'received', 'buyer'),
    move('cancel', 'problem', 'buyer'),
    move('problem', null, 'buyer'),
    move('problem', 'received', 'buyer'),
    move('problem', 'cancel', 'buyer'),
  ]),
});

/**
 * Whether `by` may move a thing of this kind from one state to another. The two tables of what a side
 * says know nothing of the agreement as a whole: `cancelled` and `done` are its ends, so a caller asks
 * `dealState` first and then moves nothing more.
 */
export function canMove(
  kind: MarketMoveKind,
  from: string | null,
  to: string | null,
  by: MarketMover,
): boolean {
  if (!Object.hasOwn(MARKET_MOVES, kind)) return false;
  return MARKET_MOVES[kind].some((m) => m.from === from && m.to === to && m.by.includes(by));
}

/** One side of an agreement; a deleted side is null. */
export type DealSide = Readonly<{
  says: 'handed_over' | 'received' | 'cancel' | 'problem' | null;
  /** The time of its last word, also of one taken back; null when it never said any. */
  at: number | null;
  cancelAt: number | null;
  active: boolean;
  /** The last hour in which its workspace was read-only or shut; null when never. */
  quietFrom: number | null;
}>;

export type DealState = Readonly<{
  state: 'agreed' | 'handed_over' | 'done' | 'cancelled' | 'disputed';
  why: null | 'no_answer' | 'party_gone';
}>;

const DAY = 86_400_000;
const ANSWER = 14 * DAY;
const YOUNG = 30 * DAY;

const passed = (since: number | null, span: number, now: number) =>
  since === null || now - since >= span;

/**
 * Whether the cancel of `one` stands because `other` did not answer it. A side that says `received`
 * has answered: its agreement is done, and time must not undo that.
 */
function unanswered(one: DealSide, other: DealSide, agreedAt: number, now: number): boolean {
  if (one.says !== 'cancel' || one.cancelAt === null || other.says === 'received') return false;
  if (other.at !== null && other.active) return false;
  return (
    passed(one.cancelAt, ANSWER, now) &&
    passed(other.quietFrom, ANSWER, now) &&
    (!other.active || passed(agreedAt, YOUNG, now))
  );
}

function cancelledWhy(
  seller: DealSide | null,
  buyer: DealSide | null,
  agreedAt: number,
  handedOverAt: number | null,
  now: number,
): DealState['why'] | undefined {
  if (seller?.says === 'cancel' && buyer?.says === 'cancel') return null;
  if ((seller?.says === 'cancel' && !buyer) || (buyer?.says === 'cancel' && !seller)) {
    return 'party_gone';
  }
  if (handedOverAt !== null || !seller || !buyer) return undefined;
  const stands =
    unanswered(seller, buyer, agreedAt, now) || unanswered(buyer, seller, agreedAt, now);
  return stands ? 'no_answer' : undefined;
}

/**
 * Where an agreement stands at `now`. It is worked out of what is given and remembers nothing: time
 * alone never leads back from an end, but a `quietFrom` that moves on, or a side that is deleted, can.
 * So a caller keeps the first `cancelled` or `done` it is told and asks no more.
 */
export function dealState(
  seller: DealSide | null,
  buyer: DealSide | null,
  agreedAt: number,
  handedOverAt: number | null,
  now: number,
): DealState {
  if (seller?.says === 'problem' || buyer?.says === 'problem') {
    return { state: 'disputed', why: null };
  }
  const why = cancelledWhy(seller, buyer, agreedAt, handedOverAt, now);
  if (why !== undefined) return { state: 'cancelled', why };
  const waited =
    handedOverAt !== null &&
    passed(handedOverAt, ANSWER, now) &&
    passed(buyer?.quietFrom ?? null, ANSWER, now);
  if (buyer?.says === 'received' || waited) return { state: 'done', why: null };
  return { state: handedOverAt !== null ? 'handed_over' : 'agreed', why: null };
}
