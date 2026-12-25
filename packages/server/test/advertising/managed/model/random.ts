// Random histories of one TikTok account (Q41.1282): up to 60 days, most of them over a month's turn.
// A history is plain data, so fast-check can shrink it; `runHistory` plays it with the rules it is given.
import * as fc from 'fast-check';
import { isOwn } from './books.ts';
import { type BalanceTax, DAY, HOUR, type Plan } from './platform.ts';
import type { Rules } from './rules.ts';
import { type Account, World, type Wrong } from './world.ts';

const minor = (min: number, max: number) => fc.integer({ min, max });
const hours = (min: number, max: number) => fc.integer({ min, max }).map((n) => n * HOUR);
const often = <T>(weight: number, arbitrary: fc.Arbitrary<T>) => ({ weight, arbitrary });

/** Listed at once, within hours, or up to 5 days late. */
const listedAfter = fc.oneof(
  often(5, fc.constant(0)),
  often(3, hours(1, 24)),
  often(2, hours(24, 120)),
);
const early = fc.oneof(often(3, fc.constant(0)), often(1, minor(1, 9)));
const tax = fc.oneof(
  often(3, fc.constant(null)),
  often(
    1,
    fc.record({ how: fc.constantFrom('inside' as const, 'top' as const), percent: minor(1, 25) }),
  ),
);
const answer = fc.record({
  how: fc.oneof(
    often(9, fc.constant('given' as const)),
    often(3, fc.constant('refused' as const)),
    often(3, fc.constant('lost' as const)),
    often(3, fc.constant('lost_and_never_done' as const)),
    often(3, fc.constant('late' as const)),
  ),
  late: hours(1, 120),
  listedAfter,
  early,
  tax,
});
/** Tax that TikTok takes out of the balance, by what was spent: the same day or up to 3 days later. */
const balanceTax = fc.oneof(
  often(1, fc.constant(null)),
  often(
    2,
    fc.record({
      percent: minor(0, 11),
      after: hours(0, 72),
      heldFor: fc.oneof(often(3, fc.constant(0)), often(1, hours(1, 72))),
      listedAfter: fc.oneof(often(4, fc.constant(null)), often(1, hours(0, 24))),
    }),
  ),
);
type Answer = typeof answer extends fc.Arbitrary<infer T> ? T : never;

const event = fc.oneof(
  often(3, fc.record({ kind: fc.constant('paid' as const), minor: minor(10, 200) })),
  often(
    8,
    // `listed`: TikTok's list names it as an unclear entry at once, before any figure shows it.
    fc.record({
      kind: fc.constant('spent' as const),
      percent: minor(10, 100),
      lag: fc.oneof(often(1, hours(0, 24)), often(1, fc.constant(DAY))),
      listed: fc.oneof(often(5, fc.constant(false)), often(1, fc.constant(true))),
      tax: balanceTax,
    }),
  ),
  often(4, fc.constant({ kind: 'job' as const })),
  often(1, fc.constant({ kind: 'reading' as const })),
  often(1, fc.constant({ kind: 'list' as const })),
  often(1, fc.record({ kind: fc.constant('dark' as const), minutes: hours(1, 40) })),
  often(
    2,
    // `same`: the amount of our last deposit, so that the list holds two alike.
    fc.record({
      kind: fc.constant('by_hand' as const),
      minor: minor(1, 80),
      back: fc.boolean(),
      same: fc.boolean(),
      clear: fc.boolean(),
      listedAfter,
    }),
  ),
  often(1, fc.record({ kind: fc.constant('credit' as const), minor: minor(1, 40), listedAfter })),
  often(
    2,
    fc.record({
      kind: fc.constant('twice' as const),
      minor: minor(5, 60),
      back: fc.boolean(),
      apart: minor(1, 9),
    }),
  ),
  often(3, fc.record({ kind: fc.constant('back' as const), minor: fc.option(minor(1, 100)) })),
  often(
    2,
    fc.record({
      kind: fc.constant('suspended' as const),
      lift: fc.oneof(often(9, hours(24, 480)), often(1, fc.constant(null))),
      keepsPercent: fc.oneof(often(1, fc.constant(0)), often(1, minor(1, 100))),
    }),
  ),
  often(
    3,
    fc.record({
      kind: fc.constant('written_off' as const),
      percent: fc.constantFrom(100, 100, 50),
    }),
  ),
);
type Event = typeof event extends fc.Arbitrary<infer T> ? T : never;

export const history = fc.record({
  /** Days from the start to the first turn of the month. */
  turnAfter: minor(3, 27),
  limitMinor: minor(30, 250),
  needMinor: minor(20, 200),
  minInMinor: fc.constantFrom(null, 10),
  staffDays: minor(1, 3),
  paidMinor: minor(20, 200),
  answers: fc.array(answer, { maxLength: 16, size: 'max' }),
  events: fc.array(fc.tuple(minor(1, 30 * HOUR), event), {
    minLength: 1,
    maxLength: 40,
    size: 'max',
  }),
});
export type History = typeof history extends fc.Arbitrary<infer T> ? T : never;

export interface Played {
  /** What went wrong, each kind once. */
  wrong: Set<Wrong>;
  /** How often each kind of event really happened, by its name. */
  kinds: Map<string, number>;
  /** How far tax that no list had shown yet took us above what was received and our cost (TADM-F7). */
  unlistedTax: number;
  /**
   * The truth at the end: really spent and still there. `mostEver`: how far the two together ever were above the
   * money paid until then; 0 or below when the customer never got more than it paid.
   */
  readonly truth: { spentMinor: number; balanceMinor: number; mostEver: number };
}

const MINUTE_MS = 60_000;
const FIRST_OF_MONTH = Date.UTC(2027, 0, 1);
const DAILY = 4 * HOUR;
/** The balance is read once more late in the day, so the reading that is kept of a day is a late one. */
const EVENING = 23 * HOUR;
/** Quiet days at the end, so that what must happen within 8 days can be seen missing. */
const AFTER = 10 * DAY;
/** Nothing moves later than this after it was sent. */
const SETTLED = 5 * DAY + HOUR;

export function runHistory(given: History, rules: Rules): Played {
  const run = new Run(given, rules);
  for (const [wait, one] of given.events) run.play(wait, one);
  run.moveTo(run.world.now() + AFTER);
  return run;
}

class Run implements Played {
  readonly wrong = new Set<Wrong>();
  readonly kinds = new Map<string, number>();
  unlistedTax = 0;
  readonly truth = { spentMinor: 0, balanceMinor: 0, mostEver: Number.NEGATIVE_INFINITY };
  readonly world: World;
  private readonly account: Account;
  private readonly answers: Answer[];
  private daily = DAILY;
  private evening = EVENING;

  constructor(
    private readonly given: History,
    rules: Rules,
  ) {
    this.world = new World(rules, FIRST_OF_MONTH - given.turnAfter * DAY * MINUTE_MS);
    this.world.receivedMinor = given.paidMinor;
    this.account = this.world.account('one');
    this.answers = [...given.answers];
  }

  private happened(kind: string): void {
    this.kinds.set(kind, (this.kinds.get(kind) ?? 0) + 1);
  }

  private count(sent: boolean): void {
    const { spentMinor, balanceMinor } = this.account.platform;
    const above = spentMinor + balanceMinor - this.world.receivedMinor;
    const mostEver = Math.max(this.truth.mostEver, above);
    Object.assign(this.truth, { spentMinor, balanceMinor, mostEver });
    if (sent) {
      const { over, out, unlistedTax } = this.world.bounds();
      if (over) this.wrong.add('over');
      if (out) this.wrong.add('out');
      this.unlistedTax = Math.max(this.unlistedTax, unlistedTax);
    }
    for (const wrong of this.account.count(this.given, sent)) this.wrong.add(wrong);
  }

  /** One claim, right after a reading; the platform takes it as the next answer of the history says. */
  private claim(send: () => number): number {
    const { books, platform } = this.account;
    const [next] = this.answers;
    platform.plans = next ? [planOf(next, this.world.now())] : [];
    const sent = this.account.claim(this.given.limitMinor, send);
    if (sent !== 0) {
      this.happened(sent > 0 ? 'sent_in' : 'sent_back');
      const refused = books.rows.at(-1)?.state === 'failed';
      const cannot = platform.plans.length > 0 || (refused && next?.how !== 'refused');
      if (!cannot) this.answers.shift();
      this.happened(cannot ? 'answer_cannot' : `answer_${next?.how ?? 'given'}`);
      const moves = !refused && next?.how !== 'lost_and_never_done';
      const minor = Math.floor((Math.abs(sent) * (next?.tax?.percent ?? 0)) / 100);
      if (moves && minor > 0) this.happened(sent < 0 ? 'tax_back' : `tax_${next?.tax?.how}`);
    }
    this.count(sent > 0);
    return sent;
  }

  private job(): void {
    const { needMinor, limitMinor, minInMinor } = this.given;
    this.claim(() => this.account.books.run(needMinor, limitMinor, minInMinor));
  }

  private list(): void {
    if (this.account.books.list()) this.account.books.judge();
  }

  /** Time passes; what is due in it happens at its minute: the platform's late moves, the looks, the day. */
  moveTo(to: number): void {
    const { world, account, given } = this;
    const { books, platform } = account;
    while (world.now() < to) {
      const again = books.listOwed ? platform.darkUntil : Number.POSITIVE_INFINITY;
      const own = Math.min(this.daily, this.evening);
      const next = Math.min(to, own, books.nextLookAt(), platform.nextAt(), again);
      const { suspended } = platform;
      const { to: turn } = world.month(world.now());
      world.moveTo(next);
      if (suspended && !platform.suspended) this.happened('lifted');
      if (next >= turn) this.happened('month_turned');
      if (books.nextLookAt() <= next) books.look();
      if (books.listOwed && platform.darkUntil <= next) this.list();
      if (next === this.daily) {
        this.daily += DAY;
        books.read();
        if (account.leaves()) this.wrong.add('left');
        this.list();
        books.staff(SETTLED, given.staffDays * DAY);
        if (account.loses(() => books.writeOffByJob()) > 0) this.happened('written_off_by_job');
        this.job();
      }
      if (next === this.evening) {
        this.evening += DAY;
        books.read();
      }
      this.count(false);
    }
  }

  play(wait: number, one: Event): void {
    this.moveTo(this.world.now() + wait);
    if (this.does(one)) this.happened(one.kind);
    this.count(false);
  }

  /** False: it could not happen, so it does not count as an event. */
  private does(one: Event): boolean {
    const { world, given } = this;
    const { books, platform } = this.account;
    const balance = platform.balance();
    switch (one.kind) {
      case 'paid':
        world.receivedMinor += one.minor;
        return true;
      case 'spent': {
        const minor = Math.ceil((balance * one.percent) / 100);
        if (minor <= 0) return false;
        const taken = Math.floor((minor * (one.tax?.percent ?? 0)) / 100);
        const tax: BalanceTax | null = one.tax && taken > 0 ? { ...one.tax, minor: taken } : null;
        if (tax) {
          this.happened('tax_balance');
          if (tax.heldFor > 0) this.happened('tax_balance_held');
          if (tax.listedAfter !== null) this.happened('tax_balance_listed');
          const { to } = world.month(world.now());
          if (world.now() + tax.after >= to) this.happened('tax_balance_after_the_turn');
        }
        platform.spend(minor, world.now() + one.lag, tax);
        if (one.listed) {
          platform.unclear(-minor, 0);
          this.happened('spent_and_listed');
        }
        return true;
      }
      case 'job':
        this.job();
        return true;
      case 'reading':
        books.read();
        return true;
      case 'list':
        this.list();
        return true;
      case 'dark':
        platform.goDark(one.minutes);
        return true;
      case 'by_hand': {
        const last = books.rows.findLast(isOwn)?.deltaMinor ?? 0;
        const minor = one.same && last !== 0 ? Math.abs(last) : one.minor;
        if (!platform.byHand(one.back ? -minor : minor, one.listedAfter, one.clear)) return false;
        this.happened(one.clear ? 'by_hand_clear' : 'by_hand_unclear');
        return true;
      }
      case 'credit':
        platform.credit(one.minor, one.listedAfter);
        return true;
      case 'twice': {
        const send = () => {
          books.read();
          if (one.back) return books.sendBack({ how: 'amount', minor: one.minor });
          return books.sendIn(platform.balance() + one.minor, given.limitMinor, given.minInMinor);
        };
        const first = this.claim(send);
        this.moveTo(world.now() + one.apart);
        const second = this.claim(send);
        return first !== 0 && first === second;
      }
      case 'back': {
        books.read();
        const ask =
          one.minor === null
            ? ({ how: 'all' } as const)
            : ({ how: 'amount', minor: one.minor } as const);
        return this.claim(() => books.sendBack(ask)) !== 0;
      }
      case 'suspended':
        if (platform.suspended) return false;
        platform.suspend(one.lift === null ? null : world.now() + one.lift, one.keepsPercent);
        return true;
      case 'written_off': {
        books.read();
        const minor = Math.ceil((books.mayWriteOff() * one.percent) / 100);
        if (minor <= 0) return false;
        this.account.loses(() => {
          books.writeOff(minor);
          return minor;
        });
        // What that frees is sent at once, also while figures are still late.
        this.job();
        return true;
      }
    }
  }
}

function planOf(next: Answer, now: number): Plan {
  const { how, late, listedAfter: after, early: before, tax: taken } = next;
  const plan = { listedAfter: after, early: before, tax: taken };
  if (how === 'given') return { ...plan, answer: 'done', movesAt: now };
  if (how === 'refused') return { ...plan, answer: 'refused', movesAt: null };
  if (how === 'lost') return { ...plan, answer: 'none', movesAt: now };
  if (how === 'late') return { ...plan, answer: 'none', movesAt: now + late };
  return { ...plan, answer: 'none', movesAt: null };
}
