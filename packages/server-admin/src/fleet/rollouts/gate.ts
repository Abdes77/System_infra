// The gate of a rollout's wave (track T11E, docs/design/part-11.md 2.23 "Gate", Q11.59,
// autobuild/steps/T11E-contract.md section 4): after the last target of a wave, wait
// `observe_minutes`, then say whether the rollout may go on and, when not, every reason why.
//
// `gateOf` only reads; storing its result, moving to the next wave and pausing are the wave
// applier's (T11ES02, `waves.ts`). The three reasons, all evaluated, in this order:
//   wave_failures  more `failed` targets in the wave than `max_failures`;
//   job_failures   an `applied` target of the wave has an open `jobs.failures` row that failed after
//                  its `applied_at`: one grouped count per tenant database
//                  (`failures.openCountsSince` through `queueOf`, by `platform.tenants.database_id`);
//                  without a queue opener (no dispatch URL) it is not checked and listed in
//                  `unchecked`;
//   errors         for an `applied` target, its `api_errors` in `platform.usage_daily` summed from
//                  the UTC day of `applied_at` to the day of `now`, less `errors_at_apply`, reach
//                  `error_threshold`.
import { authDb, type SqlRunner } from '@erp/db';
import { dispatchConfigured, type Queue } from '@erp/db/queue';
import { jobsQueueOf } from '../../procedures/jobs.ts';
import { dayOf } from '../tick.ts';
import type { GateReason, Rollout } from './plan.ts';

/** The gate's reasons, in the order they are evaluated and listed. */
export const GATE_REASONS = [
  'wave_failures',
  'job_failures',
  'errors',
] as const satisfies readonly GateReason[];

export interface GateResult {
  /** `now` is at or after the wave's end plus `observe_minutes`. */
  due: boolean;
  /** Due and no reason: the rollout may go on. */
  ok: boolean;
  /** The reasons found, in the order of `GATE_REASONS`; empty when not due. */
  reasons: GateReason[];
  /** The reasons that could not be checked (`job_failures` without a queue). */
  unchecked: 'job_failures'[];
}

export interface GateDeps {
  /**
   * The queue of a tenant database. Default: `jobsQueueOf` when a dispatch URL is configured;
   * null (or no dispatch URL): `job_failures` is not checked.
   */
  queueOf?: ((databaseId: string) => Promise<Queue>) | null;
  /** The platform connection (default `authDb('admin')`). */
  db?: SqlRunner;
}

/** The parts of a rollout the gate reads. */
export type GateRollout = Pick<
  Rollout,
  'id' | 'observeMinutes' | 'maxFailures' | 'errorThreshold' | 'waveDoneAt'
>;

const COUNTS_SQL = `select
    count(*) filter (where t.state = 'failed')::int as failed,
    count(*) filter (
      where t.state = 'applied'
        and coalesce((select sum(u.value) from platform.usage_daily u
                       where u.tenant_id = t.tenant_id and u.metric = 'api_errors'
                         and u.day >= (t.applied_at at time zone 'UTC')::date
                         and u.day <= $3::date), 0)
            - coalesce(t.errors_at_apply, 0) >= $4::bigint
    )::int as errors
  from platform.rollout_targets t
 where t.rollout_id = $1::uuid and t.wave = $2::int and t.state in ('failed', 'applied')`;

const APPLIED_SQL = `select t.tenant_id::text as tenant_id, n.database_id,
    to_char(t.applied_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as applied_at
  from platform.rollout_targets t
  join platform.tenants n on n.id = t.tenant_id
 where t.rollout_id = $1::uuid and t.wave = $2::int and t.state = 'applied'
   and t.applied_at is not null`;

/** Whether an `applied` target of the wave has an open job failure newer than its apply. */
async function jobFailuresOf(
  db: SqlRunner,
  rolloutId: string,
  wave: number,
  queueOf: (databaseId: string) => Promise<Queue>,
): Promise<boolean> {
  const rows = await db.query<{ tenant_id: string; database_id: string; applied_at: string }>(
    APPLIED_SQL,
    [rolloutId, wave],
  );
  const byDatabase = new Map<string, Map<string, Date>>();
  for (const r of rows) {
    const since = byDatabase.get(r.database_id) ?? new Map<string, Date>();
    since.set(r.tenant_id, new Date(r.applied_at));
    byDatabase.set(r.database_id, since);
  }
  const found = await Promise.all(
    [...byDatabase].map(async ([databaseId, since]) => {
      const queue = await queueOf(databaseId);
      const counts = await queue.failures.openCountsSince(since);
      return [...counts.values()].some((n) => n > 0);
    }),
  );
  return found.some(Boolean);
}

/**
 * The gate of `wave` of `rollout` at `now` (see the top of this file). Not due (`now` before
 * `waveDoneAt + observeMinutes`, or the wave has not ended): `{ due: false, ok: false }` and no
 * reason is read. Writes nothing. A queue that cannot be read throws, so the gate never passes
 * on a count it did not get.
 */
export async function gateOf(
  rollout: GateRollout,
  wave: number,
  now: Date,
  deps: GateDeps = {},
): Promise<GateResult> {
  const doneAt = rollout.waveDoneAt === null ? Number.NaN : Date.parse(rollout.waveDoneAt);
  const due = Number.isFinite(doneAt) && now.getTime() >= doneAt + rollout.observeMinutes * 60_000;
  if (!due) return { due: false, ok: false, reasons: [], unchecked: [] };

  const db = deps.db ?? authDb('admin');
  const queueOf =
    deps.queueOf === undefined ? (dispatchConfigured() ? jobsQueueOf : null) : deps.queueOf;
  const [counts] = await db.query<{ failed: number; errors: number }>(COUNTS_SQL, [
    rollout.id,
    wave,
    dayOf(now),
    rollout.errorThreshold,
  ]);
  const found = new Set<GateReason>();
  if (Number(counts?.failed ?? 0) > rollout.maxFailures) found.add('wave_failures');
  const unchecked: 'job_failures'[] = [];
  if (queueOf === null) unchecked.push('job_failures');
  else if (await jobFailuresOf(db, rollout.id, wave, queueOf)) found.add('job_failures');
  if (Number(counts?.errors ?? 0) > 0) found.add('errors');
  const reasons = GATE_REASONS.filter((r) => found.has(r));
  return { due: true, ok: reasons.length === 0, reasons, unchecked };
}
