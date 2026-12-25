// The truth of the model: one TikTok account as it really is, and what the platform answers when it is
// asked. Our side (`books.ts`) gets a `Platform` only as `Answers`; everything else here is for the events
// and for counting afterwards, never for a rule. Times are minutes since the start of the history.
import type { TransferEntry } from '../../../../src/advertising/managed/deposit-match.ts';

export const HOUR = 60;
export const DAY = 24 * HOUR;

/** How the platform takes the next transfer. `movesAt` null: it never moves. */
export interface Plan {
  answer: 'done' | 'refused' | 'none';
  movesAt: number | null;
  /** When the list has it, counted from the movement. */
  listedAfter: number;
  /** The entry's time lies this much before the movement. */
  early: number;
  /** In: `inside` the amount or on `top` of it. Back: that much less returns to us, by either. */
  tax: { how: 'inside' | 'top'; percent: number } | null;
}

/** The third kind of tax: TikTok takes it out of the balance by what was spent, and no figure has it. */
export interface BalanceTax {
  minor: number;
  /** Taken this long after the spending. */
  after: number;
  /** The balance that is read still holds it for so long after it was taken. */
  heldFor: number;
  /** The list has it as an entry of an unclear type, this long after; null: never. */
  listedAfter: number | null;
}

/** All that our side can ever learn of an account. */
export interface Answers {
  readonly id: string;
  readBalance(): number;
  /** The platform says that it suspended the account; its balance then reads 0. */
  readonly suspended: boolean;
  /** The spending in the figures by now, up to 24 hours late. */
  figures(monthStart: number): { totalMinor: number; monthMinor: number };
  /** The spending known through a day (`YYYY-MM-DD`), and whether every day up to it is settled. */
  figuresThrough(day: string): { minor: number; settled: boolean };
  /** Null: the reading broke off. `from` and the entries' times are instants. */
  list(from: string): TransferEntry[] | null;
  /** `request`: our row. */
  transfer(deltaMinor: number, request: string): Plan['answer'];
  /** What staff see on TikTok's own page: whose money moved, and for which row of ours. */
  page(): { id: string; ours: boolean; request: string | null }[];
}

export interface Entry {
  id: string;
  at: number;
  deltaMinor: number;
  outMinor: number;
  /** TikTok says that its type is a transfer. */
  clear: boolean;
  /** Money that went between us and the account; false: spending or a credit. */
  ours: boolean;
  /** The row of ours it was sent for; null: by hand, or no transfer. */
  request: string | null;
  /** What our row asked for, 0 when there is none. */
  askedMinor: number;
  listedAt: number;
  /** How long the list could not be read, before the money moved. */
  darkBefore: number;
  /** An answer of the list had it: from then on our side can know of it. */
  shown: boolean;
}

/** What a transfer changes in the account, and what it costs or brings us. */
function moved(deltaMinor: number, tax: Plan['tax']): { arrives: number; outMinor: number } {
  const minor = Math.floor((Math.abs(deltaMinor) * (tax?.percent ?? 0)) / 100);
  const inside = deltaMinor > 0 && tax?.how === 'inside';
  if (inside) return { arrives: deltaMinor - minor, outMinor: deltaMinor };
  return { arrives: deltaMinor, outMinor: deltaMinor + minor };
}

export class Platform implements Answers {
  now = 0;
  balanceMinor = 0;
  suspended = false;
  spentMinor = 0;
  /** What really left us for this account, less what really came back. */
  outMinor = 0;
  /** What ever went in, tax included; never lowered. */
  inMinor = 0;
  /** What arrived in the account of our money, less what left it for us. */
  arrivedMinor = 0;
  /** What TikTok gave as a credit. */
  creditMinor = 0;
  /** The tax that was taken out of the balance, each with its minute. */
  readonly taken: { at: number; minor: number; heldUntil: number }[] = [];
  /** Somebody moved money by hand, TikTok gave a credit, or it suspended the account. */
  touched = false;
  darkUntil = 0;
  darkTotal = 0;
  readonly entries: Entry[] = [];
  /** What the next transfers meet; empty: done at once and listed at once. */
  plans: Plan[] = [];
  private pending: { at: number; deltaMinor: number; plan: Plan; request: string }[] = [];
  private spending: { at: number; knownAt: number; minor: number }[] = [];
  private lifts: { at: number; keepsPercent: number }[] = [];
  private taxes: { at: number; tax: BalanceTax }[] = [];

  constructor(
    readonly id: string,
    private readonly instant: (minute: number) => string,
    private readonly read: () => void,
  ) {}

  readBalance(): number {
    this.read();
    return this.balance();
  }

  /** As the platform shows it: nothing of a suspended account, and tax that it took still in it for a while. */
  balance(): number {
    return this.suspended ? 0 : this.balanceMinor + this.heldSince(this.now);
  }

  /** The tax taken by then that a reading of that minute still shows. */
  heldSince(minute: number): number {
    const held = this.taken.filter((one) => one.at <= minute && one.heldUntil > minute);
    return held.reduce((sum, one) => sum + one.minor, 0);
  }

  figures(monthStart: number) {
    let totalMinor = 0;
    let monthMinor = 0;
    for (const day of this.spending) {
      if (day.knownAt > this.now) continue;
      totalMinor += day.minor;
      if (day.at >= monthStart) monthMinor += day.minor;
    }
    return { totalMinor, monthMinor };
  }

  figuresThrough(day: string) {
    const dayOf = (minute: number) => this.instant(minute).slice(0, 10);
    const until = this.spending.filter((one) => dayOf(one.at) <= day);
    const known = until.filter((one) => one.knownAt <= this.now);
    return {
      minor: known.reduce((sum, one) => sum + one.minor, 0),
      settled: dayOf(this.now - DAY) > day && known.length === until.length,
    };
  }

  /** Really spent since then, whatever the figures say. */
  spentSince(minute: number): number {
    return this.spending.reduce((sum, one) => (one.at >= minute ? sum + one.minor : sum), 0);
  }

  list(from: string): TransferEntry[] | null {
    if (this.now < this.darkUntil) return null;
    const listed = this.entries.filter(
      (entry) => entry.listedAt <= this.now && this.instant(entry.at) >= from,
    );
    return listed.map((entry) => {
      entry.shown = true;
      return {
        id: entry.id,
        accountId: this.id,
        deltaMinor: entry.deltaMinor,
        outOfCenterMinor: entry.outMinor,
        at: this.instant(entry.at),
        transfer: entry.clear,
      };
    });
  }

  page() {
    return this.entries;
  }

  transfer(deltaMinor: number, request: string): Plan['answer'] {
    // A transfer the platform cannot do leaves the plan for the next one.
    if (this.suspended || (deltaMinor < 0 && this.balanceMinor + deltaMinor < 0)) return 'refused';
    const plan = this.plans.shift() ?? {
      answer: 'done',
      movesAt: this.now,
      listedAfter: 0,
      early: 0,
      tax: null,
    };
    if (plan.answer === 'refused') return 'refused';
    if (plan.movesAt !== null) {
      this.pending.push({ at: plan.movesAt, deltaMinor, plan, request });
    }
    this.moveTo(this.now);
    return plan.answer;
  }

  /** The next instant at which something happens here by itself. */
  nextAt(): number {
    const times = [...this.pending, ...this.lifts, ...this.taxes].map((one) => one.at);
    return Math.min(...times, Number.POSITIVE_INFINITY);
  }

  moveTo(now: number): void {
    this.now = now;
    for (const { keepsPercent } of this.lifts.filter((one) => one.at <= now)) {
      this.suspended = false;
      this.balanceMinor -= Math.floor((Math.max(0, this.balanceMinor) * keepsPercent) / 100);
    }
    this.lifts = this.lifts.filter((one) => one.at > now);
    for (const { tax } of this.taxes.filter((one) => one.at <= now)) {
      this.balanceMinor -= tax.minor;
      this.taken.push({ at: now, minor: tax.minor, heldUntil: now + tax.heldFor });
      if (tax.listedAfter !== null) this.unclear(-tax.minor, tax.listedAfter);
    }
    this.taxes = this.taxes.filter((one) => one.at > now);
    const due = this.pending.filter((one) => one.at <= now);
    this.pending = this.pending.filter((one) => one.at > now);
    for (const { deltaMinor, plan, request } of due) {
      this.move(deltaMinor, plan, { clear: true, request, askedMinor: deltaMinor });
    }
  }

  /** What is still to go in for transfers that got through, tax included. */
  comingMinor(): number {
    const ins = this.pending.filter((one) => one.deltaMinor > 0);
    return ins.reduce((sum, one) => sum + moved(one.deltaMinor, one.plan.tax).outMinor, 0);
  }

  /** What our rows asked for with each of them. */
  comingAsked(): number[] {
    return this.pending.flatMap((one) => (one.deltaMinor > 0 ? one.deltaMinor : []));
  }

  /** What of it will lie in the account, when all of it still can. */
  arrivingMinor(): number {
    const ins = this.pending.filter((one) => one.deltaMinor > 0);
    return ins.reduce((sum, one) => sum + moved(one.deltaMinor, one.plan.tax).arrives, 0);
  }

  private move(
    deltaMinor: number,
    how: Pick<Plan, 'listedAfter' | 'early' | 'tax'>,
    whose: Pick<Entry, 'clear' | 'request' | 'askedMinor'>,
  ): boolean {
    if (deltaMinor < 0 && this.balanceMinor + deltaMinor < 0) return false;
    const { arrives, outMinor } = moved(deltaMinor, how.tax);
    this.balanceMinor += arrives;
    this.arrivedMinor += arrives;
    this.outMinor += outMinor;
    this.inMinor += Math.max(0, outMinor);
    this.enter({ deltaMinor: arrives, outMinor, ours: true, ...whose }, how);
    return true;
  }

  /** Somebody moves money between us and the account without our jobs; false: not so much is there. */
  byHand(deltaMinor: number, listedAfter: number, clear: boolean): boolean {
    const how = { listedAfter, early: 0, tax: null };
    const done = this.move(deltaMinor, how, { clear, request: null, askedMinor: 0 });
    if (done) this.touched = true;
    return done;
  }

  /** An entry of the list, whatever stands behind it. */
  enter(
    what: Pick<Entry, 'deltaMinor' | 'outMinor' | 'clear' | 'ours' | 'request' | 'askedMinor'>,
    how: { listedAfter: number; early: number },
  ): void {
    this.entries.push({
      ...what,
      id: `${this.id}-t${this.entries.length + 1}`,
      at: this.now - how.early,
      listedAt: this.now + how.listedAfter,
      darkBefore: this.darkTotal,
      shown: false,
    });
  }

  spend(minor: number, knownAt: number, tax: BalanceTax | null = null): void {
    this.balanceMinor -= minor;
    this.spentMinor += minor;
    this.spending.push({ at: this.now, knownAt, minor });
    if (tax) this.taxes.push({ at: this.now + tax.after, tax });
    this.moveTo(this.now);
  }

  /** An entry of an unclear type that is no money of ours: spending below 0, a credit above. */
  unclear(minor: number, listedAfter: number): void {
    const whose = { clear: false, ours: false, request: null, askedMinor: 0 };
    this.enter({ deltaMinor: minor, outMinor: minor, ...whose }, { listedAfter, early: 0 });
  }

  /** TikTok gives an advertising credit. */
  credit(minor: number, listedAfter: number): void {
    this.balanceMinor += minor;
    this.creditMinor += minor;
    this.touched = true;
    this.unclear(minor, listedAfter);
  }

  /** The oldest spending that no figure shows is in them from now on. */
  report(minor: number): void {
    const next = this.spending.find((day) => day.knownAt > this.now && day.minor === minor);
    if (!next) throw new Error('no such spending waits for the figures');
    next.knownAt = this.now;
  }

  /** The platform shows no balance and takes no transfer until it lifts that, if ever, and keeps a part. */
  suspend(liftAt: number | null, keepsPercent = 0): void {
    this.suspended = true;
    this.touched = true;
    if (liftAt !== null) this.lifts.push({ at: liftAt, keepsPercent });
  }

  goDark(minutes: number): void {
    const until = this.now + minutes;
    this.darkTotal += Math.max(0, until - Math.max(this.darkUntil, this.now));
    this.darkUntil = Math.max(this.darkUntil, until);
  }
}
