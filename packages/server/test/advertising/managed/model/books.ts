// What we know in the model, and what the jobs of TADMS19 to TADMS23 will do with it, in memory: the rows,
// the last reading of the balance, the figures, the list. It learns of the platform only by `Answers`, and
// every decision about money is one of the injected rules. `now` is minutes since the start.
import type {
  AccountMoney,
  DepositFact,
} from '../../../../src/advertising/managed/deposit-amount.ts';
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
  /** When it ended (`done`, `failed`), and in which order things happened. */
  endedAt: number | null;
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

export class Books {
  readonly rows: Row[] = [];
  reading: { spentMinor: number; minor: number; at: number; order: number } | null = null;
  base = { month: null, baseMinor: null, outMinor: null } as ReturnType<Rules['nextBase']>;
  lastPauseAt: number | null = null;
  /** The last list broke off and is read again as soon as that is possible. */
  listOwed = false;
  private lastCompleteAt: number | null = null;
  private lastLongAt: number | null = null;
  /** What could be written off, at each reading. */
  private gaps: { at: number; minor: number }[] = [];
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
      if (row.cause === 'outside' || row.cause === 'loss') continue;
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
      sentMinute: now,
      balanceBefore: this.reading?.minor ?? 0,
      balanceSince: null,
      reads: 0,
      lastCompleteAt: null,
      lookedAt: now,
      endedAt: null,
      claimed: this.order,
      ended: 0,
      ...row,
    };
    this.rows.push(made);
    return made;
  }

  private end(row: Row, state: 'done' | 'failed', failedHow: Row['failedHow'] = null): void {
    this.order += 1;
    Object.assign(row, { state, failedHow, ended: this.order, endedAt: this.tenant.now() });
  }

  /** A loss, or above 0 its reversal; both lower or raise the two figures of the month (Q41.1240). */
  private bookLoss(deltaMinor: number): void {
    this.add({ deltaMinor, cause: 'loss' });
    const { month, baseMinor, outMinor } = this.base;
    this.base = {
      month,
      baseMinor: baseMinor === null ? null : baseMinor + deltaMinor,
      outMinor: outMinor === null ? null : outMinor + deltaMinor,
    };
  }

  /** A reading of the balance, with all that hangs on it. Answers the loss it reverses. */
  read(): number {
    const now = this.tenant.now();
    const minor = this.answers.readBalance();
    this.order += 1;
    const spentMinor = this.figures().totalMinor;
    this.reading = { spentMinor, minor, at: now, order: this.order };
    const reversed = this.rules.lossToReverse(this.money(), minor);
    if (reversed > 0) this.bookLoss(reversed);
    const month = this.tenant.month(now).name;
    const outMinor = this.rules.outAtReading(this.money(), minor);
    this.base = this.rules.nextBase(this.base, { month, outMinor });
    for (const row of this.rows.filter(isOpen)) {
      const since = row.balanceSince ?? minor;
      row.balanceSince = row.deltaMinor > 0 ? Math.max(since, minor) : Math.min(since, minor);
    }
    this.gaps.push({ at: now, minor: this.mayWriteOff() });
    return reversed;
  }

  /** Reads the list and gives its entries to the rows; false when the reading broke off. */
  list(): boolean {
    const now = this.tenant.now();
    const { instant } = this.tenant;
    const at = (minute: number | null) => (minute === null ? null : instant(minute));
    const from =
      this.rules.unexplained(this.money()) > 0
        ? instant(this.openedAt - HOUR)
        : this.rules.readListFrom({
            lastCompleteAt: at(this.lastCompleteAt),
            lastLongAt: at(this.lastLongAt),
            now: instant(now),
          });
    const entries = this.answers.list(from);
    this.listOwed = entries === null;
    if (entries === null) return false;
    const { matched, outside } = this.rules.matchTransfers(this.answers.id, this.rows, entries);
    let backFound = false;
    for (const { depositId, entry } of matched) {
      const row = this.rows.find((one) => one.id === depositId);
      if (!row) throw new Error(`no row ${depositId}`);
      if (row.transactionId === entry.id) continue;
      if (row.state !== 'done') {
        backFound ||= row.deltaMinor < 0;
        this.end(row, 'done');
      }
      row.transactionId = entry.id;
      row.movedMinor = entry.outOfCenterMinor;
    }
    for (const entry of outside) {
      const { id, deltaMinor, outOfCenterMinor: movedMinor, transfer } = entry;
      backFound ||= transfer && deltaMinor < 0;
      this.add({ deltaMinor, movedMinor, cause: 'outside', transactionId: id, transfer });
    }
    this.lastCompleteAt = now;
    if (from <= instant(now - 35 * DAY)) this.lastLongAt = now;
    for (const row of this.rows.filter(isOpen)) {
      row.reads += 1;
      row.lastCompleteAt = now;
    }
    // The limit of the losses holds for every deposit back that is found, with a balance read after it.
    if (backFound) this.read();
    return true;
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
        row.sentAt !== null &&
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

  /** What staff may still write off now. */
  mayWriteOff(): number {
    return this.rules.lossRoom(this.money(), this.reading?.minor ?? 0) - this.lossesMinor();
  }

  /** What is missing at every reading of the last 7 days; 0 when it was not watched so long. */
  missingForAWeek(): number {
    const from = this.tenant.now() - WEEK;
    const before = this.gaps.findLastIndex((gap) => gap.at <= from);
    return before < 0 ? 0 : Math.min(...this.gaps.slice(before).map((gap) => gap.minor));
  }

  writeOff(minor: number): void {
    if (minor <= 0 || minor > this.mayWriteOff()) throw new Error('that may not be written off');
    this.bookLoss(-minor);
  }

  /**
   * Staff look at TikTok's page, `takes` after they were asked: at an entry of an unclear type, and at a row in
   * doubt or silent once nothing can move any more, for it or for another row of the same amount: TikTok's
   * page does not say which of the two an entry is. They answer right; an entry that another row has is no
   * proof for this one.
   */
  staff(settledAfter: number, takes: number): void {
    const now = this.tenant.now();
    const page = this.answers.page();
    const taken = new Set(this.rows.map((row) => row.transactionId));
    for (const row of this.rows) {
      const alike = this.rows.filter((one) => one.sentAt && one.deltaMinor === row.deltaMinor);
      const lastSent = Math.max(...alike.map((one) => one.sentMinute));
      const asked = isOpen(row) || isSilent(row) ? lastSent + settledAfter : row.sentMinute;
      if (now < asked + takes) continue;
      if (row.cause === 'outside' && !row.transfer && row.state === 'done') {
        if (page.find((entry) => entry.id === row.transactionId)?.ours) row.transfer = true;
        else this.end(row, 'failed', 'staff');
      }
      if (!isOpen(row) && !isSilent(row)) continue;
      const there = page.some((entry) => entry.request === row.id && !taken.has(entry.id));
      this.end(row, there ? 'done' : 'failed', there ? null : 'staff');
    }
  }

  /** What may still lie there when nobody looks any more (Q41.1202). */
  leftMinor(): number {
    const { instant } = this.tenant;
    const ends = this.rows.flatMap((row) => row.endedAt ?? []);
    return this.rules.leftMinor(this.money(), {
      balance: this.reading && { minor: this.reading.minor, readAt: instant(this.reading.at) },
      lastDepositEndedAt: ends.length === 0 ? null : instant(Math.max(...ends)),
      lastPauseAt: this.lastPauseAt === null ? null : instant(this.lastPauseAt),
    });
  }
}
