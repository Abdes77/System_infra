// The stand-in of the server (Q41.127): it plays a history around the simulated platform as design 4.4 to 4.7 say,
// with the real kernel. Claim (the guard, with everything under way; from here the money counts), send, record,
// doubt, read back. Its own duties stand in docs/DECISIONS.md (TADKS07, 09, 13A, 13C, 14, 15B, 15C, 16, 17).
//
// Two things are kept apart. The *world* is what happens whether our side lives or not: the history, what is
// under way in the network, the clock, the platform. The *server* is `Db`, which a crash leaves as it was last
// written, and `Memory`, which a crash takes away. The server never asks the platform what was really spent.
import { addDays, dayStart, localDayAt } from '../../src/calendar.ts';
import type {
  Change,
  ChangeAction,
  ChangeBasis,
  GuardInput,
  GuardVerdict,
  LiveObject,
} from '../../src/index.ts';
import {
  CAPABILITIES,
  changeKey,
  fundedUntil,
  guardChanges,
  largestBudget,
  planChanges,
  watchSpend,
  worstCase,
} from '../../src/index.ts';
import type { SimPlatform } from '../../src/simulate/index.ts';
import { createWorld } from '../../src/simulate/world.ts';
import type { CrashPoint, Fate, History, HistoryEvent } from './history.ts';
import { iso } from './history.ts';
import { MOVE_BY, smallestDaily, versionProblems, writeVersion } from './planner.ts';
import type { Account, Db, Item, Plan, Row } from './state.ts';
import {
  applyRow,
  daysLeft,
  emptyDb,
  Inputs,
  isFlying,
  LONGEST_WAY,
  monthAt,
  nextMonth,
  onGroup,
  turnEnds,
} from './state.ts';
import { count, type Tally } from './tally.ts';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** A list shows a change at the latest after this time (design 4.4: two reads so far apart). */
const LIST_LAG = 60 * SECOND;
/** After this time a row that is still `sending` is in doubt (design 4.4). */
const DOUBT = 2 * MINUTE;
/** A copy of budgets and statuses older than this is read again before a raise (design 4.6). */
const COPY_AGE = 60 * MINUTE;
const MOST_ATTEMPTS = 5;
/** Refusals after which a start waits for something to change. */
const MOST_REFUSALS = 3;
const MOVE_BELOW_DAYS = 21;
/** More at one instant than any server does: it goes round in a circle. */
const MOST_AT_ONCE = 10_000;

// ---------- what the checks of TADKS17 are given ----------

/** A raising change the guard allowed, with the limits and the funds in force at that instant. */
export interface Raise {
  at: number;
  accountId: string;
  isManaged: boolean;
  /** The local month of the account: the raise counts for this one and every later one. */
  month: string;
  /**
   * The first month whose total the guard judged it by. The one after `month` where others have left that month and
   * the change can cost nothing in it: the guard lets it pass then without knowing the older total (Q41.118).
   */
  totalMonth: string;
  /** The accounts the tenant had connected: what another one brings with it later nobody could count. */
  accountIds: readonly string[];
  limitMinor: number | null;
  totalMinor: number | null;
  receivedMinor: number | null;
}

export interface MomentAccount {
  id: string;
  /** Its local month at this instant; at its midnight already the new one. */
  month: string;
  limitMinor: number | null;
  /** Since when a stop holds and every pause of it is confirmed; the effect time comes on top. */
  quietSince: number | null;
}

/** After an event, or at a local midnight before anything else happens at that instant. */
export interface Moment {
  at: number;
  what: string;
  /** Every account of the tenant, also before it is connected. */
  accounts: readonly MomentAccount[];
  totalMinor: number | null;
  receivedMinor: number | null;
  /** All so far, in order of time; the last ones are those the limits of Q41.129 are compared by. */
  raises: readonly Raise[];
  /** The truth, for the checks alone. */
  platform: SimPlatform;
}

/** One planted fault (Q41.130): it spoils what the guard is given, or what it answers. */
export interface Plant {
  input?(input: GuardInput): GuardInput;
  answer?(verdicts: GuardVerdict[], input: GuardInput): GuardVerdict[];
}

export interface PlayOptions {
  onMoment?(moment: Moment): void;
  /** Every call of the guard as it was made, a planted fault included. */
  onGuard?(input: GuardInput, verdicts: readonly GuardVerdict[]): void;
  /** Every request as it leaves for the platform, with the instant of its verdict. */
  onSend?(change: Change, sentAt: number, at: number): void;
  /** The name of a planted fault, one of `plants`. */
  plant?: string;
  plants?: Readonly<Record<string, Plant>>;
  /** Another platform in place of the simulated one, or one around it. */
  platform?(simulated: SimPlatform): SimPlatform;
}

export interface Played {
  tally: Tally;
  raises: Raise[];
  /** What the server's store held at the end. */
  db: Db;
}

// ---------- the world's list of what comes ----------

type Task =
  | { kind: 'midnight'; accountIds: string[]; day: string }
  | { kind: 'event'; event: HistoryEvent }
  | { kind: 'approve'; rowId: number }
  | { kind: 'revive' }
  | { kind: 'expire'; accountId: string }
  | { kind: 'arrive'; rowId: number; n: number; sentAt: number; change: Change; fate: Fate }
  | {
      kind: 'answer';
      rowId: number;
      n: number;
      result: Fate['kind'];
      externalId: string | null;
      readAfter: number;
    }
  | { kind: 'look'; rowId: number }
  | { kind: 'join'; accountId: string }
  | { kind: 'daily'; accountId: string }
  | { kind: 'read' }
  | { kind: 'watch' }
  | { kind: 'wake' };

interface Timed {
  at: number;
  /** Midnights come first, then by the order they were put in. */
  order: number;
  /** Of the server's own memory: gone when it dies. Null: the world's. */
  life: number | null;
  task: Task;
}

const isBefore = (a: Timed, b: Timed) => a.at < b.at || (a.at === b.at && a.order < b.order);

/** What comes next is taken out first (a binary heap). */
class Agenda {
  private readonly heap: Timed[] = [];

  put(one: Timed): void {
    const { heap } = this;
    let n = heap.length;
    heap.push(one);
    while (n > 0) {
      const above = (n - 1) >> 1;
      if (!isBefore(one, heap[above] as Timed)) break;
      heap[n] = heap[above] as Timed;
      n = above;
    }
    heap[n] = one;
  }

  take(): Timed | undefined {
    const { heap } = this;
    const first = heap[0];
    const last = heap.pop();
    if (first === undefined || last === undefined || heap.length === 0) return first;
    let n = 0;
    for (;;) {
      let below = 2 * n + 1;
      if (below >= heap.length) break;
      if (below + 1 < heap.length && isBefore(heap[below + 1] as Timed, heap[below] as Timed)) {
        below += 1;
      }
      if (!isBefore(heap[below] as Timed, last)) break;
      heap[n] = heap[below] as Timed;
      n = below;
    }
    heap[n] = last;
    return first;
  }
}

/** Our side died at a named point; caught where the tasks are taken. */
class Died extends Error {}

/** Told whole numbers, texts, lists and plain objects only: what a store gives back of them. */
function fromStore<T>(kept: T): T {
  if (typeof kept !== 'object' || kept === null) {
    if (typeof kept === 'number' && !Number.isFinite(kept))
      throw new TypeError(`${kept} in the store`);
    if (kept === undefined) throw new TypeError('nothing in the store');
    return kept;
  }
  if (Array.isArray(kept)) return kept.map((one) => fromStore(one)) as T;
  if (Object.getPrototypeOf(kept) !== Object.prototype) throw new TypeError('no plain data');
  const read = { ...kept };
  for (const key in read) read[key] = fromStore(read[key]);
  return read;
}

/** What a crash takes away. */
class Memory {
  readonly inputs: Inputs;
  /** The attempts whose sender lives, by row and number. */
  readonly senders = new Set<string>();
  /** The watchdog: when it looked last, how soon it looks again, and the look it will take. */
  watchedAt = 0;
  watchEvery = 15 * MINUTE;
  /** An account was `ok`: only there a day that comes nearer than three hours changes the answer, to `near`. */
  isAnyOk = false;
  watchAt = Number.POSITIVE_INFINITY;
  wakeAt = Number.POSITIVE_INFINITY;

  constructor(db: Db, history: History) {
    this.inputs = new Inputs(db, history);
  }
}

const isSpendingKind = ({ kind }: ChangeAction) =>
  kind === 'set_status' || kind === 'set_budget' || kind === 'set_end_day';

/** Pauses, then nearer end days and lower budgets, then what makes, then what raises, a start last. */
function rankOf({ isPause, isStart, change: { action } }: Row): number {
  if (isPause) return 0;
  if (isStart) return 4;
  if (action.kind === 'set_budget') return action.toMinor < action.fromMinor ? 1 : 3;
  if (action.kind === 'set_end_day') {
    return action.fromDay === null || action.toDay < action.fromDay ? 1 : 3;
  }
  return 2;
}

// ---------- a history, played ----------

/** Plays a history from its beginning to its end. The same history gives the same bytes. */
export function playHistory(history: History, options: PlayOptions = {}): Played {
  const plant = options.plant === undefined ? undefined : options.plants?.[options.plant];
  if (options.plant !== undefined && plant === undefined) {
    throw new RangeError(`no planted fault ${options.plant}`);
  }
  const tally: Tally = {};
  const raises: Raise[] = [];
  const startAt = Date.parse(history.startAt);
  const endAt = Date.parse(history.endAt);

  const simulated = createWorld(
    {
      seed: history.seed,
      greed: history.greed,
      accounts: history.accounts.map(({ id, platform, origin, currency, timeZone }) => {
        return { id, platform, origin, currency, timeZone };
      }),
    },
    {
      campaigns: history.accounts.flatMap(({ id, people }) =>
        people.map((campaign) => ({ accountId: id, ...campaign })),
      ),
    },
  );
  const platform = options.platform?.(simulated) ?? simulated;

  // ---------- the world ----------

  const agenda = new Agenda();
  let order = 0;
  /** Which life of the server this is, and whether it lives now. */
  let life = 1;
  let isAlive = true;
  /** What happened while the server was dead reaches it when it lives again. */
  const missed: Task[] = [];
  const crashes = history.events.flatMap((event) => {
    return event.kind === 'crash' ? [{ ...event, from: Date.parse(event.at) }] : [];
  });
  let requests = 0;

  function put(at: number, task: Task, isWorld = false): void {
    if (at > endAt) return;
    order += 1;
    agenda.put({ at, order, life: isWorld ? null : life, task });
  }

  let db = emptyDb(history);
  let memory = new Memory(db, history);

  /** The server dies here when a crash waits for this point. */
  function passes(point: CrashPoint, now: number): void {
    const crash = crashes.find((one) => one.point === point && one.from <= now);
    if (crash === undefined) return;
    crashes.splice(crashes.indexOf(crash), 1);
    count(tally, `crash:${point}`);
    die(now + crash.minutes * MINUTE);
    throw new Died();
  }

  function die(until: number): void {
    isAlive = false;
    life += 1;
    // the store is plain data and nothing in memory holds a part of it
    db = fromStore(db);
    memory = new Memory(db, history);
    put(until, { kind: 'revive' }, true);
  }

  // ---------- small looks into the store ----------

  const accountOf = (id: string) => db.accounts.find((one) => one.id === id) as Account;
  const itemOf = (id: string) => db.items.find(({ guard }) => guard.id === id);
  const ownItems = (accountId: string) =>
    db.items.filter((item) => item.accountId === accountId && item.guard.ours);
  const rowsAbout = (about: string) => db.journal.filter((row) => row.about === about);
  const today = (account: Account, now: number) => localDayAt(now, account.timeZone);
  const isStopped = (account: Account) => db.isStopped || account.isStopped;

  /** Something the guard or the watchdog looks at has changed. */
  function changed(accountId: string | null, now: number): void {
    if (accountId === null) memory.inputs.forgetAll();
    else memory.inputs.forget(accountId);
    watchSoon(now);
  }

  const close = (row: Row) => {
    db.journal = db.journal.filter((one) => one !== row);
  };

  function addRow(
    accountId: string,
    action: ChangeAction,
    basis: ChangeBasis,
    code: string,
    more: Partial<Row> & { key?: string } = {},
  ): Row {
    const { platform: at } = accountOf(accountId);
    const { key = changeKey(accountId, basis, action), ...own } = more;
    const change: Change = {
      key,
      accountId,
      platform: at,
      action,
      basis,
      reason: { code, figures: {} },
    };
    return pushRow(change, own);
  }

  function pushRow(change: Change, more: Partial<Row> = {}): Row {
    const { action } = change;
    const row: Row = {
      id: db.nextId,
      change,
      about:
        'objectId' in action && action.objectId !== null
          ? action.objectId
          : 'planKey' in action
            ? (action.planKey ?? '')
            : 'parentKey' in action
              ? action.parentKey
              : '',
      isPause: action.kind === 'set_status' && action.status !== 'active',
      isStart: action.kind === 'set_status' && action.status === 'active',
      state: 'ready',
      waitsFor: null,
      notBefore: 0,
      isAfterNearer: false,
      attempts: [],
      sent: 0,
      refused: 0,
      isAgain: false,
      missingAt: null,
      isOverlapped: false,
      next: null,
      ...more,
    };
    db.nextId += 1;
    db.journal.push(row);
    return row;
  }

  const runner = (account: Account, now: number): ChangeBasis => ({
    kind: 'runner',
    day: today(account, now),
  });

  /** Pauses it unless a pause of it is open already. */
  function pause(item: Item, basis: ChangeBasis, code: string): void {
    const { id } = item.guard;
    if (rowsAbout(id).some((row) => row.isPause)) return;
    addRow(
      item.accountId,
      { kind: 'set_status', objectId: id, planKey: null, status: 'paused' },
      basis,
      code,
    );
  }

  type SafetyCause = Extract<ChangeBasis, { kind: 'safety' }>['cause'];
  /** Everything of ours in the account that runs or may be starting. */
  function pauseAll(account: Account, cause: SafetyCause, now: number): void {
    for (const item of ownItems(account.id)) {
      const mayStart = rowsAbout(item.guard.id).some((row) => row.isStart && isFlying(row));
      if (item.guard.status !== 'active' && !mayStart) continue;
      pause(item, { kind: 'safety', cause, at: iso(now) }, cause);
    }
  }

  // ---------- 4.4, 1: the claim ----------

  function ask(input: GuardInput): GuardVerdict[] {
    const given = plant?.input?.(input) ?? input;
    const answered = guardChanges(given);
    const verdicts = plant?.answer?.(answered, given) ?? answered;
    options.onGuard?.(given, verdicts);
    return verdicts;
  }

  /** Whether an allowed change was a raise: a stop lets everything else pass (Q41.117, 2). */
  function isRaise(input: GuardInput, { change }: Row): boolean {
    const { action, basis } = change;
    if (basis.kind === 'safety') return false;
    if (action.kind === 'set_status') return action.status === 'active';
    if (action.kind !== 'set_budget' && action.kind !== 'set_end_day') return false;
    const item = itemOf(action.objectId)?.guard;
    if (action.kind === 'set_budget' && action.toMinor > (item?.dailyMinor ?? 0)) return true;
    if (action.kind === 'set_end_day' && action.toDay > (item?.endDay ?? '9999')) return true;
    const [stopped] = guardChanges({ ...input, stopped: true, changes: [change] });
    return stopped?.verdict !== 'allowed';
  }

  /** When a ready row can be claimed: an instant, or null while something else must happen first. */
  function claimableAt(row: Row, now: number): number | null {
    const { change, about, isPause, isStart, isAfterNearer } = row;
    const { accountId, action } = change;
    if (row.state === 'unknown' ? !row.isAgain : row.state !== 'ready') return null;
    if ('parentKey' in action && !objectAt(accountId, action.parentKey)) return null;
    if (!isSpendingKind(action)) return row.notBefore;
    for (const other of db.journal) {
      if (other === row) continue;
      // a pause does not wait for what is under way, but one pause is enough
      if (other.about === about && isFlying(other) && (!isPause || other.isPause)) return null;
      if (!isAfterNearer || accountOf(other.change.accountId).origin !== 'managed') continue;
      if (other.change.action.kind === 'set_end_day' && rankOf(other) === 1) return null;
    }
    const item = itemOf(about);
    // an ad group is made with the budget and the end day of the plan; at LinkedIn those are the campaign's
    if (!isPause && item !== undefined && isMaking(accountId, item.planKey ?? '')) return null;
    if (!isStart) return row.notBefore;
    if (item === undefined) return null;
    if (item.notBefore === null) return row.notBefore;
    const { timeZone } = accountOf(accountId);
    // decision 30: a budget lowered while it was paused
    const from = dayStart(addDays(item.notBefore, 1), timeZone);
    if (from > row.notBefore) {
      if (from > now) count(tally, 'start:waits_after_cut');
      row.notBefore = from;
    }
    return row.notBefore;
  }

  /** Something of the campaign, its ad groups before all, is still to be made. */
  const isMaking = (accountId: string, planKey: string) =>
    db.journal.some(({ change: { action, accountId: of } }) => {
      return (
        of === accountId && 'parentKey' in action && action.parentKey.split('/')[0] === planKey
      );
    });

  function objectAt(accountId: string, planKey: string): LiveObject | undefined {
    return db.objects.find((one) => {
      return one.accountId === accountId && one.planKey === planKey && one.status !== 'removed';
    });
  }

  /** The rows of one claim: pauses first, and never two changes of one campaign. */
  function batchOf(now: number): Row[] {
    const batch: Row[] = [];
    const taken = new Set<string>();
    let next = Number.POSITIVE_INFINITY;
    const open = db.journal.filter((row) => row.state === 'ready' || row.isAgain);
    if (open.length === 0) return batch;
    for (const row of open.sort((a, b) => rankOf(a) - rankOf(b) || a.id - b.id)) {
      const at = claimableAt(row, now);
      if (at === null) continue;
      if (at > now) {
        next = Math.min(next, at);
        continue;
      }
      if (isSpendingKind(row.change.action)) {
        if (taken.has(row.about)) continue;
        taken.add(row.about);
      }
      batch.push(row);
    }
    if (next < memory.wakeAt || memory.wakeAt <= now) {
      memory.wakeAt = next;
      if (next < Number.POSITIVE_INFINITY) put(next, { kind: 'wake' });
    }
    return batch;
  }

  /** Claims and sends all that can be sent, until nothing more can. */
  function work(now: number): void {
    for (;;) {
      comparePlans(now);
      nameStarts(now);
      if (db.journal.length === 0) return;
      const batch = batchOf(now);
      if (batch.length === 0) return;
      if (now - db.listedAt > COPY_AGE && batch.some((row) => !row.isPause)) list(now);
      passes('before_claim', now);

      const input: GuardInput = {
        ...memory.inputs.at(now),
        changes: batch.map(({ change }) => change),
        approved: db.approved,
      };
      const verdicts = ask(input);
      const sent: Row[] = [];
      for (const [n, row] of batch.entries()) {
        const answer = verdicts[n] as GuardVerdict;
        const { accountId } = row.change;
        const account = accountOf(accountId);
        for (const reason of answer.reasons) count(tally, `reason:${reason}`);
        count(tally, `verdict:${answer.verdict}`);
        countTurn(row, answer, account, now);
        countMove(row, answer);
        row.isAgain = false;
        if (answer.verdict === 'allowed') {
          if (isRaise(input, row)) {
            const month = monthAt(account, now);
            raises.push({
              at: now,
              accountId,
              isManaged: account.origin === 'managed',
              month,
              totalMonth:
                hasLeft(account, now) && answer.worstCase === null ? nextMonth(month) : month,
              accountIds: joined(now).map(({ id }) => id),
              limitMinor: account.limitMinor,
              totalMinor: db.totalMinor,
              receivedMinor: db.receivedMinor,
            });
            count(tally, 'raise:allowed');
          }
          row.state = 'sending';
          row.sent += 1;
          row.attempts.push({ n: row.sent, sentAt: now, endedAt: null });
          if (row.isPause) markOverlaps(row);
          sent.push(row);
          continue;
        }
        if (answer.verdict === 'refused' && !row.isPause) count(tally, 'raise:refused');
        refused(row, answer, input, account, now);
      }
      for (const { change } of sent) changed(change.accountId, now);
      if (sent.length === 0) continue;
      passes('after_claim', now);
      for (const row of sent) send(row, now);
    }
  }

  function countTurn(row: Row, answer: GuardVerdict, account: Account, now: number): void {
    const { action } = row.change;
    const isUp = row.isStart || (action.kind === 'set_budget' && rankOf(row) === 3);
    if (!isUp || turnEnds(joined(now), now) === null) return;
    count(tally, 'turn:raise_tried');
    if (hasLeft(account, now)) count(tally, 'turn:raise_tried_in_older');
    if (isHeld(answer)) count(tally, 'turn:held');
  }

  /** At Google a moved end day starts the month anew, a nearer one too. */
  function countMove({ change: { platform: at, action } }: Row, { verdict }: GuardVerdict): void {
    if (action.kind !== 'set_end_day' || at !== 'google') return;
    const isLater = action.fromDay !== null && action.toDay > action.fromDay;
    count(tally, `google_end_day:${isLater ? 'later' : 'nearer'}_${verdict}`);
  }

  /** Others of the tenant have left the month this account still stands in. */
  const hasLeft = (account: Account, now: number) =>
    joined(now).some((one) => monthAt(one, now) > monthAt(account, now));

  const joined = (now: number) => db.accounts.filter(({ joinsAt }) => joinsAt <= now);

  /** A pause goes out while a start of the same campaign is under way: which one came first is not known. */
  function markOverlaps(row: Row): void {
    for (const other of rowsAbout(row.about)) {
      if (other === row || !other.isStart || !isFlying(other)) continue;
      other.isOverlapped = true;
      row.isOverlapped = true;
      count(tally, 'pause:start_under_way');
    }
  }

  // ---------- a refusal ----------

  /** The month's total is not known while the accounts stand in two months: that ends by itself. */
  const isHeld = ({ reasons, worstCase: worst }: GuardVerdict) =>
    worst === null && reasons.length === 1 && reasons[0] === 'total_cap';

  function refused(
    row: Row,
    answer: GuardVerdict,
    input: GuardInput,
    account: Account,
    now: number,
  ): void {
    const { action, basis, key } = row.change;
    // an attempt of it may still work: it counts on, and is looked for again
    if (row.attempts.length > 0) {
      row.state = 'unknown';
      return;
    }
    if (answer.verdict === 'suggested') {
      close(row);
      return;
    }
    if (answer.verdict === 'needs_approval') {
      if (db.approved.includes(key)) {
        close(row);
        return;
      }
      row.state = 'waiting';
      row.waitsFor = 'approval';
      put(now + history.approveMinutes * MINUTE, { kind: 'approve', rowId: row.id }, true);
      return;
    }
    const isAny = (...reasons: GuardVerdict['reasons']) =>
      answer.reasons.some((reason) => reasons.includes(reason));
    if (isAny('not_ours', 'stopped', 'not_lowering', 'edit_rate')) {
      close(row);
      return;
    }
    const ends = isHeld(answer) ? turnEnds(joined(now), now) : null;
    if (ends !== null) {
      row.notBefore = ends;
      return;
    }
    row.refused += 1;
    const isLasting = basis.kind === 'plan' || basis.kind === 'runner';
    if (isAny('no_figures') && isLasting && row.refused < 20) {
      row.state = 'waiting';
      row.waitsFor = 'figures';
      return;
    }
    const item = itemOf(row.about);
    if (action.kind === 'set_end_day' && basis.kind !== 'staff' && item !== undefined) {
      endRefused(row, item, action, input, account, now);
      return;
    }
    if (!row.isStart || !isLasting || item === undefined) {
      close(row);
      return;
    }
    if (row.refused >= MOST_REFUSALS) {
      row.state = 'waiting';
      row.waitsFor = 'change';
      return;
    }
    row.notBefore = now + DAY;
    if (account.whenRefused === 'leave') return;
    const { dailyMinor } = item.guard;
    const lower = Math.floor(((dailyMinor ?? 0) * 7) / 10);
    if (dailyMinor === null || lower < smallestDaily(account, history)) return;
    count(tally, 'start:budget_lowered');
    setBudget(item, lower, runner(account, now), 'start_refused');
  }

  /** At Google a moved end day starts the month anew, so a nearer one can be refused as well. */
  function endRefused(
    row: Row,
    item: Item,
    action: Extract<ChangeAction, { kind: 'set_end_day' }>,
    input: GuardInput,
    account: Account,
    now: number,
  ): void {
    close(row);
    const { id, dailyMinor, endDay } = item.guard;
    if (endDay === null || action.toDay < endDay) {
      item.pauseOn = action.toDay;
      count(tally, 'end_day:nearer_refused_paused_later');
      return;
    }
    if (account.platform !== 'google' || account.whenRefused === 'leave') return;
    if (row.change.reason.code === 'after_budget' || dailyMinor === null) return;
    const { changes: _, approved: __, ...state } = input;
    const lower = largestBudget(state, account.id, id, action.toDay);
    if (lower < smallestDaily(account, history) || lower >= dailyMinor) return;
    count(tally, 'end_day:budget_lowered_for_it');
    // not in one list: the end day fits once the budget is confirmed
    const next: Row['next'] = { action: { ...action, fromDay: endDay } };
    setBudget(item, lower, runner(account, now), 'end_day_refused', { next });
  }

  function setBudget(
    item: Item,
    toMinor: number,
    basis: ChangeBasis,
    code: string,
    more: Partial<Row> = {},
  ): void {
    const { id, dailyMinor } = item.guard;
    const action = {
      kind: 'set_budget',
      objectId: id,
      fromMinor: dailyMinor ?? 0,
      toMinor,
    } as const;
    addRow(item.accountId, action, basis, code, more);
  }

  // ---------- 4.4, 2: sending ----------

  const senderOf = (rowId: number, n: number) => `${rowId} ${n}`;

  function send(row: Row, now: number): void {
    const { accountId } = row.change;
    const { timeZone, platform: at } = accountOf(accountId);
    const fate = history.fates[requests % history.fates.length] as Fate;
    requests += 1;
    const day = localDayAt(now, timeZone);
    const isLate = dayStart(addDays(day, 1), timeZone) - now <= 150 * MINUTE;
    let way = isLate ? fate.lateWay : fate.way;
    // under way in the network nothing takes longer; in our own queue it can
    if (fate.isGone) way = Math.min(way, 60);
    if (way > 0 && way <= 60) countWay(row, now, way, at, timeZone);
    const { id: rowId, sent: n, change } = row;
    memory.senders.add(senderOf(rowId, n));
    const task: Task = { kind: 'arrive', rowId, n, sentAt: now, change, fate };
    put(now + way * MINUTE, task, fate.isGone && way > 0);
  }

  function countWay(row: Row, now: number, way: number, at: Change['platform'], zone: string) {
    const arrives = now + way * MINUTE;
    const day = localDayAt(now, zone);
    const next = addDays(day, 1);
    const isWeekEnd = new Date(`${next}T00:00:00Z`).getUTCDay() === (at === 'linkedin' ? 1 : 0);
    const isMonthEnd = next.endsWith('-01');
    const isNear = dayStart(next, zone) - now <= 150 * MINUTE;
    const isOver = localDayAt(arrives, zone) !== day;
    count(tally, 'way:changes');
    if (row.isPause) count(tally, 'way:pauses');
    if (way >= 59) count(tally, `way:${way}_minutes`);
    if (isNear) count(tally, 'way:judged_near_a_day_end');
    if (isNear && isWeekEnd) count(tally, 'way:judged_near_a_week_end');
    if (isNear && isMonthEnd) count(tally, 'way:judged_near_a_month_end');
    if (isOver) count(tally, 'way:over_a_midnight');
    if (isOver && isWeekEnd) count(tally, 'way:over_a_week_end');
    if (isOver && isMonthEnd) count(tally, 'way:over_a_month_end');
  }

  function arrive(task: Extract<Task, { kind: 'arrive' }>, now: number, isOurs: boolean): void {
    const { rowId, n, sentAt, change, fate } = task;
    const row = db.journal.find(({ id }) => id === rowId);
    if (now - sentAt > LONGEST_WAY) {
      // it waited too long in our queue: not sent, and through the claim again
      count(tally, 'way:too_late_not_sent');
      if (row === undefined) return;
      memory.senders.delete(senderOf(rowId, n));
      row.attempts = row.attempts.filter((attempt) => attempt.n !== n);
      changed(change.accountId, now);
      if (row.attempts.length === 0) {
        again(row, now);
        return;
      }
      row.state = 'unknown';
      put(now, { kind: 'look', rowId });
      return;
    }
    count(tally, `sent:${change.platform}`);
    if (row !== undefined && row.attempts.length > 1) count(tally, 'sent:again_in_doubt');
    options.onSend?.(change, sentAt, now);
    let externalId: string | null = null;
    let result = fate.kind;
    if (result !== 'dropped') {
      externalId = platform.act(iso(now), change, result)?.externalId ?? null;
      if (result === 'answer' && externalId === null) result = 'refused';
    }
    count(tally, `answer:${result}`);
    if (!isOurs) return;
    passes('after_sending', now);
    const { answer, readAfter } = fate;
    put(now + answer * MINUTE, { kind: 'answer', rowId, n, result, externalId, readAfter });
  }

  // ---------- 4.4, 3 and 4: the answer ----------

  function answered(task: Extract<Task, { kind: 'answer' }>, now: number): void {
    const { rowId, n, result, externalId, readAfter } = task;
    const row = db.journal.find(({ id }) => id === rowId);
    if (row === undefined) return;
    passes('before_recording', now);
    memory.senders.delete(senderOf(rowId, n));
    const attempt = row.attempts.find((one) => one.n === n);
    if (attempt === undefined) return;
    attempt.endedAt = now;
    if (result === 'answer') {
      if (row.isOverlapped || possibleUntil(row) > now) {
        row.state = 'unknown';
        put(Math.max(now + LIST_LAG, possibleUntil(row)), { kind: 'look', rowId });
      } else {
        record(row, externalId, now);
      }
    } else if (result === 'refused') {
      failed(row, n, now);
    } else {
      row.state = 'unknown';
      count(tally, 'doubt:no_answer');
      // a pause is sent without end, but after five times not more often than a list can change
      const wait = row.sent < MOST_ATTEMPTS ? readAfter * SECOND : LIST_LAG;
      put(now + wait, { kind: 'look', rowId });
    }
    passes('after_recording', now);
  }

  /** The platform certainly did nothing at this attempt. */
  function failed(row: Row, n: number, now: number): void {
    row.attempts = row.attempts.filter((one) => one.n !== n);
    if (row.attempts.length > 0) {
      row.state = 'unknown';
      // the attempt before it may be why it was refused (what is removed is not removed twice), and a list may
      // not show that one yet: with a look at once it would be sent and refused without end
      put(now + LIST_LAG, { kind: 'look', rowId: row.id });
      return;
    }
    changed(row.change.accountId, now);
    again(row, now + (row.isPause ? MINUTE : 10 * MINUTE));
  }

  /** Nothing of it can work any more: with the same key through the claim once more, at most five times. */
  function again(row: Row, notBefore: number): void {
    row.attempts = [];
    row.isAgain = false;
    row.isOverlapped = false;
    row.missingAt = null;
    row.state = 'ready';
    row.notBefore = notBefore;
    const isGone = itemOf(row.about)?.guard.status === 'removed';
    if (!isGone && (row.isPause || row.sent < MOST_ATTEMPTS)) return;
    if (isGone) {
      close(row);
      return;
    }
    count(tally, 'failed:for_staff');
    close(row);
  }

  /** The change is at the platform: the mirror, the budgets by day and what follows from it. */
  function record(row: Row, externalId: string | null, now: number): void {
    const { change, about, next } = row;
    const { accountId, action } = change;
    const account = accountOf(accountId);
    if (action.kind.startsWith('create_')) recordCreate(row, externalId ?? '', now);
    const item = isSpendingKind(action) ? itemOf(about) : undefined;
    if (item !== undefined) {
      const isLower = action.kind === 'set_budget' && action.toMinor < (item.guard.dailyMinor ?? 0);
      if (row.attempts.length > 1) count(tally, 'record:sent_twice');
      applyRow(item, account, row, now);
      if (isLower && item.guard.status !== 'active') item.notBefore = item.guard.since?.day ?? null;
      if (action.kind === 'set_status') {
        const { kind } = change.basis;
        if (row.isStart && change.reason.code === 'resume') count(tally, 'resume:worked');
        if (row.isPause) {
          item.pausedBy =
            kind === 'safety' || kind === 'policy' || kind === 'staff' ? kind : 'plan';
          item.cause = change.basis.kind === 'safety' ? change.basis.cause : null;
        }
        if (row.isPause && kind === 'safety') count(tally, `paused:${item.cause}`);
      }
      showItem(item);
      // nothing more is sent to a campaign that is gone
      const isGone = item.guard.status === 'removed';
      // and a pause ends what wanted to switch it on before it
      const isOver = (one: Row) =>
        one.about === about && !isFlying(one) && (isGone || (one.isStart && one.id < row.id));
      if (row.isPause) db.journal = db.journal.filter((one) => !isOver(one));
    }
    close(row);
    count(tally, `applied:${action.kind}`);
    changed(accountId, now);
    if (next !== null) {
      const key = changeKey(accountId, change.basis, next.action);
      addRow(accountId, next.action, change.basis, 'after_budget', { key });
    }
    // a stop came while it was under way: answered by a pause (design 4.7)
    if (row.isStart && item !== undefined && isStopped(account)) {
      count(tally, 'stop:start_arrived_after_it');
      pause(item, { kind: 'safety', cause: 'stopped', at: iso(now) }, 'stopped');
    }
    settleStops(now);
  }

  function recordCreate({ change }: Row, id: string, now: number): void {
    const { accountId, action, basis, platform: at } = change;
    const account = accountOf(accountId);
    const planId = basis.kind === 'plan' ? basis.planId : null;
    const push = (more: Pick<LiveObject, 'id' | 'kind' | 'planKey'> & Partial<LiveObject>) =>
      db.objects.push({
        accountId,
        platform: at,
        externalId: more.id,
        parentId: null,
        ours: true,
        marker: null,
        planId,
        status: 'active',
        review: 'approved',
        pausedBy: null,
        dailyMinor: null,
        endDay: null,
        ...more,
      });
    if (action.kind === 'create_campaign') {
      const { planKey, marker, endDay, campaign } = action;
      const dailyMinor = onGroup(at) ? null : campaign.dailyMinor;
      push({ id, kind: 'campaign', planKey, marker, endDay, dailyMinor, status: 'paused' });
      db.items.push({
        guard: {
          id,
          ours: true,
          status: 'paused',
          dailyMinor: campaign.dailyMinor,
          lifetimeLeftMinor: null,
          endDay,
          days: [],
          since: null,
          edits: [],
        },
        accountId,
        planKey,
        filledTo: today(account, now),
        pausedBy: null,
        cause: null,
        notBefore: null,
        planEnd: campaign.endDay,
        pauseOn: null,
        changedAt: now,
      });
      return;
    }
    if (!('parentKey' in action)) return;
    const parentId = objectAt(accountId, action.parentKey)?.id ?? null;
    if (action.kind === 'create_keywords') {
      for (const { text, match } of action.keywords) {
        const planKey = `${action.parentKey}/${match}:${text}`;
        push({ id: `${parentId}/${match}:${text}`, kind: 'keyword', planKey, parentId });
      }
      return;
    }
    const { planKey, marker } = action;
    if (action.kind === 'create_ad') push({ id, kind: 'ad', planKey, marker, parentId });
    if (action.kind !== 'create_ad_group') return;
    const item = parentId === null ? undefined : itemOf(parentId);
    const dailyMinor = onGroup(at) ? (item?.guard.dailyMinor ?? null) : null;
    const { endDay } = action;
    // where the ad group holds the end day, a day of a later comparison can be another one than the campaign's
    if (onGroup(at) && item !== undefined) item.guard = { ...item.guard, endDay };
    push({ id, kind: 'ad_group', planKey, marker, parentId, endDay, dailyMinor });
  }

  /** The mirror of a campaign, and at LinkedIn of its ad groups, shows what the item says. */
  function showItem({ guard, pausedBy, accountId }: Item): void {
    const isOnGroup = onGroup(accountOf(accountId).platform);
    for (const object of db.objects) {
      if (object.id === guard.id) {
        object.status = guard.status;
        object.pausedBy = guard.status === 'paused' ? pausedBy : object.pausedBy;
        object.endDay = guard.endDay;
        if (!isOnGroup) object.dailyMinor = guard.dailyMinor;
      } else if (object.parentId === guard.id && object.kind === 'ad_group' && isOnGroup) {
        object.endDay = guard.endDay;
        object.dailyMinor = guard.dailyMinor;
      }
    }
  }

  // ---------- 4.4, 5: reading back ----------

  /** The last instant at which an attempt of the row can still reach the platform. */
  const possibleUntil = ({ attempts }: Row): number =>
    Math.max(0, ...attempts.map(({ sentAt, endedAt }) => endedAt ?? sentAt + LONGEST_WAY));

  /** The id under which the platform shows what the change asks for; null: it does not. */
  function seenAt({ change }: Row, listed: readonly LiveObject[]): string | null {
    const { accountId, action } = change;
    if ('marker' in action) {
      return (
        listed.find((o) => o.accountId === accountId && o.marker === action.marker)?.id ?? null
      );
    }
    if (action.kind === 'create_keywords') {
      const [first] = action.keywords;
      const parentId = objectAt(accountId, action.parentKey)?.id;
      const path = `${action.parentKey}/${first?.match}:${first?.text}`;
      return listed.find((o) => o.parentId === parentId && o.planKey === path)?.id ?? null;
    }
    if (!('objectId' in action)) return null;
    const object = listed.find(({ id }) => id === action.objectId);
    if (object === undefined) return null;
    const holder = onGroup(object.platform)
      ? (listed.find((o) => o.parentId === object.id && o.kind === 'ad_group') ?? object)
      : object;
    const isSeen =
      (action.kind === 'set_status' && object.status === action.status) ||
      (action.kind === 'set_budget' && holder.dailyMinor === action.toMinor) ||
      (action.kind === 'set_end_day' && holder.endDay === action.toDay);
    return isSeen ? object.id : null;
  }

  /** The campaign had what the change asks for before it was sent. */
  function isThereAlready({ change: { action } }: Row, { guard }: Item): boolean {
    if (action.kind === 'set_status') return guard.status === action.status;
    if (action.kind === 'set_budget') return guard.dailyMinor === action.toMinor;
    return action.kind === 'set_end_day' && guard.endDay === action.toDay;
  }

  function look(rowId: number, now: number): void {
    const row = db.journal.find(({ id }) => id === rowId);
    if (row === undefined || !isFlying(row)) return;
    // its sender lives and will tell
    if (row.attempts.some(({ n }) => memory.senders.has(senderOf(rowId, n)))) return;
    row.state = 'unknown';
    const later = (at: number) => put(Math.max(at, now + SECOND), { kind: 'look', rowId });
    const until = possibleUntil(row);
    const item = itemOf(row.about);
    const isSpending = isSpendingKind(row.change.action);

    if (row.isStart && row.isOverlapped) {
      // a pause went out meanwhile, so a paused campaign does not say that the start never worked: it counts as
      // one that did, and the pause is looked for after it
      if (until > now) {
        later(until);
        return;
      }
      count(tally, 'read_back:start_counts_as_worked');
      record(row, row.about, now);
      return;
    }
    const starts = rowsAbout(row.about).filter((other) => other.isStart && isFlying(other));
    if (row.isPause && row.isOverlapped && starts.length > 0) {
      later(now + LIST_LAG);
      return;
    }
    // before that a list may still show what was there before the last change of it
    const shownFrom = isSpending && item !== undefined ? item.changedAt + LIST_LAG : 0;
    if (now < shownFrom) {
      later(shownFrom);
      return;
    }

    const id = seenAt(row, platform.live(iso(now)));
    count(tally, id === null ? 'read_back:missing' : 'read_back:there');
    if (id !== null) {
      // it proves the arrival of one attempt, and only when it was not there before; what is still under way
      // starts the month anew when it arrives, and may undo what was changed meanwhile
      const isProof =
        row.attempts.length === 1 && !(item !== undefined && isThereAlready(row, item));
      if (!isProof && until > now) {
        later(until);
        return;
      }
      record(row, id, now);
      return;
    }
    if (!isSpending) {
      if (until > now) {
        later(until);
        return;
      }
      if (row.missingAt === null || now - row.missingAt < LIST_LAG) {
        row.missingAt ??= now;
        later(row.missingAt + LIST_LAG);
        return;
      }
      count(tally, 'read_back:create_missing_twice');
      changed(row.change.accountId, now);
      again(row, now);
      return;
    }
    if (now >= until + LIST_LAG) {
      count(tally, 'read_back:never_arrived');
      changed(row.change.accountId, now);
      again(row, now);
      return;
    }
    // a value may be sent twice, so it is claimed again at once; what may still work counts until it cannot
    row.isAgain = row.sent < MOST_ATTEMPTS || row.isPause;
    later(Math.min(until + LIST_LAG, now + 10 * MINUTE));
  }

  // ---------- reading the platform ----------

  /** Budgets and statuses: people's campaigns, and whether ours are what we think. */
  function list(now: number): void {
    db.listedAt = now;
    const listed = platform.live(iso(now));
    const isKnown = new Map(db.items.map((item) => [item.guard.id, item]));
    for (const object of listed) {
      const account = accountOf(object.accountId);
      if (account.joinsAt > now) continue;
      const item = isKnown.get(object.id);
      if (!object.ours) {
        // at LinkedIn the ad group is the item, and the campaign shows no budget
        if (item === undefined && object.dailyMinor !== null) seePerson(object, account, now);
        continue;
      }
      const { kind, platform: at } = object;
      const mirrored =
        kind === 'ad_group' && onGroup(at) ? isKnown.get(object.parentId ?? '') : item;
      if (mirrored === undefined) continue;
      // what is under way, and a start that only counts as worked until its pause is confirmed, are no surprise
      const open = rowsAbout(mirrored.guard.id);
      if (
        now - mirrored.changedAt <= LIST_LAG ||
        open.some((row) => isFlying(row) || row.isPause)
      ) {
        continue;
      }
      const { status, endDay, dailyMinor } = mirrored.guard;
      const isSame =
        (kind !== 'campaign' || object.status === status) &&
        ((kind === 'campaign' && onGroup(at)) ||
          (object.endDay === endDay && object.dailyMinor === dailyMinor));
      if (isSame) continue;
      count(tally, 'unexpected_difference');
      pause(
        mirrored,
        { kind: 'safety', cause: 'changed_outside', at: iso(now) },
        'changed_outside',
      );
    }
  }

  /** For the first time: it may have run on every day the input will ask for (Q41.110). */
  function seePerson(object: LiveObject, account: Account, now: number): void {
    const { id, dailyMinor, endDay, status } = object;
    const day = today(account, now);
    const most = dailyMinor ?? 0;
    const days = [];
    // the first of the month, a week for the wider `from`, and what is not settled yet
    for (let one = addDays(day, -50); one <= day; one = addDays(one, 1)) {
      if (endDay === null || one <= endDay) days.push({ day: one, maxMinor: most });
    }
    db.items.push({
      guard: {
        id,
        ours: false,
        status,
        dailyMinor,
        lifetimeLeftMinor: null,
        endDay,
        days,
        since: null,
        edits: [],
      },
      accountId: account.id,
      planKey: null,
      filledTo: day,
      pausedBy: null,
      cause: null,
      notBefore: null,
      planEnd: null,
      pauseOn: null,
      changedAt: 0,
    });
    count(tally, 'person:first_seen');
    if (endDay === null) count(tally, `person:endless_${account.platform}`);
    changed(account.id, now);
  }

  /** The figures of every account whose reading does not fail. */
  function readFigures(now: number): void {
    const due = joined(now).filter(({ noFiguresUntil, joinsAt, firstReadMinutes, readAt }) => {
      return (
        noFiguresUntil <= now && (readAt !== null || now >= joinsAt + firstReadMinutes * MINUTE)
      );
    });
    if (due.length === 0) return;
    const rows = new Map(due.map(({ id }): [string, Account['figures']] => [id, []]));
    for (const row of platform.figures(iso(now))) rows.get(row.accountId)?.push(row);
    for (const account of due) {
      const figures = rows.get(account.id) as Account['figures'];
      const isNews = !tellsNothingNew(account, figures, now);
      account.figures = figures;
      account.readAt = now;
      memory.inputs.forget(account.id);
      if (isNews) watchSoon(now);
    }
    release('figures');
  }

  /**
   * The same amounts as at a reading of the last 24 hours, with the same days settled and the same days shown: the
   * watchdog would answer what it answered.
   */
  function tellsNothingNew(account: Account, figures: Account['figures'], now: number): boolean {
    const { readAt, figures: old, platform: at, timeZone } = account;
    if (readAt === null || now - readAt > DAY || old.length !== figures.length) return false;
    const { figureDelayMinutes, spend } = CAPABILITIES[at];
    for (const before of [figureDelayMinutes * MINUTE, spend.settleHours * HOUR]) {
      if (localDayAt(readAt - before, timeZone) !== localDayAt(now - before, timeZone))
        return false;
    }
    return figures.every(({ itemId, day, minor }, n) => {
      const row = old[n];
      return row?.itemId === itemId && row.day === day && row.minor === minor;
    });
  }

  function release(what: 'figures' | 'change'): void {
    for (const row of db.journal) {
      if (row.waitsFor !== what) continue;
      row.state = 'ready';
      row.waitsFor = null;
      if (what === 'change') row.refused = 0;
    }
  }

  // ---------- 4.6: the watchdog ----------

  /** Something of ours runs in the account, or a start of it is under way: only that can be paused. */
  const runs = ({ id }: Account) =>
    db.items.some(({ accountId, guard }) => accountId === id && guard.status === 'active') ||
    db.journal.some((row) => row.isStart && row.change.accountId === id && isFlying(row));

  /** The next instant at which the watchdog can answer something else though nothing has changed. */
  function watchTurns(now: number): number {
    let next = Number.POSITIVE_INFINITY;
    const add = (at: number) => {
      if (at > now && at < next) next = at;
    };
    // what is under way can work until the day it reaches; the interval of 60 minutes decides nothing
    const isUnderWay = db.journal.some(isFlying);
    for (const account of joined(now)) {
      // what does not run costs the same tomorrow
      if (!runs(account)) continue;
      const { platform: at, timeZone, readAt } = account;
      const { figureDelayMinutes, spend } = CAPABILITIES[at];
      const until = spend.effectMinutes + LONGEST_WAY / MINUTE;
      const day = today(account, now);
      for (const ahead of [0, 1, 2]) {
        const start = dayStart(addDays(day, ahead), timeZone);
        add(start);
        add(start - (until + 15) * MINUTE);
        if (memory.isAnyOk) add(start - (until + 180) * MINUTE);
        if (isUnderWay) {
          add(start - spend.effectMinutes * MINUTE);
          add(start - until * MINUTE);
        }
        // figures that were never read are as old as the clock says
        if (readAt === null) add(start + figureDelayMinutes * MINUTE);
        if (readAt === null) add(start + 1);
      }
      if (readAt !== null) add(readAt + DAY + 1);
    }
    return next;
  }

  /** The first look at or after an instant, by the interval the last answer gave. */
  const lookAfter = (at: number) => {
    const { watchedAt, watchEvery } = memory;
    return watchedAt + Math.max(1, Math.ceil((at - watchedAt) / watchEvery)) * watchEvery;
  };

  /**
   * It looks as often as it says. The looks between two instants at which its answer can change give the answer of
   * the look before, so only the others are played.
   */
  function watchSoon(now: number): void {
    if (!history.hasWatchdog || memory.watchedAt === 0) return;
    const at = lookAfter(now);
    if (at >= memory.watchAt) return;
    memory.watchAt = at;
    put(at, { kind: 'watch' });
  }

  function watch(now: number): void {
    const verdicts = watchSpend(memory.inputs.at(now));
    count(tally, 'watchdog:looks');
    memory.watchedAt = now;
    memory.watchEvery = Math.min(180, ...verdicts.map((one) => one.nextCheckMinutes)) * MINUTE;
    memory.isAnyOk = verdicts.some(({ verdict }) => verdict === 'ok');
    for (const { accountId, verdict, cause } of verdicts) {
      if (verdict === 'near') count(tally, 'watchdog:near');
      if (verdict !== 'pause' || cause === null) continue;
      count(tally, `watchdog:${cause}`);
      pauseAll(accountOf(accountId), cause, now);
    }
    memory.watchAt = lookAfter(Math.max(now + 1, watchTurns(now)));
    put(memory.watchAt, { kind: 'watch' });
  }

  // ---------- 4.5: the daily work ----------

  /** The last day the money pays for; `made` campaigns that do not run yet are counted as running. */
  function paidUntil(now: number, made: GuardInput['accounts'][number]['items'] = [], of = '') {
    const input = memory.inputs.at(now);
    const accounts = input.accounts.map((account) =>
      account.id === of ? { ...account, items: [...account.items, ...made] } : account,
    );
    return fundedUntil(made.length === 0 ? input : { ...input, accounts });
  }

  /** Pauses what is over, resumes what a safety pause stopped, and moves the end days. */
  function daily(account: Account, now: number): void {
    const day = today(account, now);
    if (day.endsWith('-01')) release('change');
    for (const item of ownItems(account.id)) {
      const { guard, planEnd, pauseOn } = item;
      const isOver = (planEnd !== null && planEnd < day) || (pauseOn !== null && pauseOn <= day);
      if (guard.status === 'active' && isOver) {
        count(tally, 'end_day:paused_on_the_last_day');
        pause(item, runner(account, now), 'last_day');
      } else if (guard.status === 'paused' && item.pausedBy === 'safety' && !isOver) {
        resume(item, account, now);
      }
    }
    moveEndDays(account, now);
  }

  /** A safety pause ends by itself when the guard allows a start again; the runner asks once a day. */
  function resume(item: Item, account: Account, now: number): void {
    const { id, endDay } = item.guard;
    if (isStopped(account) || item.cause === 'changed_outside') return;
    if (endDay !== null && endDay < today(account, now)) return;
    if (rowsAbout(id).length > 0) return;
    count(tally, 'resume:asked');
    const action = { kind: 'set_status', objectId: id, planKey: null, status: 'active' } as const;
    // asked again tomorrow, so a refusal needs no memory
    addRow(account.id, action, runner(account, now), 'resume', { refused: MOST_REFUSALS });
  }

  function moveEndDays(account: Account, now: number): void {
    const { platform: at, origin, aheadDays } = account;
    const isManaged = origin === 'managed';
    const isShrunk = isManaged && db.isShrunk;
    const day = today(account, now);
    const isGoogle = at === 'google';
    let paid: string | null | undefined;
    for (const item of ownItems(account.id)) {
      const { id, status, endDay } = item.guard;
      if (status !== 'active' || endDay === null) continue;
      const isShort = daysLeft(item, day) < MOVE_BELOW_DAYS;
      const isTime = !isGoogle || Number(day.slice(8)) <= MOVE_BY;
      if (!isShrunk && !(isShort && isTime)) continue;
      if (rowsAbout(id).some(({ change }) => change.action.kind === 'set_end_day')) continue;
      if (isManaged && paid === undefined) paid = paidUntil(now);
      let toDay = addDays(day, aheadDays);
      if (item.planEnd !== null && item.planEnd < toDay) toDay = item.planEnd;
      if (item.pauseOn !== null && item.pauseOn < toDay) toDay = item.pauseOn;
      if (isManaged) {
        if (paid === null || paid === undefined || paid < day) {
          pause(item, { kind: 'safety', cause: 'funds', at: iso(now) }, 'nothing_left');
          count(tally, 'end_day:nothing_left_paused');
          continue;
        }
        if (paid < toDay) toDay = paid;
      }
      // the same day again would start the month anew at Google; one that is over is never sent
      if (toDay === endDay || toDay < day) continue;
      const isLater = toDay > endDay;
      // what reaches further than 35 days cannot be, so a nearer day comes from the money or the plan alone
      if (isLater ? !isShort || !isTime : !isShrunk && toDay !== paid && toDay !== item.planEnd)
        continue;
      const action = { kind: 'set_end_day', objectId: id, fromDay: endDay, toDay } as const;
      const code = isLater ? 'end_day_on' : 'end_day_nearer';
      addRow(account.id, action, runner(account, now), code, {
        isAfterNearer: isLater && isManaged,
      });
      count(tally, `end_day:${isLater ? 'later' : 'nearer'}_asked`);
    }
  }

  // ---------- plans ----------

  function savePlan(event: Extract<HistoryEvent, { kind: 'plan' }>, now: number): void {
    const saved = db.plans.find(({ planId }) => planId === event.planId);
    const lines = event.lines.filter(({ accountId }) => accountOf(accountId).joinsAt <= now);
    // after a dead time a first day can be over: a campaign that was never saved starts today
    const mended = lines.map((line) => {
      const day = today(accountOf(line.accountId), now);
      const isNew = !saved?.versions.some((v) => v.campaigns.some(({ key }) => key === line.key));
      if (!isNew || line.startDay >= day) return line;
      const endDay = line.endDay !== null && line.endDay < day ? day : line.endDay;
      return { ...line, startDay: day, endDay };
    });
    if (mended.length === 0) return;
    const plan = writeVersion({ goal: event.goal, lines: mended }, saved, db, history, now);
    const { problems, passedOver } = versionProblems(plan, saved, db, history, now);
    if (passedOver > 0) count(tally, 'plan:start_day_passed_over');
    if (problems.length > 0) {
      count(tally, 'plan:not_saved');
      for (const { code } of problems) count(tally, `plan:not_saved_${code}`);
      return;
    }
    count(tally, saved === undefined ? 'plan:first' : 'plan:next_version');
    const starts = Object.fromEntries(mended.map(({ key, startAt: at }) => [key, Date.parse(at)]));
    if (saved === undefined) {
      const { planId } = event;
      db.plans.push({ planId, versions: [plan], startAt: starts, isNew: true });
      return;
    }
    for (const accountId of new Set(saved.versions.at(-1)?.campaigns.map((c) => c.accountId))) {
      if (plan.campaigns.some((campaign) => campaign.accountId === accountId)) continue;
      count(tally, 'plan:last_campaign_of_an_account_dropped');
    }
    saved.versions.push(plan);
    saved.startAt = { ...starts, ...saved.startAt };
    saved.isNew = true;
  }

  const isOfPlan = ({ change: { basis } }: Row, { planId }: Plan) =>
    basis.kind === 'plan' && basis.planId === planId;

  /** The new versions against what runs, once nothing of the plan is under way: else it would be made twice. */
  function comparePlans(now: number): void {
    for (const plan of db.plans) {
      if (!plan.isNew) continue;
      if (db.journal.some((row) => isOfPlan(row, plan) && isFlying(row))) continue;
      plan.isNew = false;
      db.journal = db.journal.filter((row) => !isOfPlan(row, plan));
      comparePlan(plan, now);
    }
  }

  function comparePlan(plan: Plan, now: number): void {
    const version = plan.versions.length;
    const wanted = plan.versions.at(-1) as Plan['versions'][number];
    const endDays: Record<string, string> = {};
    for (const { accountId } of wanted.campaigns) {
      if (endDays[accountId] !== undefined) continue;
      const account = accountOf(accountId);
      const day = today(account, now);
      endDays[accountId] = addDays(day, account.aheadDays);
      if (account.origin !== 'managed') continue;
      const made = wanted.campaigns
        .filter(({ accountId: id, key }) => id === accountId && !objectAt(id, key))
        .map(({ key, dailyMinor }) => ({
          id: key,
          ours: true,
          status: 'active' as const,
          dailyMinor,
          lifetimeLeftMinor: null,
          endDay: endDays[accountId] as string,
          days: [{ day, maxMinor: dailyMinor }],
          since: null,
          edits: [],
        }));
      if (made.length === 0) continue;
      const paid = paidUntil(now, made, accountId);
      // with nothing paid it is made all the same, and the guard holds its start
      if (paid !== null && paid >= day && paid < (endDays[accountId] as string)) {
        endDays[accountId] = paid;
      }
    }
    const { changes } = planChanges({
      planId: plan.planId,
      version,
      plan: wanted,
      live: db.objects,
      endDays,
    });
    for (const campaign of wanted.campaigns) {
      const object = objectAt(campaign.accountId, campaign.key);
      const item = object && itemOf(object.id);
      if (item === undefined) continue;
      item.planEnd = campaign.endDay;
      item.pauseOn = null;
    }
    for (const change of changes) addPlanChange(plan, change, now);
  }

  function addPlanChange(plan: Plan, change: Change, now: number): void {
    const { accountId, action, reason } = change;
    const account = accountOf(accountId);
    const day = today(account, now);
    if (action.kind === 'set_end_day') {
      const item = itemOf(action.objectId);
      if (action.toDay < day && item !== undefined) {
        // a last day that is over is not sent
        count(tally, 'plan:last_day_over_paused');
        if (item.guard.status === 'active') pause(item, change.basis, 'last_day_over');
        return;
      }
      count(tally, 'end_day:nearer_asked');
    }
    if (action.kind !== 'set_status' || action.status !== 'active') {
      pushRow(change);
      return;
    }
    const key =
      action.planKey ?? db.objects.find(({ id }) => id === action.objectId)?.planKey ?? '';
    const wanted = plan.versions.at(-1)?.campaigns.find((campaign) => campaign.key === key);
    if (wanted !== undefined && wanted.endDay !== null && wanted.endDay < day) return;
    if (reason.code === 'plan_resume') count(tally, 'plan:resumed');
    pushRow(change, { notBefore: plan.startAt[key] ?? 0 });
  }

  /** A start names the plan key until its campaign is made; then the campaign itself. */
  function nameStarts(now: number): void {
    for (const row of db.journal) {
      const { action, accountId } = row.change;
      if (action.kind !== 'set_status' || action.objectId !== null || isFlying(row)) continue;
      const campaign = objectAt(accountId, action.planKey ?? '');
      if (campaign === undefined) continue;
      // it starts only when all that is made for it stands
      if (isMaking(accountId, action.planKey ?? '')) continue;
      row.change = { ...row.change, action: { ...action, objectId: campaign.id, planKey: null } };
      row.about = campaign.id;
      if (row.notBefore < now) row.notBefore = now;
    }
  }

  // ---------- 4.7: the stop ----------

  function stop(accountId: string | null, now: number): void {
    if (accountId === null) db.isStopped = true;
    for (const account of db.accounts) {
      if (accountId !== null && account.id !== accountId) continue;
      if (accountId !== null) account.isStopped = true;
      const hasMore = (row: Row) => row.change.accountId === account.id && !row.isPause;
      db.journal = db.journal.filter((row) => isFlying(row) || !hasMore(row));
      pauseAll(account, 'stopped', now);
    }
    changed(null, now);
    settleStops(now);
  }

  function go(accountId: string | null, now: number): void {
    if (accountId === null) db.isStopped = false;
    for (const account of db.accounts) {
      if (accountId !== null && account.id !== accountId) continue;
      if (accountId !== null) account.isStopped = false;
      if (isStopped(account)) continue;
      account.quietSince = null;
      for (const item of ownItems(account.id)) {
        if (item.guard.status !== 'paused' || item.cause !== 'stopped') continue;
        const day = today(account, now);
        if (item.planEnd === null || item.planEnd >= day) resume(item, account, now);
      }
    }
    // what the stop cancelled is found again by comparing
    for (const plan of db.plans) plan.isNew = true;
    changed(null, now);
  }

  function settleStops(now: number): void {
    for (const account of db.accounts) {
      if (!isStopped(account) || account.quietSince !== null) continue;
      const isOpen = db.journal.some(({ change, isPause, isStart, state }) => {
        if (change.accountId !== account.id) return false;
        return isPause || (isStart && (state === 'sending' || state === 'unknown'));
      });
      if (isOpen || ownItems(account.id).some(({ guard }) => guard.status === 'active')) continue;
      account.quietSince = now;
      count(tally, 'stop:quiet');
    }
  }

  // ---------- what people, banks and platforms do ----------

  function campaignOf(accountId: string, n: number): Item | undefined {
    const items = db.items.filter(
      (item) => item.accountId === accountId && item.guard.ours === n >= 0,
    );
    return items[Math.max(0, n) % Math.max(1, items.length)];
  }

  function happen(event: HistoryEvent, now: number): void {
    const staff: ChangeBasis = { kind: 'staff', requestId: `${event.kind} ${event.at}` };
    if (event.kind !== 'crash') count(tally, `event:${event.kind}`);
    switch (event.kind) {
      case 'plan':
        savePlan(event, now);
        return;
      case 'stop':
        stop(event.accountId, now);
        return;
      case 'go':
        go(event.accountId, now);
        return;
      case 'limit': {
        if (event.accountId === null) db.totalMinor = event.limitMinor;
        else accountOf(event.accountId).limitMinor = event.limitMinor;
        release('change');
        changed(event.accountId, now);
        return;
      }
      case 'payment':
        db.receivedMinor = (db.receivedMinor ?? 0) + event.minor;
        release('change');
        changed(null, now);
        return;
      case 'payment_failed':
        return;
      case 'refund':
      case 'dispute':
        takeBack(event, now);
        return;
      case 'crash':
        return;
      case 'dead':
        return;
      case 'no_figures':
      case 'no_rate':
      case 'no_budget': {
        const account = accountOf(event.accountId);
        const until = now + event.hours * HOUR;
        if (event.kind === 'no_figures') account.noFiguresUntil = until;
        if (event.kind === 'no_rate') account.noRateUntil = until;
        if (event.kind === 'no_budget') account.noBudgetUntil = until;
        put(until, { kind: 'expire', accountId: account.id }, true);
        changed(account.id, now);
        return;
      }
      case 'budget':
      case 'end_day':
      case 'status':
      case 'brake':
        break;
    }
    const account = accountOf(event.accountId);
    const item = campaignOf(event.accountId, event.campaign);
    if (item === undefined || account.joinsAt > now || item.guard.status === 'removed') return;
    const { id, dailyMinor, endDay, status } = item.guard;
    if (event.kind === 'status') {
      if (event.status !== 'active' && status !== 'active' && event.status !== 'removed') return;
      if (event.status === 'active' && status === 'active') return;
      const action = {
        kind: 'set_status',
        objectId: id,
        planKey: null,
        status: event.status,
      } as const;
      addRow(account.id, action, staff, 'staff_status');
    } else if (event.kind === 'budget') {
      const basis: ChangeBasis =
        event.by === 'staff'
          ? staff
          : { kind: 'policy', policyKey: 'pace', policyVersion: 1, day: event.at };
      let toMinor = Math.max(1, Math.floor(((dailyMinor ?? 0) * (event.perMille ?? 0)) / 1000));
      if (event.perMille === null) {
        toMinor = largestBudget(memory.inputs.at(now), account.id, id);
        // while the accounts stand in two months the answer says nothing: nobody lowers because of it
        if (toMinor <= (dailyMinor ?? 0)) return;
        count(tally, 'budget:raised_to_the_largest');
      }
      if (toMinor === dailyMinor) return;
      setBudget(item, toMinor, basis, 'asked');
    } else if (event.kind === 'end_day') {
      const toDay = addDays(endDay ?? today(account, now), event.days);
      if (toDay === endDay) return;
      if (toDay < today(account, now)) {
        if (status === 'active') pause(item, staff, 'last_day_over');
        return;
      }
      const isLater = endDay !== null && toDay > endDay;
      count(tally, `end_day:${isLater ? 'later' : 'nearer'}_asked`);
      addRow(
        account.id,
        { kind: 'set_end_day', objectId: id, fromDay: endDay, toDay },
        staff,
        'asked',
      );
    } else {
      if (status !== 'active' || endDay === null) return;
      const day = today(account, now);
      const basis: ChangeBasis = { kind: 'safety', cause: 'changed_outside', at: iso(now) };
      if (endDay > day) {
        addRow(
          account.id,
          { kind: 'set_end_day', objectId: id, fromDay: endDay, toDay: day },
          basis,
          'brake',
        );
      } else pause(item, basis, 'brake');
    }
  }

  /** A refund takes back only what the campaigns cannot spend any more; a dispute takes what it wants. */
  function takeBack(event: Extract<HistoryEvent, { kind: 'refund' | 'dispute' }>, now: number) {
    const received = db.receivedMinor ?? 0;
    let { minor } = event;
    if (event.kind === 'refund') {
      const input = memory.inputs.at(now);
      const worst = worstCase(input);
      let free = received;
      for (const { id, origin, spend, spentBeforeMinor } of input.accounts) {
        if (origin !== 'managed') continue;
        const open = worst[id]?.untilEndMinor;
        if (open === undefined) return;
        // what is read of open days is in both: a little less is given back
        free -= open + spentBeforeMinor + spend.reduce((sum, row) => sum + row.minor, 0);
      }
      minor = Math.min(minor, Math.max(0, free));
      if (minor > 0) count(tally, 'money:refunded');
    }
    db.receivedMinor = Math.max(0, received - minor);
    changed(null, now);
    db.isShrunk = true;
    for (const account of joined(now)) {
      if (account.origin === 'managed') moveEndDays(account, now);
    }
    db.isShrunk = false;
  }

  // ---------- the server lives again ----------

  function dailyAt({ timeZone, dailyMinute }: Account, now: number): number {
    const day = localDayAt(now, timeZone);
    const at = dayStart(day, timeZone) + dailyMinute * MINUTE;
    return at > now ? at : dayStart(addDays(day, 1), timeZone) + dailyMinute * MINUTE;
  }

  /** Every timer it needs, made from the store alone. */
  function wakeUp(now: number): void {
    isAlive = true;
    for (const account of db.accounts) {
      put(dailyAt(account, now), { kind: 'daily', accountId: account.id });
      if (account.joinsAt > now) put(account.joinsAt, { kind: 'join', accountId: account.id });
      else if (account.readAt === null) {
        put(Math.max(now, account.joinsAt + account.firstReadMinutes * MINUTE), { kind: 'read' });
      }
    }
    put(now, { kind: 'read' });
    if (history.hasWatchdog) {
      memory.watchAt = now;
      put(now, { kind: 'watch' });
    }
    for (const row of db.journal) {
      if (!isFlying(row)) continue;
      const sentAt = Math.max(...row.attempts.map((attempt) => attempt.sentAt));
      put(Math.max(now, sentAt + DOUBT), { kind: 'look', rowId: row.id });
      count(tally, 'crash:row_found_again');
      if (now - sentAt > LONGEST_WAY) count(tally, 'crash:row_found_after_an_hour');
    }
  }

  function revive(now: number): void {
    wakeUp(now);
    list(now);
    // what is left waits on when our side dies once more in between
    for (let task = missed.shift(); task !== undefined; task = missed.shift())
      play(task, now, true);
    readFigures(now);
    for (const account of joined(now)) daily(account, now);
  }

  // ---------- one after the other ----------

  /** What reaches the server later when it is dead. */
  const isForServer = ({ kind }: Task) =>
    kind === 'event' || kind === 'approve' || kind === 'expire';

  function play(task: Task, now: number, isOurs: boolean): void {
    switch (task.kind) {
      case 'midnight':
        return;
      case 'revive':
        revive(now);
        return;
      case 'event':
        if (task.event.kind === 'dead') {
          count(tally, 'event:dead');
          die(now + task.event.days * DAY);
          throw new Died();
        }
        happen(task.event, now);
        return;
      case 'approve': {
        const row = db.journal.find(({ id }) => id === task.rowId);
        if (row === undefined || row.waitsFor !== 'approval') return;
        db.approved.push(row.change.key);
        row.state = 'ready';
        row.waitsFor = null;
        count(tally, 'approved');
        return;
      }
      case 'expire':
        changed(task.accountId, now);
        return;
      case 'arrive':
        arrive(task, now, isOurs);
        return;
      case 'answer':
        answered(task, now);
        return;
      case 'look':
        look(task.rowId, now);
        return;
      case 'join': {
        count(tally, 'account:joined_later');
        list(now);
        changed(null, now);
        const { firstReadMinutes } = accountOf(task.accountId);
        put(now + firstReadMinutes * MINUTE, { kind: 'read' });
        return;
      }
      case 'daily': {
        const account = accountOf(task.accountId);
        put(dailyAt(account, now), task);
        if (account.joinsAt <= now) daily(account, now);
        return;
      }
      case 'read':
        readFigures(now);
        return;
      case 'watch':
        // an earlier look was put in its place
        if (now === memory.watchAt) watch(now);
        return;
      case 'wake':
        return;
    }
  }

  function moment(at: number, what: string): void {
    options.onMoment?.({
      at,
      what,
      accounts: db.accounts.map(({ id, timeZone, limitMinor, quietSince }) => {
        return { id, month: monthAt({ timeZone }, at), limitMinor, quietSince };
      }),
      totalMinor: db.totalMinor,
      receivedMinor: db.receivedMinor,
      raises,
      platform: simulated,
    });
  }

  // ---------- from the beginning to the end ----------

  const zones = new Map<string, string[]>();
  for (const { id, timeZone } of history.accounts) {
    zones.set(timeZone, [...(zones.get(timeZone) ?? []), id]);
  }
  count(tally, `zones:${zones.size}`);
  if (zones.has('Europe/Amsterdam') && zones.has('America/New_York')) {
    count(tally, 'zones:amsterdam_new_york');
  }
  if (zones.has('Pacific/Kiritimati') && zones.has('Pacific/Pago_Pago')) {
    count(tally, 'zones:kiritimati_pago_pago');
  }
  for (const { platform: at, origin } of history.accounts) {
    count(tally, `platform:${at}`);
    count(tally, `origin:${origin}`);
  }
  for (const [timeZone, accountIds] of zones) {
    const day = addDays(localDayAt(startAt, timeZone), 1);
    const at = dayStart(day, timeZone);
    if (at <= endAt)
      agenda.put({ at, order: -1, life: null, task: { kind: 'midnight', accountIds, day } });
  }
  for (const event of history.events) {
    if (event.kind !== 'crash') put(Date.parse(event.at), { kind: 'event', event }, true);
  }
  // the figures are read on time by the clock, whatever else happens
  wakeUp(startAt);
  list(startAt);
  for (
    let at = startAt + history.readEveryMinutes * MINUTE;
    at <= endAt;
    at += history.readEveryMinutes * MINUTE
  ) {
    put(at, { kind: 'read' }, true);
  }

  let atOnce = { at: startAt, tasks: 0 };
  for (let next = agenda.take(); next !== undefined; next = agenda.take()) {
    const { at: now, life: of, task } = next;
    atOnce = { at: now, tasks: now === atOnce.at ? atOnce.tasks + 1 : 1 };
    if (atOnce.tasks > MOST_AT_ONCE) throw new Error(`the stand-in stands still at ${iso(now)}`);
    if (task.kind === 'midnight') {
      moment(now, 'midnight');
      const zone = accountOf(task.accountIds[0] as string).timeZone;
      let day = task.day;
      // a day that a zone skips has no instant of its own
      do day = addDays(day, 1);
      while (dayStart(day, zone) <= now);
      const at = dayStart(day, zone);
      if (at <= endAt) agenda.put({ at, order: -1, life: null, task: { ...task, day } });
      continue;
    }
    if (of !== null && of !== life) continue;
    if (!isAlive && task.kind !== 'revive') {
      if (task.kind === 'read') continue;
      if (isForServer(task)) {
        missed.push(task);
        continue;
      }
    }
    try {
      const isOurs = task.kind !== 'arrive' || isLivingSender(task);
      play(task, now, isOurs);
      if (isAlive) {
        work(now);
      }
    } catch (error) {
      if (!(error instanceof Died)) throw error;
    }
    moment(now, task.kind === 'event' ? task.event.kind : task.kind);
  }

  /** A request that is on its way outlives the sender that would hear its answer. */
  function isLivingSender({ rowId, n }: Extract<Task, { kind: 'arrive' }>): boolean {
    return isAlive && memory.senders.has(senderOf(rowId, n));
  }

  moment(endAt, 'end');
  return { tally, raises, db };
}
