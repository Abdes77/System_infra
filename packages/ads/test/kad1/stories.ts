// Histories written by hand, and what is seen while one is played: every request with the instant of its verdict,
// every answer of the guard, and the truth of the platform, which only the tests ask for.
import { dayStart } from '../../src/calendar.ts';
import type {
  Change,
  ChangeAction,
  GuardInput,
  GuardVerdict,
  LiveObject,
} from '../../src/index.ts';
import type { SimPlatform } from '../../src/simulate/index.ts';
import type { Fate, History, HistoryAccount, HistoryEvent, PlanLine } from './history.ts';
import { iso } from './history.ts';
import type { Moment, Played } from './pipeline.ts';
import { playHistory } from './pipeline.ts';

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

const AT_ONCE: Fate = {
  way: 0,
  lateWay: 0,
  isGone: false,
  answer: 0,
  kind: 'answer',
  readAfter: 0,
};

/** Every request is answered at once, but for these, by their number from 0 on. */
export function fates(others: Record<number, Partial<Fate>> = {}): Fate[] {
  return Array.from({ length: 300 }, (_, n) => ({ ...AT_ONCE, ...others[n] }));
}

/** A connected account at Meta in dollars and UTC; the runner works at noon. */
export function anAccount(change: Partial<HistoryAccount> = {}): HistoryAccount {
  return {
    id: 'a1',
    platform: 'meta',
    origin: 'connected',
    currency: 'USD',
    timeZone: 'UTC',
    mode: 'automatic',
    limitMinor: 1_000_000,
    joinsAt: '2027-01-04T06:00:00.000Z',
    firstReadMinutes: 0,
    dailyMinute: 720,
    aheadDays: 35,
    whenRefused: 'leave',
    people: [],
    ...change,
  };
}

/** Six weeks from 4 January 2027, a Monday, with one account and no plan. */
export function aHistory(change: Partial<History> = {}): History {
  return {
    seed: 1,
    greed: 'max',
    startAt: '2027-01-04T06:00:00.000Z',
    endAt: '2027-02-15T06:00:00.000Z',
    hasWatchdog: true,
    widerDays: 0,
    readEveryMinutes: 360,
    approveMinutes: 60,
    total: { currency: 'USD', limitMinor: 10_000_000 },
    funds: null,
    rates: {},
    usdRates: { EUR: '0.92592593', GBP: '0.78740157', JPY: '149.25373134', KWD: '0.30769231' },
    accounts: [anAccount()],
    fates: fates(),
    events: [],
    ...change,
  };
}

/** A campaign that starts on 5 January at 10:00 UTC with that share of `largestDaily`. */
export function aLine(change: Partial<PlanLine> = {}): PlanLine {
  const startAt = change.startAt ?? '2027-01-05T10:00:00.000Z';
  return {
    key: 'c1',
    accountId: 'a1',
    budget: { of: 'largest', perMille: 500 },
    startDay: startAt.slice(0, 10),
    startAt,
    endDay: null,
    maxClickMinor: null,
    ...change,
  };
}

export const planAt = (at: string, ...lines: PlanLine[]): HistoryEvent => ({
  at,
  kind: 'plan',
  planId: 'p1',
  goal: 'visits',
  lines,
});
export const FIRST_PLAN = '2027-01-04T07:00:00.000Z';

export interface Sent {
  /** When it reached the platform, and the instant of its verdict. */
  at: string;
  sentAt: string;
  accountId: string;
  action: ChangeAction;
  basis: Change['basis']['kind'];
  code: string;
}

export interface Asked extends Omit<Sent, 'at' | 'sentAt'> {
  now: string;
  answer: GuardVerdict;
  input: GuardInput;
}

export interface Seen extends Played {
  sent: Sent[];
  asked: Asked[];
  /** What was really spent up to an instant; `month` null: ever. */
  spent(at: string, accountId?: string, month?: string | null): number;
  /** What a reader sees at the end. */
  live: LiveObject[];
  /** The campaigns of ours at the end. */
  campaigns: LiveObject[];
}

const told = ({ accountId, action, basis, reason }: Change) => {
  return { accountId, action, basis: basis.kind, code: reason.code };
};

export function see(history: History, onMoment?: (moment: Moment) => void): Seen {
  const sent: Sent[] = [];
  const asked: Asked[] = [];
  let platform: SimPlatform | undefined;
  const played = playHistory(history, {
    onSend: (change, sentAt, at) => {
      sent.push({ at: iso(at), sentAt: iso(sentAt), ...told(change) });
    },
    onGuard: (input, verdicts) => {
      for (const [n, change] of input.changes.entries()) {
        const answer = verdicts[n] as GuardVerdict;
        asked.push({ now: input.now, ...told(change), answer, input });
      }
    },
    onMoment: (moment) => {
      platform = moment.platform;
      onMoment?.(moment);
    },
  });
  const truth = platform as SimPlatform;
  const live = truth.live(history.endAt);
  return {
    ...played,
    sent,
    asked,
    spent: (at, accountId = 'a1', month = null) => truth.spent(at, accountId, month),
    live,
    campaigns: live.filter(({ kind, ours }) => kind === 'campaign' && ours),
  };
}

/** The first instant of a local day. */
export const dayBegins = (day: string, zone = 'UTC'): string => iso(dayStart(day, zone));

/** The requests of one kind; of a status with this status. */
export function ofKind(sent: readonly Sent[], kind: ChangeAction['kind'], status?: string): Sent[] {
  return sent.filter(({ action }) => {
    if (action.kind !== kind) return false;
    return action.kind !== 'set_status' || status === undefined || action.status === status;
  });
}
