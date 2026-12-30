// What we know in the model, and what the jobs of TADMS19 to TADMS23 will do with it, in memory: the rows,
// the last reading of the balance, the figures, the list. It learns of the platform only by `Answers`, and
// every decision about money is one of the injected rules. `now` is minutes since the start.
import {
  type AccountMoney,
  type DepositFact,
  sizeOf,
} from '../../../../src/advertising/managed/deposit-amount.ts';
import type { DatedReading } from '../../../../src/advertising/managed/deposit-gap.ts';
import type { TransferEntry } from '../../../../src/advertising/managed/deposit-match.ts';
import { type Answers, DAY, HOUR } from './platform.ts';
import type { Rules } from './rules.ts';

/** A deposit row, with the columns that TADM-contract section 6, point 10 gives it. */
export interface Row extends DepositFact {
  sentMinute: number;
  balanceBefore: number;
  balanceSince: number | null;
  reads: number;
  lastCompleteAt: number | null;
  lookedAt: number;
  /** In which order things happened. */
  claimed: number;
  ended: number;
}

export interface Tenant {
  rules: Rules;
  now(): number;
  instant(minute: number): string;
  /** The month a minute lies in, `YYYY-MM`, its start, and the start of the next. */
  month(minute: number): { name: string; from: number; to: number };
  receivedMinor: number;
  accounts: Map<string, Books>;
}

type Ask = Parameters<Rules['amountBack']>[0]['ask'];
const WEEK = 7 * DAY;
export const isOpen = (row: DepositFact) => row.state === 'sending' || row.state === 'unknown';
export const isSilent = (row: DepositFact) => row.state === 'failed' && row.failedHow === 'silence';
/** A deposit our job sent: no loss, and none that only the list told us of. */
export const isOwn = (row: DepositFact) => row.cause !== 'outside' && row.cause !== 'loss';

export class Books {
  readonly rows: Row[] = [];
  reading: { spentMinor: number; minor: number; at: number; order: number } | null = null;
  base = { month: null, baseMinor: null, outMinor: null } as ReturnType<Rules['nextBase']>;
  lastPauseAt: number | null = null;
  /** The last list broke off and is read again as soon as that is possible. */
  listOwed = false;
  /** The last reading of each day, the newest 21 (contract section 7). */
  readings: DatedReading[] = [];
  /** Since when every reading found the account suspended. Such a 0 is no dated reading: see `gap`. */
  private suspendedSince: { day: string; at: string } | null = null;
  lastCompleteAt: number | null = null;
  private lastLongAt: number | null = null;
  private order = 0;
  private readonly openedAt: number;

  constructor(
    private readonly tenant: Tenant,
    private readonly answers: Answers,
  ) {
    this.openedAt = tenant.now();
  }

  private get rules() {
    return this.tenant.rules;
  }

  private figures() {
    return this.answers.figures(this.tenant.month(this.tenant.now()).from);
  }

  /** `seen_minor`: the reading, plus deposits in claimed since, less those back that became done since. */
  private seenMinor(): number | null {
    const { reading } = this;
    if (reading === null) return null;
    let seen = this.rules.seenAtReading({
      spentMinor: reading.spentMinor,
      balanceMinor: reading.minor,
    });
    for (const row of this.rows) {
      if (!isOwn(row)) continue;
      const never = row.state === 'failed' && row.failedHow !== 'silence';
      if (row.deltaMinor > 0 && row.claimed > reading.order && !never) seen += row.deltaMinor;
      if (row.deltaMinor < 0 && row.ended > reading.order && row.state === 'done') {
        seen += row.deltaMinor;
      }
    }
    return seen;
  }

  money(): AccountMoney {
    return {
      rows: this.rows,
      spentMinor: this.figures().totalMinor,
      seenMinor: this.seenMinor(),
    };
  }

  putIn(): number {
    return this.rules.putIn(this.money());
  }

  lossesMinor(): number {
    return this.rows.reduce((sum, row) => (row.cause === 'loss' ? sum - row.deltaMinor : sum), 0);
  }

  openRow(): Row | undefined {
    return this.rows.find(isOpen);
  }

  private add(row: Pick<Row, 'deltaMinor' | 'cause'> & Partial<Row>): Row {
    const now = this.tenant.now();
    this.order += 1;
    const made: Row = {
      id: `d${this.rows.length + 1}`,
      movedMinor: null,
      state: 'done',
      failedHow: null,
      sentAt: null,
      transactionId: null,
      transfer: true,
      netMinor: null,
      sentMinute: now,
      balanceBefore: this.reading?.minor ?? 0,
      balanceSince: null,
      reads: 0,
      lastCompleteAt: null,
      lookedAt: now,
      endedAt: row.state === undefined ? this.tenant.instant(now) : null,
      claimed: this.order,
      ended: 0,
      ...row,
    };
    this.rows.push(made);
    return made;
  }

  private end(row: Row, state: 'done' | 'failed', failedHow: Row['failedHow'] = null): void {
    this.order += 1;
    const endedAt = this.tenant.instant(this.tenant.now());
    Object.assign(row, { state, failedHow, ended: this.order, endedAt });
  }

  /** The two figures of the month follow what is ours from now on (Q41.1240); below 0 they rise again. */
  private lowerBase(byMinor: number): void {
    const { month, baseMinor, outMinor } = this.base;
    this.base = {
      month,
      baseMinor: baseMinor === null ? null : baseMinor - byMinor,
      outMinor: outMinor === null ? null : outMinor - byMinor,
    };
  }

  /** A loss, or above 0 its reversal. */
  private bookLoss(deltaMinor: number): void {
    this.add({ deltaMinor, cause: 'loss' });
    this.lowerBase(-deltaMinor);
  }

  /** A reading of the balance, with all that hangs on it. Answers the loss it reverses. */
  read(): number {
    const now = this.tenant.now();
    const minor = this.answers.readBalance();
    this.order += 1;
    const spentMinor = this.figures().totalMinor;
    this.reading = { spentMinor, minor, at: now, order: this.order };
    // The first reading that succeeds: what was written off while nobody could read the balance is taken back.
    const unreadSince = this.answers.suspended ? null : (this.suspendedSince?.at ?? null);
    const reversed = this.rules.lossToReverse(this.money(), minor, unreadSince);
    if (reversed > 0) this.bookLoss(reversed);
    const month = this.tenant.month(now).name;
    const outMinor = this.rules.outAtReading(this.money(), minor);
    this.base = this.rules.nextBase(this.base, { month, outMinor });
    for (const row of this.rows.filter(isOpen)) {
      const since = row.balanceSince ?? minor;
      row.balanceSince = row.deltaMinor > 0 ? Math.max(since, minor) : Math.min(since, minor);
    }
    const askedAt = this.tenant.instant(now);
    const day = askedAt.slice(0, 10);
    if (this.answers.suspended) {
      this.suspendedSince ??= { day, at: askedAt };
      return reversed;
    }
    this.suspendedSince = null;
    const before = this.readings.filter((one) => one.day !== day);
    this.readings = [...before, { day, askedAt, balanceMinor: minor }].slice(-21);
    return reversed;
  }

  /** Reads the list and gives its entries to the rows; false when the reading broke off. `long`: 35 days back. */
  list(long = false): boolean {
    const now = this.tenant.now();
    const { instant } = this.tenant;
    const at = (minute: number | null) => (minute === null ? null : instant(minute));
    const from =
      this.rules.unexplained(this.money()) > 0
        ? instant(this.openedAt - HOUR)
        : this.rules.readListFrom({
            lastCompleteAt: at(this.lastCompleteAt),
            lastLongAt: long ? null : at(this.lastLongAt),
            now: instant(now),
          });
    const entries = this.answers.list(from);
    this.listOwed = entries === null;
    if (entries === null) return false;
    const { matched, outside } = this.rules.matchTransfers(this.answers.id, this.rows, entries);
    let backFound = false;
    const before = this.rows.filter((row) => row.state === 'done');
    for (const { depositId, entry, netMinor } of matched) {
      const row = this.rows.find((one) => one.id === depositId);
      if (!row) throw new Error(`no row ${depositId}`);
      if (row.transactionId === entry.id && row.netMinor === netMinor) continue;
      if (row.state !== 'done') {
        backFound ||= row.deltaMinor < 0;
        this.end(row, 'done');
      } else if (netMinor !== null && row.deltaMinor > netMinor && netMinor > 0) {
        // Tax inside a deposit that counted whole until now: it is our cost from here on.
        this.lowerBase(row.deltaMinor - netMinor);
      }
      row.transactionId = entry.id;
      row.movedMinor = entry.outOfCenterMinor;
      row.netMinor = netMinor;
    }
    for (const { id, deltaMinor, outOfCenterMinor: movedMinor, transfer, at: sentAt } of outside) {
      backFound ||= transfer && deltaMinor < 0;
      const known = { movedMinor, netMinor: deltaMinor, transactionId: id, transfer, sentAt };
      this.add({ deltaMinor, cause: 'outside', ...known });
    }
    this.lastCompleteAt = now;
    // From the first day of the account is as long as it can be.
    const longBack = Math.max(now - 35 * DAY, this.openedAt - HOUR);
    if (from <= instant(longBack)) {
      this.lastLongAt = now;
      this.proveLess(entries, before);
    }
    for (const row of this.rows.filter(isOpen)) {
      row.reads += 1;
      row.lastCompleteAt = now;
    }
    // The limit of the losses holds for every deposit back that is found, with a balance read after it.
    if (backFound) this.read();
    return true;
  }

  /**
   * After a list from 35 days back that has every entry which could be meant: less than was asked for is what
   * arrived, whoever's entry it is. `before`: the rows that were done, and counted whole, before this list.
   */
  private proveLess(entries: readonly TransferEntry[], before: readonly Row[]): void {
    const now = this.tenant.instant(this.tenant.now());
    const proven = this.rows.flatMap((row) => {
      const entry = entries.find((one) => one.id === row.transactionId);
      if (!entry || !isOwn(row) || row.netMinor !== null) return [];
      const less = entry.deltaMinor > 0 && entry.deltaMinor < row.deltaMinor;
      if (!less || entry.outOfCenterMinor !== row.deltaMinor) return [];
      return this.rules.listedFrom(this.rows, row.id) <= now ? [{ row, entry }] : [];
    });
    for (const { row, entry } of proven) {
      row.netMinor = entry.deltaMinor;
      if (before.includes(row)) this.lowerBase(row.deltaMinor - entry.deltaMinor);
    }
  }

  /** Whether a transfer without an answer is called failed. */
  judge(): void {
    const now = this.tenant.now();
    for (const row of this.rows.filter(isOpen)) {
      const verdict = this.rules.judgeDoubt({
        deltaMinor: row.deltaMinor,
        sentAt: this.tenant.instant(row.sentMinute),
        balanceBeforeMinor: row.balanceBefore,
        balanceSinceMinor: row.balanceSince,
        completeReads: row.reads,
        lastCompleteAt:
          row.lastCompleteAt === null ? null : this.tenant.instant(row.lastCompleteAt),
        now: this.tenant.instant(now),
        pausedSeconds: 0,
      });
      if (verdict === 'silence') this.end(row, 'failed', 'silence');
    }
  }

  /** The minute of the next look at a row in doubt; beyond every other when there is none. */
  nextLookAt(): number {
    const row = this.openRow();
    if (!row) return Number.POSITIVE_INFINITY;
    const { instant } = this.tenant;
    const next = this.rules.nextLookAt({
      sentAt: instant(row.sentMinute),
      now: instant(row.lookedAt),
      pausedSeconds: 0,
    });
    return (Date.parse(next) - Date.parse(instant(0))) / 60_000;
  }

  look(): void {
    const row = this.openRow();
    if (row) row.lookedAt = this.tenant.now();
    this.read();
    if (this.list()) this.judge();
  }

  private limits(limitMinor: number) {
    const now = this.tenant.now();
    const { rules, receivedMinor, accounts } = this.tenant;
    const { totalMinor, monthMinor } = this.figures();
    const balanceMinor = this.reading?.minor ?? 0;
    return {
      balanceMinor,
      freeMinor: rules.freeMinor({
        receivedMinor,
        costs: [],
        putIns: [...accounts.values()].map((account) => account.putIn()),
      }),
      monthMinor: rules.monthMinor({
        limitMinor,
        nextLimitMinor: now + WEEK > this.tenant.month(now).to ? limitMinor : null,
        figuresMonthMinor: monthMinor,
        putInMinor: this.putIn(),
        balanceMinor,
        baseMinor: this.base.baseMinor,
        spentBeforeMonthMinor: totalMinor - monthMinor,
      }),
    };
  }

  /** At most 4 deposits in, a day (Q41.1241). */
  private oftenToday(): boolean {
    const from = this.tenant.now() - DAY;
    const today = this.rows.filter(
      (row) =>
        row.deltaMinor > 0 &&
        isOwn(row) &&
        row.sentMinute > from &&
        (row.state === 'done' || isOpen(row)),
    );
    return today.length >= 4;
  }

  private send(deltaMinor: number, cause: Row['cause']): number {
    if (deltaMinor === 0) return 0;
    const sentAt = this.tenant.instant(this.tenant.now());
    const row = this.add({ deltaMinor, cause, state: 'sending', sentAt });
    const answer = this.answers.transfer(deltaMinor, row.id);
    if (answer === 'done') this.end(row, 'done');
    else if (answer === 'refused') this.end(row, 'failed', 'answer');
    else row.state = 'unknown';
    return deltaMinor;
  }

  /** The claim of a deposit in, with the last reading. Answers what was sent. */
  sendIn(needMinor: number, limitMinor: number, minInMinor: number | null): number {
    if (this.openRow() || this.oftenToday()) return 0;
    const input = { ...this.limits(limitMinor), needMinor, minInMinor };
    return this.send(this.rules.amountIn(input).deltaMinor, 'top_up');
  }

  /** The claim of a deposit back, 0 or below. */
  sendBack(ask: Ask): number {
    if (this.openRow()) return 0;
    const balanceMinor = this.reading?.minor ?? 0;
    const cause = ask.how === 'lower' ? 'lower' : 'staff';
    return this.send(this.rules.amountBack({ ask, balanceMinor, maxBackMinor: null }), cause);
  }

  /** One run of the job: read, then back when a limit is passed, else in. Answers what was sent. */
  run(needMinor: number, limitMinor: number, minInMinor: number | null): number {
    this.read();
    const { monthMinor, freeMinor } = this.limits(limitMinor);
    if (monthMinor < 0 || freeMinor < 0) {
      return this.sendBack({ how: 'lower', monthMinor, freeMinor });
    }
    return this.sendIn(needMinor, limitMinor, minInMinor);
  }

  /**
   * The gap that the dated readings prove now, with the spending through the day of the one that counts. What a
   * suspended account keeps is written off by staff alone, like that of a closed one nobody can read, and only
   * while it is suspended: were its 0 a reading like any other, it would prove a loss a week after the money came
   * back.
   */
  private gap(by: 'staff' | 'job'): { gapMinor: number; spentThroughMinor: number } {
    // The daily look misses an entry that is listed more than 48 hours late, such as money that came back by
    // hand. So before anything is written off the list is read from 35 days back.
    const first = this.gapSince(by, this.lastCompleteAt);
    if (first.gapMinor === 0 || !this.list(true)) return { ...first, gapMinor: 0 };
    return this.gapSince(by, this.lastLongAt);
  }

  private gapSince(by: 'staff' | 'job', listReadAt: number | null) {
    const { instant } = this.tenant;
    const reading = this.rules.gapReading({
      rows: this.rows,
      readings: this.readings,
      listReadAt: listReadAt === null ? null : instant(listReadAt),
      closedUnreadSince: by === 'staff' ? this.suspendedSince : null,
      now: instant(this.tenant.now()),
    });
    if (reading === null) return { gapMinor: 0, spentThroughMinor: 0 };
    const spentThroughMinor = this.rules.spentThrough(this.answers.figuresThrough(reading.day));
    const gapMinor = this.rules.gapMinor({ rows: this.rows, reading, spentThroughMinor });
    return { gapMinor, spentThroughMinor: spentThroughMinor ?? 0 };
  }

  /** What staff may write off now. */
  mayWriteOff(): number {
    return this.gap('staff').gapMinor;
  }

  writeOff(minor: number): void {
    if (minor <= 0 || minor > this.mayWriteOff()) throw new Error('that may not be written off');
    this.bookLoss(-minor);
  }

  /** The daily job writes off by itself what tax can be (contract section 6, point 36). Answers how much. */
  writeOffByJob(): number {
    const minor = this.rules.autoWriteOff({
      ...this.gap('job'),
      standingMinor: this.lossesMinor(),
    });
    if (minor > 0) this.bookLoss(-minor);
    return minor;
  }

  /**
   * Staff look at TikTok's page from `takes` after a row was sent: at an entry of an unclear type, and at each
   * deposit of ours without an entry. They go by the row's own entry there, though another row may have taken
   * it, and say what the rule of settling lets them say (`maySettle`); refused, they come again the next day.
   */
  staff(takes: number): void {
    const now = this.tenant.now();
    const page = this.answers.page();
    const may = (row: Row, was: 'done' | 'failed', entryOf: string | null = null): boolean => {
      const at = this.lastLongAt;
      const balance = { transfersLongReadAt: at === null ? null : this.tenant.instant(at) };
      const word = { depositId: row.id, was, entryOf, now: this.tenant.instant(now) };
      return this.rules.maySettle({ rows: this.rows, balance }, word).ok;
    };
    for (const row of this.rows) {
      if (now < row.sentMinute + takes) continue;
      if (row.cause === 'outside' && !row.transfer && row.state === 'done') {
        const transfer = page.find((entry) => entry.id === row.transactionId)?.ours === true;
        if (!may(row, transfer ? 'done' : 'failed')) continue;
        if (transfer) row.transfer = true;
        else this.end(row, 'failed', 'staff');
      }
      if (!isOwn(row) || row.transactionId !== null) continue;
      const given = this.rows.find((one) => may(row, 'done', one.id));
      if (given) this.give(given, row);
      if (!isOpen(row) && !isSilent(row)) continue;
      const own = page.find((entry) => entry.request === row.id);
      if (own && may(row, 'done')) this.end(row, 'done');
      else {
        // Of money back whose entry another row holds they can only say that it does not count.
        const taken = this.rows.some((one) => own && one.transactionId === own.id && isOwn(one));
        const lost = !own || (taken && row.deltaMinor < 0);
        if (lost && may(row, 'failed')) this.end(row, 'failed', 'staff');
      }
    }
  }

  /** The entry of an `outside` row goes to a deposit of ours, and the two count as one. */
  private give(from: Row, to: Row): void {
    const both = sizeOf(from) + sizeOf(to);
    const { transactionId, movedMinor, netMinor } = from;
    const less = to.deltaMinor > 0 && netMinor !== null && netMinor < to.deltaMinor;
    this.end(from, 'failed', 'staff');
    Object.assign(from, {
      transactionId: `given:${transactionId}`,
      movedMinor: null,
      netMinor: null,
    });
    Object.assign(to, { transactionId, movedMinor, netMinor: less ? null : netMinor });
    if (to.state !== 'done') this.end(to, 'done');
    else if (to.deltaMinor > 0) this.lowerBase(Math.max(0, Number(both - sizeOf(to))));
  }

  /** What may still lie there when nobody looks any more (Q41.1202). */
  leftMinor(): number {
    const { instant } = this.tenant;
    const ends = this.rows.flatMap((row) => (row.cause === 'loss' ? [] : (row.endedAt ?? [])));
    return this.rules.leftMinor(this.money(), {
      balance: this.reading && { minor: this.reading.minor, readAt: instant(this.reading.at) },
      lastDepositEndedAt: ends.sort().at(-1) ?? null,
      lastPauseAt: this.lastPauseAt === null ? null : instant(this.lastPauseAt),
    });
  }
}
