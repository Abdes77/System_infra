// One tenant with its payments and a list of TikTok accounts: the truth (`platform.ts`) beside what we know
// (`books.ts`). Whoever drives it says what happens at which minute. Only the counts look at both sides;
// they compare with what is really there, not with what a rule answered.
import { Books, isOpen, isOwn, isSilent, type Row, type Tenant } from './books.ts';
import { DAY, type Entry, HOUR, Platform } from './platform.ts';
import type { Rules } from './rules.ts';

/**
 * What must never happen (Q41.1282); every count is 0 with the real rules. `over` and `out` are the two bounds of
 * contract section 6, point 36: what the customer's money pays for, and what leaves our Business Center.
 * `left`: what may still lie at the account is less than what does, or more than what was seen.
 */
export const wrongs = [
  'over',
  'out',
  'starved',
  'loss_stands',
  'unseen',
  'over_month',
  'left',
] as const;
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
  /** The losses that stand, as far as the money was really gone when they were booked. */
  private trueLosses = 0;
  /** Really used up at the last reading of the old month, as the rule may take it for the new one. */
  private monthBase = { month: '', old: 0, now: 0 };
  private overMonth = false;
  private readonly starved = new Since(3 * DAY);
  private readonly lossStands = new Since(8 * DAY);

  constructor(
    readonly name: string,
    private readonly world: World,
  ) {
    this.platform = new Platform(name, world.instant, () => this.noteReading());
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

  /** Tax on top of money in that no answer of the list had. */
  private topUnread(): number {
    const beyond = this.unread().map(({ outMinor, askedMinor }) =>
      askedMinor > 0 ? outMinor - askedMinor : 0,
    );
    const { platform } = this;
    return (
      sum(beyond.filter((minor) => minor > 0)) +
      platform.comingMinor() -
      sum(platform.comingAsked())
    );
  }

  /** Money put in by hand that no answer of the list had. A deposit of our own is never among it. */
  private byHandUnread(): number {
    const byHand = this.unread().filter((one) => one.ours && one.outMinor > 0 && !one.request);
    return sum(byHand.map((entry) => entry.outMinor)) + this.mistakable();
  }

  /** The spending in the figures and what the platform shows: nobody may count less as put in. */
  private visible(): number {
    return this.knownMinor() + this.platform.balance();
  }

  private knownMinor(): number {
    return this.platform.figures(0).totalMinor;
  }

  private limits(limitMinor: number): number {
    // The 7 days that are needed may reach into the next month: its limit counts too.
    const { to } = this.world.month(this.world.now());
    return limitMinor * (this.world.now() + 7 * DAY > to ? 2 : 1);
  }

  /**
   * After a claim: really spent this month and still there or on its way, against the limit. Only as long as
   * nothing but our own deposits, spending and tax touched the account: a credit is not the customer's money, and
   * a suspension, a transfer by hand or money back that moved after it was called silent can make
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
    if (platform.touched || lateBack) return false;
    const { from } = this.world.month(this.world.now());
    const there = platform.balance() + platform.arrivingMinor();
    return platform.spentSince(from) + there > this.limits(limitMinor);
  }

  /** Tax inside our deposits that an entry of the list proved. */
  private provenInside(): number {
    const shown = this.platform.entries.filter((entry) => entry.shown && entry.askedMinor > 0);
    return sum(shown.map((entry) => Math.max(0, entry.askedMinor - entry.deltaMinor)));
  }

  /** Runs the claim of a deposit and looks at the month's limit after one in. */
  claim(limitMinor: number, send: () => number): number {
    const sent = send();
    if (sent > 0) this.overMonth ||= this.passes(limitMinor);
    return sent;
  }

  /**
   * A write-off, by staff or by the job. Only as much of it counts as ours in the two bounds as is really gone:
   * neither spent, whatever the figures say, nor there, nor on its way.
   */
  loses(book: () => number): number {
    const { books, platform } = this;
    const before = books.lossesMinor();
    this.trueLosses = Math.min(this.trueLosses, before);
    const gone = this.gone(platform.spentMinor);
    const booked = book();
    this.trueLosses += Math.max(0, Math.min(booked, gone - this.trueLosses));
    return booked;
  }

  /**
   * The two sides of the two bounds, right after a deposit in was claimed; what is still on its way counts as
   * arrived. `tax`: our cost by the rows. `kept` and `unlisted`: what no answer of the list had yet, so that
   * nobody can know it.
   */
  bounds() {
    const { platform, books } = this;
    const { entries } = platform;
    const asked = entries.map((entry) => Math.max(0, entry.askedMinor));
    // What came back to us, and not what left the account for it.
    const back = sum(entries.map((one) => (one.ours ? Math.min(0, one.outMinor) : 0)));
    const found = books.rows.filter((row) => row.cause !== 'loss' && row.netMinor !== null);
    const losses = Math.max(
      0,
      Math.min(this.trueLosses, books.lossesMinor(), this.gone(platform.spentMinor)),
    );
    const hidden = Math.max(0, platform.outMinor + platform.comingMinor() - this.visible());
    const kept = this.keptUnread();
    const top = this.topUnread();
    const byHand = Math.min(this.byHandUnread(), Math.max(0, this.withoutRow() - top));
    return {
      asked: sum(asked) + sum(platform.comingAsked()) + back,
      inside: this.provenInside(),
      out: platform.outMinor + platform.comingMinor(),
      tax: sum(found.map((row) => (row.movedMinor ?? 0) - (row.netMinor ?? 0))),
      losses,
      kept,
      unlistedTax: Math.min(top + kept, hidden),
      unlisted: Math.min(top + byHand + kept, hidden),
    };
  }

  /** The list showed the entry of this very row, and no other row of ours took it for its own. */
  private settled(row: Row): boolean {
    const own = this.platform.entries.find((entry) => entry.request === row.id && entry.shown);
    const takers = this.books.rows.filter((one) => one.transactionId === own?.id);
    return own !== undefined && !takers.some(isOwn);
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
      sum(this.unread().map((entry) => Math.abs(entry.outMinor))) +
      this.countedTwice()
    );
  }

  /**
   * What our done rows count as put in beyond what arrived. Two deposits of one amount can take each other's
   * entries, and the last entry then stands as money put in by hand; or an entry does not prove its tax while it
   * may be another deposit's. That only holds money of the customer back: it is the price of never sending too
   * much, and staff see the task.
   */
  private countedTwice(): number {
    const done = this.books.rows.filter(
      (row) => row.deltaMinor > 0 && row.cause !== 'loss' && row.state === 'done' && row.transfer,
    );
    const arrived = this.platform.entries.filter((entry) => entry.ours && entry.deltaMinor > 0);
    const counted = sum(done.map((row) => row.netMinor ?? row.deltaMinor));
    return Math.max(0, counted - sum(arrived.map((entry) => entry.deltaMinor)));
  }

  /**
   * What was really given to the customer's advertising: arrived and not returned to us, or more when TikTok gave a
   * credit. Tax inside or on top of a deposit is ours, tax kept of money back is not known to be.
   */
  private given(): number {
    // A balance below 0 counts as 0 (Q41.1240): what was spent was given, also when tax left a debt.
    const balance = Math.max(0, this.platform.balance());
    return Math.max(this.arrived(), this.platform.spentMinor + balance);
  }

  /** Arrived in the account, less what really came back to us. */
  private arrived(): number {
    const { arrivedMinor, entries } = this.platform;
    const back = entries.filter((entry) => entry.ours && entry.deltaMinor < 0);
    return arrivedMinor + sum(back.map((entry) => entry.outMinor - entry.deltaMinor));
  }

  /** Neither spent nor there, credits in it: tax or kept. Tax inside a deposit only while no entry proves it. */
  private gone(spentMinor: number): number {
    const { platform } = this;
    const own = this.unread().filter((entry) => entry.askedMinor > 0);
    const inside = sum(own.map((entry) => entry.askedMinor - entry.deltaMinor));
    return this.arrived() + platform.creditMinor + inside - spentMinor - platform.balance();
  }

  private missing(): number {
    return Math.max(0, this.arrived() - this.visible());
  }

  /**
   * Tax out of the balance that must be written off by now: taken before the newest reading that is a week old,
   * with every deposit in ended before it and the list read 5 days after it. Only while nothing but our own
   * deposits, spending and tax touched the account: anything else may need a person.
   */
  private taxDue(): number {
    const { platform, books, world } = this;
    if (platform.touched) return 0;
    const minuteOf = (at: string) => (Date.parse(at) - Date.parse(world.instant(0))) / 60_000;
    const proven = books.readings.filter((one) => {
      const at = minuteOf(one.askedAt);
      const open = books.rows.some(
        (row) =>
          row.deltaMinor > 0 &&
          isOwn(row) &&
          row.sentMinute < at &&
          (row.endedAt === null || minuteOf(row.endedAt) >= at),
      );
      return !open && at + 7 * DAY <= world.now() && (books.lastCompleteAt ?? 0) >= at + 5 * DAY;
    });
    const newest = proven.at(-1);
    if (!newest) return 0;
    const at = minuteOf(newest.askedAt);
    const taken = sum(platform.taken.map((one) => (one.at <= at ? one.minor : 0)));
    // What was spent later on that day makes the gap smaller, and so does a balance that was below 0.
    const dayEnds = (Math.floor(at / DAY) + 1) * DAY;
    const later = platform.spentSince(at) - platform.spentSince(dayEnds);
    const debt = Math.max(0, -newest.balanceMinor);
    return Math.max(0, taken - platform.heldSince(at) - later - debt);
  }

  private noteReading(): void {
    const { name } = this.world.month(this.world.now());
    if (name !== this.monthBase.month) {
      this.monthBase = { month: name, old: this.monthBase.now, now: 0 };
    }
    const late =
      this.platform.spentMinor - this.platform.figures(Number.POSITIVE_INFINITY).totalMinor;
    const balance = Math.max(0, this.platform.balance());
    this.monthBase.now = this.given() - balance - late - this.doubt();
  }

  /** Room, need and funds by the truth, less everything that may rightly be held against us. */
  private couldGet(want: { needMinor: number; limitMinor: number; minInMinor: number | null }) {
    const { platform } = this;
    const open = this.books.openRow();
    if (platform.suspended || (open && this.rightlyOpen(open))) return false;
    const balance = Math.max(0, platform.balance());
    const doubt = this.doubt();
    const { from } = this.world.month(this.world.now());
    const spent = platform.spentSince(from);
    const usedThisMonth = Math.max(spent, this.given() - balance - this.monthBase.old);
    // An entry that proves tax lowers the base of the month too, also when the deposit is younger (Q41.1240).
    const proven = this.provenInside();
    const room = this.limits(want.limitMinor) - usedThisMonth - balance - doubt - proven;
    const shown = platform.spentMinor + balance;
    const given = Math.max(this.given() - this.taxDue(), shown);
    const funds = this.world.receivedMinor - given - doubt;
    return want.needMinor > balance && Math.min(room, funds) >= (want.minInMinor ?? 1);
  }

  /**
   * Right after a reading: what may still lie there. Never less than what does or is on its way, and exactly what
   * was read when nothing can have moved since.
   */
  leaves(): boolean {
    const { platform, books, world } = this;
    if (platform.suspended) return false;
    const minor = books.leftMinor();
    // Money of others that no list had, beside a deposit of ours that is still on its way: nobody can know both.
    // A credit is not ours, so staff take it for no transfer and no row counts it.
    const strange = platform.entries.filter(
      (one) => one.request === null && one.deltaMinor > 0 && !(one.ours && one.shown),
    );
    const there = platform.balanceMinor + platform.arrivingMinor() - this.mistakable();
    if (minor < there - sum(strange.map((one) => one.deltaMinor))) return true;
    const quiet = books.rows.every(
      (row) =>
        row.cause === 'loss' ||
        (row.endedAt !== null && row.endedAt < world.instant(world.now()) && !isSilent(row)) ||
        (row.endedAt === null && row.deltaMinor < 0),
    );
    return quiet && minor !== Math.max(0, platform.balance());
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

  /**
   * The two bounds of contract section 6, point 36, right after a deposit in was claimed: only a claim can break
   * one, and only what we could know at that moment excuses it.
   * `over`: what we asked to be put in, less what came back, is above the money received, the losses and the tax
   * inside our deposits that an entry proved. Tax on top never made room. Until its entry is read nobody can know
   * what TikTok kept of money back.
   * `out`: what left our Business Center is above the money received and our cost. `unlisted` is how far tax that
   * no list has shown yet takes it above that (TADM-F7), and is no wrong.
   */
  bounds(): { over: boolean; out: boolean; unlistedTax: number } {
    const all = [...this.all.values()].map((account) => account.bounds());
    const of = (name: keyof (typeof all)[number]) => sum(all.map((one) => one[name]));
    const above = of('out') - this.receivedMinor - of('tax') - of('losses');
    return {
      over: of('asked') > this.receivedMinor + of('losses') + of('inside') + of('kept'),
      out: above > of('unlisted'),
      unlistedTax: Math.max(0, Math.min(above, of('unlistedTax'))),
    };
  }
}
