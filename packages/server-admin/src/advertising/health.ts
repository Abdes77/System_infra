// The health of a tenant's advertising (track TADO, Q41.1911, autobuild/steps/TADO-contract.md
// section 4). `adsHealth` is pure: the facts of one tenant in, the health and the reasons (codes)
// out. No clock is read: `now` comes in, and every day, month and age is counted from it in UTC.
// "More than" and "under" are strict, "at least" is not. The names of alarms are text.

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

const STOPPED_MINUTES = 180;
const IN_DOUBT_MINUTES = 60;
const FIGURES_BEHIND_DAYS = 2;
const ALARM_DAYS_BACK = 1;
// Shares in whole percent, so that a limit is compared in integers and never rounded.
const NEAR_BUDGET_SPENT_PERCENT = 90;
const NEAR_BUDGET_MONTH_PERCENT = 80;
const FUNDS_LOW_PERCENT = 10;
const UNLISTED_PERCENT = 1;

export type AdsHealth = 'ok' | 'watch' | 'bad';

/** The reasons in the order of the table of Q41.1911, each with its weight. */
export const ADS_HEALTH_REASONS = [
  { reason: 'over_limit', weight: 'bad' },
  { reason: 'pause_failed', weight: 'bad' },
  { reason: 'wrong_account', weight: 'bad' },
  { reason: 'created_twice', weight: 'bad' },
  { reason: 'feature_off_running', weight: 'bad' },
  { reason: 'runs_though_stopped', weight: 'bad' },
  { reason: 'figures_missing', weight: 'bad' },
  { reason: 'in_doubt', weight: 'bad' },
  { reason: 'sealed', weight: 'watch' },
  { reason: 'breaker', weight: 'watch' },
  { reason: 'account_paused', weight: 'watch' },
  { reason: 'near_budget', weight: 'watch' },
  { reason: 'funds_low', weight: 'watch' },
  { reason: 'spend_unlisted', weight: 'watch' },
  { reason: 'policy', weight: 'watch' },
  { reason: 'lost_access', weight: 'watch' },
  { reason: 'gave_up', weight: 'watch' },
  { reason: 'billing', weight: 'watch' },
  { reason: 'our_mistake', weight: 'watch' },
  { reason: 'changed_outside', weight: 'watch' },
  { reason: 'cap_failed', weight: 'watch' },
  { reason: 'waits_for_staff', weight: 'watch' },
  { reason: 'mixed_currency', weight: 'watch' },
  { reason: 'unreadable', weight: 'watch' },
] as const satisfies readonly {
  reason: string;
  weight: Exclude<AdsHealth, 'ok'>;
}[];

export type AdsHealthReason = (typeof ADS_HEALTH_REASONS)[number]['reason'];

/** The reasons that are an alarm of the same name; other alarms are no reason. */
const ALARM_REASONS = [
  'over_limit',
  'pause_failed',
  'wrong_account',
  'created_twice',
  'feature_off_running',
  'policy',
  'lost_access',
  'gave_up',
  'billing',
  'our_mistake',
  'changed_outside',
  'cap_failed',
] as const satisfies readonly AdsHealthReason[];

export interface AdsHealthFacts {
  /** ISO, UTC; "today", the month and every age are counted from it. */
  now: string;
  /** null: never read. */
  state: 'off' | 'starting' | 'on' | 'stopping' | null;
  /** Could not be read this time. */
  unreadable: boolean;
  /** UTC days; older ones may be in it. */
  alarms: readonly { code: string; day: string }[];
  platforms: readonly {
    platform: string;
    /** The earliest standing stop over it: tenant, platform or all. */
    stoppedAt: string | null;
    sealed: boolean;
    breakerOpen: boolean;
    /** Campaigns of ours that may be active. */
    campaigns: number;
    inFlight: number;
    /** When the two numbers were read. */
    readAt: string | null;
  }[];
  /**
   * The oldest day figures reach, over accounts with running campaigns; an account without any
   * figure counts with the day before its first campaign ran; null: none runs.
   */
  figuresDay: string | null;
  /** The oldest change `unknown` or `sending`. */
  inDoubtSince: string | null;
  /** Accounts paused for a cause other than a stop. */
  pausedOther: number;
  budgetMinor: number | null;
  shareMinor: number | null;
  spentMinor: number | null;
  unlistedMinor: number | null;
  managedRunning: number;
  fundsLeftMinor: number | null;
  proposed: number;
  /** Staff tasks that people must end. */
  staffTasks: number;
  mixedCurrency: boolean;
}

/** The UTC day (`YYYY-MM-DD`) of a time in milliseconds. */
const dayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** The reasons that rest on platform tables: judged also when the tenant could not be read. */
function platformReasons(facts: AdsHealthFacts, now: number, found: Set<AdsHealthReason>): void {
  const oldest = dayOf(now - ALARM_DAYS_BACK * DAY_MS);
  const today = dayOf(now);
  const current = new Set(
    facts.alarms.filter((a) => a.day >= oldest && a.day <= today).map((a) => a.code),
  );
  for (const reason of ALARM_REASONS) if (current.has(reason)) found.add(reason);
  if (facts.platforms.some((p) => p.sealed)) found.add('sealed');
  if (facts.platforms.some((p) => p.breakerOpen)) found.add('breaker');
  if (facts.staffTasks > 0) found.add('waits_for_staff');
}

/** The reasons that rest on what was read from the tenant. */
function tenantReasons(facts: AdsHealthFacts, now: number, found: Set<AdsHealthReason>): void {
  const stillRuns = facts.platforms.some(
    (p) =>
      p.stoppedAt !== null &&
      p.readAt !== null &&
      (p.campaigns > 0 || p.inFlight > 0) &&
      Date.parse(p.readAt) > Date.parse(p.stoppedAt) + STOPPED_MINUTES * MINUTE_MS,
  );
  if (stillRuns) found.add('runs_though_stopped');
  if (facts.figuresDay !== null && facts.figuresDay < dayOf(now - FIGURES_BEHIND_DAYS * DAY_MS)) {
    found.add('figures_missing');
  }
  if (
    facts.inDoubtSince !== null &&
    now - Date.parse(facts.inDoubtSince) > IN_DOUBT_MINUTES * MINUTE_MS
  ) {
    found.add('in_doubt');
  }
  if (facts.pausedOther > 0) found.add('account_paused');

  const { budgetMinor, shareMinor, spentMinor, unlistedMinor, fundsLeftMinor } = facts;
  // The part of the month that is over: the UTC days already ended by the days of the month.
  const date = new Date(now);
  const ended = date.getUTCDate() - 1;
  const inMonth = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  if (
    budgetMinor !== null &&
    spentMinor !== null &&
    spentMinor > 0 &&
    spentMinor * 100 >= (budgetMinor - (shareMinor ?? 0)) * NEAR_BUDGET_SPENT_PERCENT &&
    ended * 100 < inMonth * NEAR_BUDGET_MONTH_PERCENT
  ) {
    found.add('near_budget');
  }
  if (
    facts.managedRunning > 0 &&
    budgetMinor !== null &&
    fundsLeftMinor !== null &&
    fundsLeftMinor * 100 < budgetMinor * FUNDS_LOW_PERCENT
  ) {
    found.add('funds_low');
  }
  if (
    unlistedMinor !== null &&
    spentMinor !== null &&
    unlistedMinor * 100 > spentMinor * UNLISTED_PERCENT
  ) {
    found.add('spend_unlisted');
  }
  if (facts.proposed > 0) found.add('waits_for_staff');
  if (facts.mixedCurrency) found.add('mixed_currency');
}

/**
 * The worst reason decides; no reason is `ok`. `null` with no reason: advertising is off or was
 * never read, and nothing of ours runs. A tenant that could not be read is never `null` or `ok`.
 */
export function adsHealth(facts: AdsHealthFacts): {
  health: AdsHealth | null;
  reasons: AdsHealthReason[];
} {
  const idle = facts.platforms.every((p) => p.campaigns === 0 && p.inFlight === 0);
  if (!facts.unreadable && (facts.state === 'off' || facts.state === null) && idle) {
    return { health: null, reasons: [] };
  }
  const now = Date.parse(facts.now);
  const found = new Set<AdsHealthReason>();
  platformReasons(facts, now, found);
  if (facts.unreadable) found.add('unreadable');
  else tenantReasons(facts, now, found);

  const rows = ADS_HEALTH_REASONS.filter((row) => found.has(row.reason));
  const worst = rows.some((row) => row.weight === 'bad') ? 'bad' : 'watch';
  return {
    health: rows.length === 0 ? 'ok' : worst,
    reasons: rows.map((row) => row.reason),
  };
}
