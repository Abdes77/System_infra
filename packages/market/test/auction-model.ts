// The second model of an auction: the rules of an auction written down once more, apart from the
// code of the package. It imports nothing. It keeps the plan and the whole list of what happened, and
// reads every answer out of that list again each time; nothing is carried along between two answers.

export type ModelSteps =
  | { kind: 'fixed'; step: number }
  | { kind: 'table'; rows: { from: number; step: number }[] };

export type ModelPlan = {
  startsAt: number;
  endsAt: number;
  start: number;
  reserve: number | null;
  steps: ModelSteps;
  currency: string;
  seller: string;
};

export type ModelPhase = 'planned' | 'open' | 'closed' | 'cancelled';

export type ModelBid = { by: string; amount: number; currency: string };

export type ModelRefusal =
  | 'not_open'
  | 'too_late'
  | 'own_listing'
  | 'currency'
  | 'too_low'
  | 'too_high';

type Happened =
  | { what: 'accepted'; by: string; amount: number; at: number }
  | { what: 'stopped'; ms: number };

/** The last two minutes, in which a bid moves the end. */
const LATE = 2 * 60 * 1000;
const MOST_MOVES = 60;
const LARGEST = 10 ** 12;

export class ModelAuction {
  readonly #plan: ModelPlan;
  readonly #happened: Happened[] = [];
  phase: ModelPhase = 'planned';

  constructor(plan: ModelPlan) {
    this.#plan = plan;
  }

  /** The accepted bid with the highest amount. */
  #best(): { by: string; amount: number } | null {
    let best: { by: string; amount: number } | null = null;
    for (const h of this.#happened) {
      if (h.what === 'accepted' && (best === null || h.amount > best.amount)) {
        best = { by: h.by, amount: h.amount };
      }
    }
    return best;
  }

  /** Who gave the highest accepted bid. */
  leader(): string | null {
    return this.#best()?.by ?? null;
  }

  /**
   * The end and how often a bid moved it, from the planned end through everything that happened. A stop
   * moves the end by its length and is no extension. A bid moves it to two minutes after the bid when
   * that is later than the end, at most 60 times.
   */
  end(): { at: number; moves: number } {
    let at = this.#plan.endsAt;
    let moves = 0;
    for (const h of this.#happened) {
      if (h.what === 'stopped') {
        at += h.ms;
      } else if (moves < MOST_MOVES && h.at + LATE > at) {
        at = h.at + LATE;
        moves += 1;
      }
    }
    return { at, moves };
  }

  /** The start price without a bid; else the highest bid and the step of the row it falls in. */
  lowestNext(): number {
    const best = this.#best();
    if (best === null) return this.#plan.start;
    const { steps } = this.#plan;
    if (steps.kind === 'fixed') return best.amount + steps.step;
    const reachedRows = steps.rows.filter((row) => row.from <= best.amount);
    const row = reachedRows[reachedRows.length - 1];
    if (row === undefined) throw new Error('the first row of a table starts at 0');
    return best.amount + row.step;
  }

  /** The first reason, in the order of the rules, for which a bid is refused. */
  #refusal(bid: ModelBid, now: number): ModelRefusal | null {
    const reasons: [ModelRefusal, boolean][] = [
      ['not_open', this.phase !== 'open' || now < this.#plan.startsAt],
      ['too_late', now >= this.end().at],
      ['own_listing', bid.by === this.#plan.seller],
      ['currency', bid.currency !== this.#plan.currency],
      ['too_low', bid.amount < this.lowestNext()],
      ['too_high', bid.amount > LARGEST],
    ];
    return reasons.find(([, holds]) => holds)?.[0] ?? null;
  }

  /** Takes the bid, or says why not. A refused bid leaves no trace. */
  bid(bid: ModelBid, now: number): ModelRefusal | null {
    const refusal = this.#refusal(bid, now);
    if (refusal === null) {
      this.#happened.push({ what: 'accepted', by: bid.by, amount: bid.amount, at: now });
    }
    return refusal;
  }

  /** A stop of `ms` milliseconds of the running auction. */
  stop(ms: number): void {
    this.#happened.push({ what: 'stopped', ms });
  }

  /** What others are told of the reserve: that there is none, or whether it is reached. */
  reserveWord(): 'none' | 'reached' | 'not_yet' {
    const { reserve } = this.#plan;
    if (reserve === null) return 'none';
    const best = this.#best();
    return best !== null && best.amount >= reserve ? 'reached' : 'not_yet';
  }

  /** Whether the highest bid is at or above a reserve that there is; without one nothing is reached. */
  reached(): boolean {
    return this.reserveWord() === 'reached';
  }

  /** Everything others read. */
  told(): { high: number | null; bids: number; reserve: string; endsAt: number } {
    return {
      high: this.#best()?.amount ?? null,
      bids: this.#happened.filter((h) => h.what === 'accepted').length,
      reserve: this.reserveWord(),
      endsAt: this.end().at,
    };
  }

  /** How it came out. */
  outcome(): 'no_bids' | 'sold' | 'not_reached' {
    if (this.#best() === null) return 'no_bids';
    return this.reserveWord() === 'not_yet' ? 'not_reached' : 'sold';
  }
}
