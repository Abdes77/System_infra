// The verdict of the pace on one change and on a whole launch (docs/design/part-41.md, Q41.1304).
// Pure, and asked only after the guard allowed the change: no answer allows what the guard refused.
// Every amount comes from `pace.ts`.
import {
  mayRun,
  mostAccount,
  mostDaily,
  type PaceInput,
  type PaceItem,
  slowStartUntil,
} from '../pace.ts';
import { GAP_MS, instant, iso, paceAt } from './pace-sums.ts';
import type { SumEntry } from './types.ts';

const MINUTE = 60_000;
/** A raise or a start of a rule is stale when its account day is older. */
const MOST_AGE_DAYS = 2;

export interface PaceQuestion {
  action:
    | { kind: 'budget'; campaignId: string; toMinor: number }
    | { kind: 'start'; campaignId: string }
    /** An end day set to `toDay`, which is not past; `wasPast`: the present one is. */
    | { kind: 'end_day'; campaignId: string; wasPast: boolean }
    /** Everything the pace does not judge: a pause, a create, an end, a bid, an earlier end day. */
    | { kind: 'other' };
  basis: 'plan' | 'policy' | 'staff' | 'undo' | 'test' | 'runner' | 'safety';
  /** The campaign's budget in the mirror, not the change's `fromMinor`. */
  presentMinor: number;
  /** Items in flight at the higher amount, and a pause in flight as still running. */
  pace: PaceInput;
  /** The same items as they are once everything in flight has ended at the lower amount. */
  settled: readonly PaceItem[];
  sums: readonly SumEntry[];
  /**
   * A raise: a cut or pause of this campaign was made after it. A start: a pause of this campaign was made after it, or its plan does not run any
   * more, or the plan version that runs does not name the campaign.
   */
  overtaken: boolean;
  /** Basis `policy` only, else null. `ageDays`: today in the account's zone less the account day. */
  rule: {
    on: boolean;
    ageDays: number;
    set: { decided: number; inForce: number };
    tenantRule: { decided: number | null; inForce: number | null };
  } | null;
}
/** Has no member that allows what the guard refused: `go_on` leaves the guard's word standing. */
export type PaceAnswer =
  | { answer: 'go_on' }
  | { answer: 'waiting'; until: string }
  | { answer: 'refused'; pace: 'raise_too_large' | 'start_too_large'; largestMinor: number }
  | {
      answer: 'cancelled';
      reason: 'rules_off' | 'rules_changed' | 'stale_decision' | 'overtaken';
    };

export function judgePace(q: PaceQuestion): PaceAnswer {
  const { action } = q;
  if (q.basis === 'safety' || action.kind === 'other') return { answer: 'go_on' };
  if (action.kind === 'budget' && action.toMinor <= q.presentMinor) return { answer: 'go_on' };
  if (action.kind === 'end_day' && !action.wasPast) return { answer: 'go_on' };

  const reason = whyCancelled(q);
  if (reason) return { answer: 'cancelled', reason };
  return action.kind === 'budget'
    ? judgeRaise(q, action.campaignId, action.toMinor)
    : judgeStart(q, action.campaignId);
}

function whyCancelled(
  q: PaceQuestion,
): Extract<PaceAnswer, { answer: 'cancelled' }>['reason'] | null {
  if (q.basis === 'policy') {
    if (!q.rule) throw new RangeError('pace: wrong rule');
    const { on, ageDays, set, tenantRule } = q.rule;
    if (!on) return 'rules_off';
    if (set.decided !== set.inForce || tenantRule.decided !== tenantRule.inForce) {
      return 'rules_changed';
    }
    if (!(ageDays <= MOST_AGE_DAYS)) return 'stale_decision';
  }
  return q.overtaken ? 'overtaken' : null;
}

function judgeRaise(q: PaceQuestion, id: string, toMinor: number): PaceAnswer {
  const inFlight = q.pace.items.find((each) => each.id === id);
  if (!inFlight) throw new RangeError('pace: wrong id');
  // The step is from the budget in the mirror, not from a raise that may have failed.
  const item = { ...inFlight, dailyMinor: q.presentMinor };
  const pace = {
    ...q.pace,
    items: q.pace.items.map((each) => (each.id === id ? item : each)),
  };
  const now = instant(pace.now, 'now');
  if (q.basis !== 'undo') {
    const end = gapEnd(item);
    if (end !== null && end > now) return { answer: 'waiting', until: iso(end) };
    if (toMinor > mostAlone(pace, item)) {
      return { answer: 'refused', pace: 'raise_too_large', largestMinor: mostDaily(pace, id) };
    }
  }
  const wanted = { id, dailyMinor: toMinor };
  // Never refused for the sum of the account: what runs can grow.
  return (
    judgeSum(q, pace, wanted, wanted) ?? {
      answer: 'waiting',
      until: laterInstants(pace, q.sums).at(-1) ?? iso(now + GAP_MS),
    }
  );
}

function judgeStart(q: PaceQuestion, id: string): PaceAnswer {
  const { pace } = q;
  const budget = (items: readonly PaceItem[]) => items.find((each) => each.id === id)?.dailyMinor;
  // A raise of this campaign in flight counts like the raise of any other.
  const wanted = { id, dailyMinor: Math.max(q.presentMinor, budget(pace.items) ?? 0) };
  const least = { id, dailyMinor: budget(q.settled) ?? q.presentMinor };
  const answer = judgeSum(q, pace, wanted, least);
  if (answer) return answer;
  const others = pace.items.filter((each) => each.active && each.id !== id);
  const [largestMinor = 0] = largestTogether(pace, [wanted, ...others]);
  return { answer: 'refused', pace: 'start_too_large', largestMinor };
}

/** The sum of the account with this campaign: it fits, will fit, or never does (null). */
function judgeSum(
  q: PaceQuestion,
  pace: PaceInput,
  wanted: { id: string; dailyMinor: number },
  least: { id: string; dailyMinor: number },
): PaceAnswer | null {
  if (mayRun(pace, wanted)) return { answer: 'go_on' };
  if (mayRun({ ...pace, items: q.settled }, least)) {
    return { answer: 'waiting', until: iso(instant(pace.now, 'now') + MINUTE) };
  }
  const until = laterInstants(pace, q.sums).find((at) => mayRun(paceAt(pace, q.sums, at), wanted));
  return until === undefined ? null : { answer: 'waiting', until };
}

/**
 * The instants ahead at which the account may reach more by itself, the earlier one first: 48 hours
 * after its last sum, and the end of the slow start.
 */
function laterInstants(pace: PaceInput, sums: readonly SumEntry[]): string[] {
  const now = instant(pace.now, 'now');
  const slow = slowStartUntil(pace);
  const last = sums.map((entry) => instant(entry.at, 'at') + GAP_MS);
  const instants = [Math.max(now, ...last), slow === null ? now : instant(slow, 'now')];
  return instants
    .filter((at) => at > now)
    .sort((a, b) => a - b)
    .map(iso);
}

function gapEnd(item: PaceItem): number | null {
  return item.lastRaiseAt === null ? null : instant(item.lastRaiseAt, 'lastRaiseAt') + GAP_MS;
}

/** What gap and step leave one campaign: its `mostDaily` if it had been alone here for long. */
function mostAlone(pace: PaceInput, item: PaceItem): number {
  const alone = {
    ...pace,
    firstActiveAt: iso(0),
    items: [item],
    sumAgoMinor: item.dailyMinor,
    idle: false,
  };
  return mostDaily(alone, item.id);
}

/** A launch as a whole (Q41.1304): `after` holds every campaign that runs once it is done, with its budget. */
export interface LaunchPace {
  pace: PaceInput;
  sums: readonly SumEntry[];
  after: readonly { id: string; dailyMinor: number }[];
}
export interface PaceTooLarge {
  code: 'pace_too_large';
  /** The largest budgets that pass now, together. */
  campaigns: { id: string; wantedMinor: number; largestMinor: number }[];
  /** When more passes; null: never by waiting. */
  until: string | null;
}

export function judgeLaunch(input: LaunchPace): PaceTooLarge | null {
  const { pace, sums, after } = input;
  // `pace.ts` checks every member of what it reads, so also a wrong id or budget of `after`.
  slowStartUntil({
    ...pace,
    items: after.map((each) => ({ ...each, active: true, lastRaiseAt: null })),
  });
  const now = largestTogether(pace, after);
  if (after.every(({ dailyMinor }, index) => now[index] === dailyMinor)) return null;

  const gaps = pace.items
    .map(gapEnd)
    .filter((end) => end !== null && end > instant(pace.now, 'now'))
    .map((end) => iso(end as number));
  const total = (budgets: readonly number[]) =>
    budgets.reduce((sum, minor) => sum + BigInt(minor), 0n);
  const until = [...laterInstants(pace, sums), ...gaps]
    .sort()
    .find((at) => total(largestTogether(paceAt(pace, sums, at), after)) > total(now));
  return {
    code: 'pace_too_large',
    campaigns: after.map(({ id, dailyMinor }, index) => ({
      id,
      wantedMinor: dailyMinor,
      largestMinor: now[index] as number,
    })),
    until: until ?? null,
  };
}

/** For each of `after` the largest budget, up to the wanted one, with which all of them pass. */
function largestTogether(pace: PaceInput, after: LaunchPace['after']): number[] {
  const wanted = after.map(({ id, dailyMinor }) => {
    const item = pace.items.find((each) => each.id === id);
    // What it has already: a campaign that does not run asks for all of its budget.
    const has = item?.active ? Math.min(item.dailyMinor, dailyMinor) : 0;
    const raised = item !== undefined && dailyMinor > item.dailyMinor;
    return {
      has: BigInt(has),
      asks: BigInt(dailyMinor - has),
      most: raised ? mostAlone(pace, item) : dailyMinor,
    };
  });
  const left = wanted.reduce((rest, each) => rest - each.has, BigInt(mostAccount(pace)));
  const asked = wanted.reduce((sum, each) => sum + each.asks, 0n);
  return wanted.map(({ has, asks, most: alone }) => {
    if (asks === 0n) return Number(has);
    const part = left >= asked ? asks : left > 0n ? (left * asks) / asked : 0n;
    return Math.min(alone, Number(has + part));
  });
}
