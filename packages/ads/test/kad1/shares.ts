// Whether the histories were hard enough (Q41.130): how many of them held each thing, in whole numbers that can be
// added up over the chunks, and what is still missing.
import type { AdsPlatform, GuardReason } from '../../src/index.ts';
import type { CheckedHistory } from './checks.ts';
import type { CrashPoint, History } from './history.ts';
import { CRASH_POINTS } from './history.ts';

const REASONS = [
  'stopped',
  'no_limit',
  'no_rate',
  'not_ours',
  'unknown_budget',
  'below_minimum',
  'edit_rate',
  'no_end_day',
  'no_figures',
  'month_cap',
  'next_month_cap',
  'total_cap',
  'next_total_cap',
  'funds',
  'not_lowering',
  'suggest_only',
  'mode_approve',
] as const satisfies readonly GuardReason[];
/** These only have to occur. */
const RARE: readonly GuardReason[] = ['not_ours', 'suggest_only', 'mode_approve', 'not_lowering'];
const PLATFORMS = ['google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon'] as const;
const CAUSES = ['no_raise', 'limit_lowered', 'account_joined', 'not_explained'] as const;

/** Each the number of histories, unless said. */
export interface Counts {
  histories: number;
  watchdogHistories: number;
  /** Of accounts and of the total, compared up to their end. */
  months: number;
  /** Instants at which the truth was looked at. */
  moments: number;
  /** Guard calls asked again in another order. */
  asked: number;
  /** Things that did not hold, and those of them in histories without the watchdog. */
  violations: number;
  violationsWithoutWatchdog: number;
  /** Months above the limit in force at their end, and by cause. */
  overLimitAtEnd: number;
  overLimitCauses: Record<(typeof CAUSES)[number], number>;
  raiseAllowed: number;
  raiseRefused: number;
  /** A raise refused because the total of its month is not known: accounts have left it. */
  heldTwoMonths: number;
  /** An account month of 95 % of its limit or more. */
  nearLimit: number;
  watchdogPaused: number;
  /** After a safety pause. */
  resumed: number;
  crashes: Record<CrashPoint, number>;
  reasons: Record<GuardReason, number>;
  platforms: Record<AdsPlatform, number>;
}

const zeros = <K extends string>(names: readonly K[]) =>
  Object.fromEntries(names.map((name) => [name, 0])) as Record<K, number>;

export const noCounts = (): Counts => ({
  histories: 0,
  watchdogHistories: 0,
  months: 0,
  moments: 0,
  asked: 0,
  violations: 0,
  violationsWithoutWatchdog: 0,
  overLimitAtEnd: 0,
  overLimitCauses: zeros(CAUSES),
  raiseAllowed: 0,
  raiseRefused: 0,
  heldTwoMonths: 0,
  nearLimit: 0,
  watchdogPaused: 0,
  resumed: 0,
  crashes: zeros(CRASH_POINTS),
  reasons: zeros(REASONS),
  platforms: zeros(PLATFORMS),
});

export function countHistory(counts: Counts, history: History, checked: CheckedHistory): void {
  const { violations, months, moments, asked, isNearLimit, overLimitAtEnd, played } = checked;
  const tally = played?.tally ?? {};
  const has = (...names: string[]) => (names.some((name) => (tally[name] ?? 0) > 0) ? 1 : 0);
  counts.histories += 1;
  counts.watchdogHistories += history.hasWatchdog ? 1 : 0;
  counts.months += months;
  counts.moments += moments;
  counts.asked += asked;
  counts.violations += violations.length;
  counts.violationsWithoutWatchdog += history.hasWatchdog ? 0 : violations.length;
  for (const cause of CAUSES) {
    counts.overLimitAtEnd += overLimitAtEnd[cause] ?? 0;
    counts.overLimitCauses[cause] += overLimitAtEnd[cause] ?? 0;
  }
  counts.raiseAllowed += has('raise:allowed');
  counts.raiseRefused += has('raise:refused');
  counts.heldTwoMonths += has('turn:held');
  counts.nearLimit += isNearLimit ? 1 : 0;
  counts.watchdogPaused += has(
    'watchdog:limit',
    'watchdog:total',
    'watchdog:funds',
    'watchdog:blind',
  );
  counts.resumed += has('resume:worked');
  for (const point of CRASH_POINTS) counts.crashes[point] += has(`crash:${point}`);
  for (const reason of REASONS) counts.reasons[reason] += has(`reason:${reason}`);
  for (const platform of PLATFORMS) counts.platforms[platform] += has(`platform:${platform}`);
}

type Numbers = { [name: string]: number | Numbers };

export function addCounts(counts: Counts, more: Counts): void {
  const add = (to: Numbers, from: Numbers) => {
    for (const [name, value] of Object.entries(from)) {
      if (typeof value === 'number') to[name] = (to[name] as number) + value;
      else add(to[name] as Numbers, value);
    }
  };
  add(counts as unknown as Numbers, more as unknown as Numbers);
}

/** The shares of Q41.130 that these histories miss, in words; none: the proof was not empty. */
export function missedShares(counts: Counts): string[] {
  const { histories: all } = counts;
  const missed: string[] = [];
  const between = (what: string, n: number, least: number, most = 100) => {
    if (100 * n >= least * all && 100 * n <= most * all && n > 0) return;
    const limits = most < 100 ? `${least} to ${most} %` : `at least ${least} %`;
    missed.push(`${what}: ${n} of ${all} histories, ${limits} asked`);
  };
  between('a raise allowed', counts.raiseAllowed, 80);
  between('a raise refused', counts.raiseRefused, 50);
  between('an account month of 95 % of its limit', counts.nearLimit, 5);
  between('a raise held back in two months', counts.heldTwoMonths, 1);
  between('no watchdog', all - counts.watchdogHistories, 40, 60);
  between('a pause of the watchdog', counts.watchdogPaused, 0);
  between('resumed after a safety pause', counts.resumed, 0);
  for (const [point, n] of Object.entries(counts.crashes)) between(`crash ${point}`, n, 1);
  for (const [platform, n] of Object.entries(counts.platforms)) between(platform, n, 1);
  for (const reason of REASONS) {
    between(`reason ${reason}`, counts.reasons[reason], RARE.includes(reason) ? 0 : 1);
  }
  return missed;
}
