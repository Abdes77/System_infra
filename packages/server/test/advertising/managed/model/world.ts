// One tenant with its payments and a list of TikTok accounts: the truth (`platform.ts`) beside what we know
// (`books.ts`). Whoever drives it says what happens at which minute. Only the counts look at both sides;
// they compare with what is really there, not with what a rule answered.
import { Books, isOpen, isSilent, type Row, type Tenant } from './books.ts';
import { DAY, type Entry, HOUR, Platform } from './platform.ts';
import type { Rules } from './rules.ts';

/** What must never happen (Q41.1282); every count is 0 with the real rules. */
export const wrongs = ['over', 'starved', 'loss_stands', 'unseen', 'over_month'] as const;
export type Wrong = (typeof wrongs)[number];

const sum = (amounts: readonly number[]) => amounts.reduce((all, one) => all + one, 0);
/** A condition must hold this long without a break before it counts. */
class Since {
  private from: number | null = null;
  constructor(private readonly minutes: number) {}
  /** Whether it held long enough at `now`. */
  holds(is: boolean, now: number): boolean {
    this.from = is ? (this.from ?? now) : null;
    return this.from !== null && now - this.from >= this.minutes;
  }
}

export class Account {
  readonly platform: Platform;
  readonly books: Books;
  /** What left for this account and nobody could know of when the last deposit was claimed. */
  private unforeseen = 0;
  /** Really used up at the last reading of the old month, as the rule may take it for the new one. */
  private monthBase = { month: '', old: 0, now: 0 };
  private overMonth = false;
  private readonly starved = new Since(3 * DAY);
  private readonly lossStands = new Since(8 * DAY);

  constructor(
    readonly name: string,
    private readonly world: World,
  ) {
    this.platform = new Platform(
      name,
      world.instant,
      (minor) => {
        this.unforeseen += minor;
      },
      () => this.noteReading(),
    );
    this.platform.now = world.now();
    this.books = new Books(world, this.platform);
  }

  /** What went in or still will, and stands in no row. */
  private withoutRow(): number {
    const rows = this.books.rows.filter(
      (row) =>
        row.deltaMinor > 0 &&
        row.cause !== 'loss' &&
        !(row.state === 'failed' && row.failedHow !== 'silence'),
    );
    const inRows = sum(rows.map((row) => Math.max(row.deltaMinor, row.movedMinor ?? 0)));
    return Math.max(0, this.platform.inMinor + this.platform.comingMinor() - inRows);
  }

  /** The entries no answer of the list had yet, whatever the rules did with those it had. */
  private unread(): Entry[] {
    return this.platform.entries.filter((entry) => !entry.shown);
  }

  /** What TikTok kept of money back whose entry nobody has read. */
  private keptUnread(): number {
    const back = this.unread().filter((entry) => entry.ours && entry.deltaMinor < 0);
    return sum(back.map((entry) => entry.outMinor - entry.deltaMinor));
  }

  /**
   * Money put in by hand that the list had, as long as it did not have a deposit of ours of the same amount:
   * which of the two an entry is cannot be told, so our row may take the wrong one.
   */
  private mistakable(): number {
    const { entries } = this.platform;
    const byHand = entries
      .filter((entry) => entry.shown && entry.ours && entry.clear && entry.request === null)
      .map((entry) => entry.outMinor);
    const own = [...this.unread().map((entry) => entry.askedMinor), ...this.platform.comingAsked()];
    const alike = own.filter((asked) => {
      const at = asked > 0 ? byHand.indexOf(asked) : -1;
      if (at >= 0) byHand.splice(at, 1);
      return at >= 0;
    });
    return sum(alike);
  }

  /**
   * What went in beyond what we asked for (by hand, tax on top) and no answer of the list had. A deposit of
   * our own is never among it: we know that we asked for it.
   */
  private inUnread(): number {
    const { platform } = this;
    const beyond = this.unread().map(({ ours, outMinor, askedMinor }) =>
      ours && outMinor > 0 ? outMinor - askedMinor : 0,
    );
    const comingBeyond = platform.comingMinor() - sum(platform.comingAsked());
    return sum(beyond) + comingBeyond + this.mistakable();
  }

  /** The spending in the figures and what really lies there: nobody may count less as put in. */
  private visible(): number {
    const month = this.world.month(this.world.now()).from;
    return this.platform.figures(month).totalMinor + this.platform.balance();
  }

  private limits(limitMinor: number): number {
    // The 7 days that are needed may reach into the next month: its limit counts too.
    const { to } = this.world.month(this.world.now());
    return limitMinor * (this.world.now() + 7 * DAY > to ? 2 : 1);
  }

  /**
   * After a claim: really spent this month and still there or on its way, against the limit. Only as long as
   * nothing but our own deposits and spending touched the account: a credit is not the customer's money, and a
   * suspension, a transfer by hand, a write-off or money back that moved after it was called silent can make
   * the base of a month too high (TADM-F20).
   */
  private passes(limitMinor: number): boolean {
    const { platform, books } = this;
    const lateBack = books.rows.some(
      (row) =>
        row.deltaMinor < 0 &&
        platform.entries.some(
          (entry) => entry.request === row.id && entry.at >= row.sentMinute + DAY - HOUR,
        ),
    );
    if (platform.touched || lateBack || books.rows.some((row) => row.cause === 'loss')) {
      return false;
    }
    const { from } = this.world.month(this.world.now());
    const there = platform.balance() + platform.arrivingMinor();
    return platform.spentSince(from) + there > this.limits(limitMinor);
  }

  /** Runs the claim of a deposit: from one in on, only what is unknown at this moment excuses more. */
  claim(limitMinor: number, send: () => number): number {
    const { unforeseen, platform } = this;
    const hidden = Math.max(0, platform.outMinor + platform.comingMinor() - this.visible());
    const unknown = Math.min(this.withoutRow(), this.inUnread()) + this.keptUnread();
    this.unforeseen = Math.min(unknown, hidden);
    const sent = send();
    if (sent <= 0) this.unforeseen = unforeseen;
    else this.overMonth ||= this.passes(limitMinor);
    return sent;
  }

  excused(): number {
    return this.unforeseen;
  }

  /** The list showed the entry of this very row, and no other row of ours took it for its own. */
  private settled(row: Row): boolean {
    const own = this.platform.entries.find((entry) => entry.request === row.id && entry.shown);
    const takers = this.books.rows.filter((one) => one.transactionId === own?.id);
    return own !== undefined && !takers.some((one) => one.sentAt !== null);
  }

  /**
   * An open row holds the account up (Q41.1242) until three complete reads, the last a day after it was
   * sent, did not have it; longer only when the balance says that the money moved.
   */
  private rightlyOpen(row: Row): boolean {
    const { deltaMinor, sentMinute, reads, lastCompleteAt, balanceSince, balanceBefore } = row;
    if (reads < 3 || lastCompleteAt === null || lastCompleteAt < sentMinute + DAY) return true;
    if (balanceSince === null) return false;
    return deltaMinor > 0
      ? balanceSince > balanceBefore
      : balanceSince <= balanceBefore + deltaMinor;
  }

  /** How much of what we count is rightly in doubt: the rules take it against us. */
  private doubt(): number {
    const rows = this.books.rows.filter(
      (row) =>
        ((isOpen(row) || isSilent(row)) && !this.settled(row)) ||
        (row.cause === 'outside' && !row.transfer && row.state === 'done'),
    );
    return (
      sum(rows.map((row) => Math.abs(row.deltaMinor))) +
      sum(this.unread().map((entry) => Math.abs(entry.outMinor)))
    );
  }

  /** What was really given: sent and not returned, or more when TikTok gave a credit. */
  private given(): number {
    const { outMinor, spentMinor } = this.platform;
    return Math.max(outMinor, spentMinor + this.platform.balance());
  }

  private missing(): number {
    return Math.max(0, this.platform.outMinor - this.visible());
  }

  private noteReading(): void {
    const { name } = this.world.month(this.world.now());
    if (name !== this.monthBase.month) {
      this.monthBase = { month: name, old: this.monthBase.now, now: 0 };
    }
    const late =
      this.platform.spentMinor - this.platform.figures(Number.POSITIVE_INFINITY).totalMinor;
    this.monthBase.now = this.given() - this.platform.balance() - late - this.doubt();
  }

  /** Room, need and funds by the truth, less everything that may rightly be held against us. */
  private couldGet(want: { needMinor: number; limitMinor: number; minInMinor: number | null }) {
    const { platform } = this;
    const open = this.books.openRow();
    if (platform.suspended || (open && this.rightlyOpen(open))) return false;
    const balance = platform.balance();
    const doubt = this.doubt();
    const { from } = this.world.month(this.world.now());
    const spent = platform.spentSince(from);
    const usedThisMonth = Math.max(spent, this.given() - balance - this.monthBase.old);
    const room = this.limits(want.limitMinor) - usedThisMonth - balance - doubt;
    const funds = this.world.receivedMinor - this.given() - doubt;
    return want.needMinor > balance && Math.min(room, funds) >= (want.minInMinor ?? 1);
  }

  /** `sent`: a deposit in was claimed at this moment. */
  count(want: Parameters<Account['couldGet']>[0], sent: boolean): Wrong[] {
    const { platform, books, world } = this;
    const now = world.now();
    const found: Wrong[] = [];
    if (this.starved.holds(!sent && this.couldGet(want), now)) found.push('starved');
    const tooMuch = books.lossesMinor() - this.missing() - this.doubt() > 0;
    if (this.lossStands.holds(tooMuch, now)) found.push('loss_stands');
    // From when the list has it: the weekly long look and a day. Hours in the dark do not count.
    const known = new Set(books.rows.map((row) => row.transactionId));
    const unseen = platform.entries.some(
      (entry) =>
        !known.has(entry.id) &&
        now - entry.listedAt - (platform.darkTotal - entry.darkBefore) > 8 * DAY,
    );
    if (unseen) found.push('unseen');
    if (this.overMonth) found.push('over_month');
    return found;
  }
}

export class World implements Tenant {
  receivedMinor = 0;
  readonly accounts = new Map<string, Books>();
  readonly all = new Map<string, Account>();
  private minute = 0;
  private highestLosses = 0;
  private readonly months: { name: string; from: number; to: number }[] = [];

  constructor(
    readonly rules: Rules,
    private readonly startsAt: number,
  ) {
    const start = new Date(startsAt);
    for (let n = 0; n < 6; n += 1) {
      const first = (more: number) =>
        Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + n + more, 1);
      this.months.push({
        name: new Date(first(0)).toISOString().slice(0, 7),
        from: (first(0) - startsAt) / 60_000,
        to: (first(1) - startsAt) / 60_000,
      });
    }
  }

  readonly now = () => this.minute;
  readonly instant = (minute: number) => new Date(this.startsAt + minute * 60_000).toISOString();

  month(minute: number) {
    const month = this.months.find((one) => minute < one.to);
    if (!month) throw new Error('the history is too long');
    return month;
  }

  account(name: string): Account {
    let account = this.all.get(name);
    if (!account) {
      account = new Account(name, this);
      this.all.set(name, account);
      this.accounts.set(name, account.books);
    }
    return account;
  }

  /** Time passes; what the platforms do by themselves happens at its own minute. */
  moveTo(minute: number): void {
    const platforms = [...this.all.values()].map((account) => account.platform);
    while (this.minute < minute) {
      this.minute = Math.min(minute, ...platforms.map((platform) => platform.nextAt()));
      for (const platform of platforms) platform.moveTo(this.minute);
    }
  }

  /** The tenant is deleted: its rows are gone. */
  forget(): void {
    this.all.clear();
    this.accounts.clear();
  }

  outMinor(): number {
    return sum([...this.all.values()].map(({ platform }) => platform.outMinor));
  }

  /** More really sent than paid in, less the highest losses booked so far. */
  over(): boolean {
    const accounts = [...this.all.values()];
    this.highestLosses = Math.max(
      this.highestLosses,
      sum(accounts.map(({ books }) => books.lossesMinor())),
    );
    const excused = sum(accounts.map((account) => account.excused()));
    return this.outMinor() - this.receivedMinor - this.highestLosses - excused > 0;
  }
}
