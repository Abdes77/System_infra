// The health rules of a tenant (track T11D, docs/design/part-11.md section 2.20,
// autobuild/steps/T11D-contract.md section 4). The constants are fixed here; staff do not edit
// them. `healthOf` is pure: the facts of one tenant in, the state and the reasons (codes) out.
//
//   errors_high   bad: at least 50 server errors in 7 days and at least 2 % of the calls;
//                 watch: at least 10 and at least 0.5 %.
//   jobs_failing  watch from 1 open job failure, bad from 10.
//   near_limit    watch: a metric whose latest value is at least 90 % of the tenant's limit of the
//                 same key; each such metric is its own reason (`metric`, `value`, `limit`).
//   inactive      watch: no `api_calls` for 14 days (a tenant without any call counts from its
//                 creation day).
// The state is the worst reason; no reason is `ok`. `unreadable` (a tenant whose reads failed) is
// set by the health pass, never by `healthOf`, and is `watch`.

export const HEALTH_RULES = {
  errorsBad: { errors: 50, share: 0.02 },
  errorsWatch: { errors: 10, share: 0.005 },
  jobsWatch: 1,
  jobsBad: 10,
  nearLimitShare: 0.9,
  inactiveDays: 14,
} as const;

export type HealthState = 'ok' | 'watch' | 'bad';
export type HealthReasonCode =
  | 'errors_high'
  | 'jobs_failing'
  | 'near_limit'
  | 'inactive'
  | 'unreadable';

export interface HealthReason {
  code: HealthReasonCode;
  metric?: string;
  value?: number;
  limit?: number;
}

export interface HealthFacts {
  apiCalls7d: number;
  apiErrors7d: number;
  openJobFailures: number;
  /** The last day (`YYYY-MM-DD`) with `api_calls`; null when the tenant never made a call. */
  lastActiveDay: string | null;
  /** The latest value of each metric, by key. */
  latest: Record<string, number>;
  /** The tenant's limits, by key. */
  limits: Record<string, number>;
  /** Today, `YYYY-MM-DD` (UTC). */
  today: string;
  /**
   * The tenant's creation day (`YYYY-MM-DD`): where `inactive` counts from when the tenant never
   * made a call. Without it (and without any call) the tenant counts as inactive.
   */
  createdDay?: string | null;
}

const STATE_RANK: Record<HealthState, number> = { ok: 0, watch: 1, bad: 2 };
const DAY_MS = 86_400_000;

/** Whole days from `from` to `to` (both `YYYY-MM-DD`); NaN when either is not a day. */
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** The worse of two states. */
export function worseState(a: HealthState, b: HealthState): HealthState {
  return STATE_RANK[b] > STATE_RANK[a] ? b : a;
}

/** The state of a list of reasons: `watch` for each reason, `bad` where `bad` says so. */
export function healthOf(facts: HealthFacts): { state: HealthState; reasons: HealthReason[] } {
  const reasons: HealthReason[] = [];
  let state: HealthState = 'ok';
  const add = (reason: HealthReason, level: HealthState): void => {
    reasons.push(reason);
    state = worseState(state, level);
  };

  // errors_high: the count and the share of the calls must both be reached.
  const errors = finite(facts.apiErrors7d) ? Math.max(0, facts.apiErrors7d) : 0;
  const calls = finite(facts.apiCalls7d) ? Math.max(0, facts.apiCalls7d) : 0;
  const share = calls > 0 ? errors / calls : errors > 0 ? 1 : 0;
  const { errorsBad, errorsWatch } = HEALTH_RULES;
  if (errors >= errorsBad.errors && share >= errorsBad.share) {
    add({ code: 'errors_high', value: errors }, 'bad');
  } else if (errors >= errorsWatch.errors && share >= errorsWatch.share) {
    add({ code: 'errors_high', value: errors }, 'watch');
  }

  // jobs_failing
  const failures = finite(facts.openJobFailures) ? facts.openJobFailures : 0;
  if (failures >= HEALTH_RULES.jobsBad) add({ code: 'jobs_failing', value: failures }, 'bad');
  else if (failures >= HEALTH_RULES.jobsWatch) {
    add({ code: 'jobs_failing', value: failures }, 'watch');
  }

  // near_limit: one reason per metric, in key order.
  for (const metric of Object.keys(facts.limits ?? {}).sort()) {
    const limit = facts.limits[metric];
    const value = facts.latest?.[metric];
    // A limit of 0 allows none: something in use is over it, nothing in use is as it should be.
    if (!finite(limit) || limit < 0 || !finite(value) || (limit === 0 && value <= 0)) continue;
    if (value >= HEALTH_RULES.nearLimitShare * limit) {
      add({ code: 'near_limit', metric, value, limit }, 'watch');
    }
  }

  // inactive: counted from the last call, or from the creation day when there was none.
  const since = facts.lastActiveDay ?? facts.createdDay ?? null;
  const idle = since === null ? Number.POSITIVE_INFINITY : daysBetween(since, facts.today);
  if (!Number.isNaN(idle) && idle >= HEALTH_RULES.inactiveDays) {
    add({ code: 'inactive' }, 'watch');
  }

  return { state, reasons };
}
