// Applying a rollout wave by wave (track T11E, docs/design/part-11.md 2.23, Q11.58,
// autobuild/steps/T11E-contract.md section 4): the units the rollout tick runs, under the rollout's
// lease, for a `running` rollout and for a `paused` or `cancelled` one that still has `applying`
// targets (the recheck only). The one-off rollouts of `upgrades.apply` have a unit of their own
// (`one-off.ts`), which uses the targets, the marks and the recheck of this file.
//
// Nothing is written in the name of somebody who may not do it any more: before each batch the person the
// rollout runs for (`cursor.actor`) is looked up, and one who is no longer staff, or has lost
// `upgrades.run`, pauses it (`STARTER_GONE`) with an alert. Whoever resumes it is that person then.
//
// A running rollout, while time is left: first the **recheck** of every `applying` target a cut-off
// tick or a dead process left; then batches: re-read the rollout (still `running` and held, else
// stop: a pause or cancel takes effect before the next batch, a batch in flight finishes), mark up
// to ROLLOUT_CONCURRENCY `planned` targets of `current_wave` `applying` in one statement, and apply
// each with `applyUpgrade([tenantId], target, actor)` (configuration §10.7, unchanged, one tenant
// per call), four at a time with the fleet's `mapLimit`. An outcome that is not `ok` is rechecked
// before the target is `failed`, so a tenant another writer already upgraded counts once. When the
// wave has no `planned` or `applying` target left, its end is recorded (`wave_done_at`,
// `cursor.waves[n].doneAt`), and once `gateOf` is due its result is stored in
// `cursor.waves[n].gate`: no reason → the next wave with targets, or `done` after the last; a
// reason → `paused` with the first reason and `raiseAlert(ROLLOUT_PAUSED_RULE, …)`.
//
// Applying at most once: the lease keeps a second tick away; every write of a target checks that
// this tick's holder still holds the rollout (a holder that lost its lease writes nothing); the
// recheck counts an upgrade already written; and `commitVersion` refuses a stale
// `expectedVersion`, so two writers never both upgrade a tenant.
//
// The targets of a database this process does not reach (T12H) are neither claimed nor rechecked: they
// keep their state, and the wave waits for them, while its other targets are applied.
import { getPublished, listVersions } from '@erp/config/server';
import { type Actor, authDb, getTenantDb, type SqlRunner, TenantReachOffError } from '@erp/db';
import { storableJson } from '../../audit.ts';
import { editorRights } from '../../auth/index.ts';
import { applyUpgrade, KNOWN_CODES, type UpgradeOutcome } from '../../config/upgrade.ts';
import type { RoleConditionNotice } from '../../config/upgrade-check.ts';
import { raiseAlert } from '../alerts.ts';
import { mapLimit } from '../health.ts';
import { dayOf } from '../tick.ts';
import { type LeftOut, type ReachOf, unreachedOf } from '../unreached.ts';
import { pausedCondition, ROLLOUT_PAUSED_RULE } from './alert.ts';
import { type GateDeps, type GateResult, gateOf } from './gate.ts';
import {
  type GateReason,
  ROLLOUT_COLUMNS,
  ROLLOUT_CONCURRENCY,
  type Rollout,
  type RolloutCursor,
  type RolloutState,
  rolloutOf,
  STARTER_GONE,
  storedNotices,
  summaryWithNotices,
  type TargetState,
} from './plan.ts';

/** The most of an outcome's message a `failed` target keeps; none of an error without a known code. */
export const ROLLOUT_ERROR_MESSAGE_MAX = 500;

/** Seams of the units (`RolloutTickOptions.deps`); the product passes none. */
export interface WaveDeps {
  /** Default `applyUpgrade`; tests only. */
  apply?: typeof applyUpgrade;
  /** The gate's queue opener (`GateDeps.queueOf`). */
  queueOf?: GateDeps['queueOf'];
  /** As which role this process opens a tenant database; default `tenantReach`. */
  reachOf?: ReachOf;
}

/** What the units see of the tick. */
export interface WaveContext {
  now: Date;
  /** This tick's lease holder. */
  holder: string;
  /** Milliseconds of the budget still free. */
  left(): number;
  /** No apply batch starts with less than this left (ROLLOUT_MIN_LEFT_MS). */
  minLeftMs: number;
  deps: WaveDeps;
  /** Told each tenant database whose targets were left out because this process does not reach it. */
  leftOut?: LeftOut;
  /** The databases that gave no answer in this tick: a one-off leaves them alone for the rest of it. */
  silent?: Set<string>;
}

/** What the units add to the tick's report of the rollout. */
export interface WaveReport {
  applied: number;
  failed: number;
  gate?: 'ok' | GateReason;
  stoppedForBudget: boolean;
}

const db = (): SqlRunner => authDb('admin');
const ISO = `'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'`;
const json = (value: unknown): unknown => (typeof value === 'string' ? JSON.parse(value) : value);

/** The holder condition every write of a unit carries. */
export const HELD = `exists (select 1 from platform.rollouts h
                       where h.id = $1::uuid and h.cursor ->> 'holder' = $2::text)`;

/**
 * `cursor` with `patch` merged into `cursor.waves[<wave>]` (the `waves` object made when missing);
 * `wave` and `patch` are the SQL of a wave number and of a jsonb object.
 */
const withWave = (cursor: string, wave: string, patch: string): string =>
  `jsonb_set(${cursor} || jsonb_build_object('waves', coalesce(${cursor} -> 'waves', '{}'::jsonb)),
             array['waves', (${wave})::text],
             coalesce(${cursor} #> array['waves', (${wave})::text], '{}'::jsonb) || ${patch})`;

/** A rollout with its cursor, as the units read it. */
export interface Current {
  rollout: Rollout;
  cursor: RolloutCursor;
}

export const currentOf = (row: Record<string, unknown>): Current => ({
  rollout: rolloutOf(row),
  cursor: (json(row.cursor) ?? {}) as RolloutCursor,
});

async function readRollout(rolloutId: string): Promise<Current | null> {
  const [row] = await db().query<Record<string, unknown>>(
    `select ${ROLLOUT_COLUMNS}, cursor from platform.rollouts where id = $1::uuid`,
    [rolloutId],
  );
  return row ? currentOf(row) : null;
}

// ---- the targets ----

/** A target being applied or rechecked. */
export interface Target {
  tenantId: string;
  /** ISO; when it was planned (an upgrade before it does not count). */
  plannedAt: string | null;
}

export const TARGET_COLUMNS = `t.tenant_id::text as tenant_id,
  to_char(t.planned_at at time zone 'UTC', ${ISO}) as planned_at`;

export const targetOf = (r: Record<string, unknown>): Target => ({
  tenantId: String(r.tenant_id),
  plannedAt: r.planned_at == null ? null : String(r.planned_at),
});

const byTenant = (a: Target, b: Target): number =>
  a.tenantId < b.tenantId ? -1 : a.tenantId > b.tenantId ? 1 : 0;

/**
 * `applied` with its configuration version, `applied_at` and `errors_at_apply` (the tenant's
 * `api_errors` of the day of `now`, 0 without a row); only an `applying` target, only while held.
 */
const MARK_APPLIED_SQL = `
update platform.rollout_targets t
   set state = 'applied', config_version = $4::int, applied_at = $5::timestamptz,
       errors_at_apply = coalesce((select sum(u.value) from platform.usage_daily u
                                    where u.tenant_id = t.tenant_id and u.metric = 'api_errors'
                                      and u.day = $6::date), 0)::bigint,
       error_code = null, error_message = null, summary = ${summaryWithNotices('$7')},
       outcome = $8::text::jsonb
 where t.rollout_id = $1::uuid and t.tenant_id = $3::uuid and t.state = 'applying' and ${HELD}
returning 1`;

const MARK_FAILED_SQL = `
update platform.rollout_targets t
   set state = 'failed', error_code = $4::text, error_message = $5::text, outcome = $6::text::jsonb
 where t.rollout_id = $1::uuid and t.tenant_id = $3::uuid and t.state = any($7::text[]) and ${HELD}
returning 1`;

const BACK_TO_PLANNED_SQL = `
update platform.rollout_targets t set state = 'planned'
 where t.rollout_id = $1::uuid and t.tenant_id = $3::uuid and t.state = 'applying' and ${HELD}
returning 1`;

/** Whether the target `t` belongs to none of the databases `$n` (lower-case ids). */
const notIn = (t: string, n: number): string => `not exists (
  select 1 from platform.tenants own
   where own.id = ${t}.tenant_id and lower(own.database_id) = any($${n}::text[]))`;

const APPLYING_SQL = `
select ${TARGET_COLUMNS} from platform.rollout_targets t
 where t.rollout_id = $1::uuid and t.state = 'applying' and ${notIn('t', 2)}
 order by t.tenant_id`;

/** The databases of the targets a unit may open: those `applying`, and those of the current wave. */
const DATABASES_SQL = `
select distinct lower(own.database_id) as id
  from platform.rollouts r
  join platform.rollout_targets t on t.rollout_id = r.id
  join platform.tenants own on own.id = t.tenant_id
 where r.id = $1::uuid
   and (t.state = 'applying'
        or (t.state = 'planned' and r.state = 'running' and t.wave = r.current_wave))`;

/**
 * The databases of the rollout's open targets that this process does not reach, told to the tick:
 * their targets are neither rechecked nor claimed, so they keep their state and their wave waits.
 */
async function leftOutOf(rolloutId: string, ctx: WaveContext): Promise<string[]> {
  const rows = await db().query<{ id: string }>(DATABASES_SQL, [rolloutId]);
  const off = await unreachedOf(
    rows.map((r) => r.id),
    ctx.deps.reachOf,
  );
  for (const databaseId of off) ctx.leftOut?.(databaseId);
  return off;
}

/**
 * The next batch: up to `$3` `planned` targets of the current wave, by tenant id, marked
 * `applying` in one statement, only while the rollout is `running` and held by `$2`; none of the
 * databases `$4`.
 */
const CLAIM_BATCH_SQL = `
with r as (
  select current_wave from platform.rollouts
   where id = $1::uuid and state = 'running' and cursor ->> 'holder' = $2::text
), pick as (
  select p.tenant_id from platform.rollout_targets p, r
   where p.rollout_id = $1::uuid and p.wave = r.current_wave and p.state = 'planned'
     and ${notIn('p', 4)}
   order by p.tenant_id
   limit $3::int
   for update of p skip locked
)
update platform.rollout_targets t set state = 'applying'
  from pick
 where t.rollout_id = $1::uuid and t.tenant_id = pick.tenant_id and t.state = 'planned'
returning ${TARGET_COLUMNS}`;

/** Where a target is applied to: the rollout's template version. */
export interface Aim {
  rolloutId: string;
  templateId: string;
  targetVersion: number;
}

/**
 * The recheck (contract section 4): the configuration version that already upgraded the tenant
 * to the target, or null. A version of source `upgrade` that pins the template at the target
 * version and was created at or after the target was planned counts (the newest such one); an
 * older one (an upgrade rolled back before planning) does not. Else the published version counts
 * when its pins name the template at the target version or later; not with `sinceOnly`, where a tenant that
 * was there before it was planned is no upgrade.
 */
export async function upgradeWrittenOf(
  tenantId: string,
  aim: Omit<Aim, 'rolloutId'>,
  plannedAt: string | null,
  sinceOnly = false,
): Promise<number | null> {
  const tenantDb = getTenantDb(tenantId);
  const since = plannedAt === null ? Number.NEGATIVE_INFINITY : Date.parse(plannedAt);
  const versions = await listVersions(tenantDb);
  // Newest first.
  const upgrade = versions.find(
    (v) =>
      v.source === 'upgrade' &&
      Date.parse(v.createdAt) >= since &&
      v.pins.some((p) => p.templateId === aim.templateId && p.version === aim.targetVersion),
  );
  if (upgrade) return upgrade.version;
  if (sinceOnly) return null;
  const published = await getPublished(tenantDb);
  const pinned = published?.pins.some(
    (p) => p.templateId === aim.templateId && p.version >= aim.targetVersion,
  );
  return published && pinned ? published.version : null;
}

/**
 * Marks the target `applied`; true when this holder wrote it. `notices` are those of the upgrade;
 * left out when another writer or a cut-off tick wrote it: the target keeps those it was planned
 * with. `outcome`: what the request of a one-off waits for; a wave keeps none.
 */
export async function markApplied(
  aim: Aim,
  tenantId: string,
  version: number,
  ctx: WaveContext,
  notices?: readonly RoleConditionNotice[],
  outcome?: object,
): Promise<boolean> {
  const rows = await db().query(MARK_APPLIED_SQL, [
    aim.rolloutId,
    ctx.holder,
    tenantId,
    version,
    ctx.now.toISOString(),
    dayOf(ctx.now),
    notices === undefined ? null : JSON.stringify(storedNotices(notices)),
    outcomeJson(outcome),
  ]);
  return rows.length > 0;
}

const outcomeJson = (outcome: object | undefined): string | null =>
  outcome === undefined ? null : storableJson(JSON.stringify(outcome));

/** Marks the target `failed`, from one of the states `from`; true when this holder wrote it. */
export async function markFailed(
  aim: Aim,
  tenantId: string,
  ctx: WaveContext,
  failure: { code: string; message?: string; outcome?: object },
  from: readonly TargetState[] = ['applying'],
): Promise<boolean> {
  const { code, message, outcome } = failure;
  const rows = await db().query(MARK_FAILED_SQL, [
    aim.rolloutId,
    ctx.holder,
    tenantId,
    code,
    // The words of an error nobody foresaw can hold what the customer wrote, and this row outlives them.
    KNOWN_CODES.has(code) ? String(message ?? '').slice(0, ROLLOUT_ERROR_MESSAGE_MAX) : null,
    outcomeJson(outcome),
    [...from],
  ]);
  return rows.length > 0;
}

/**
 * Rechecks every `applying` target of the rollout: an upgrade already written makes it `applied`
 * with that version, else it goes back to `planned`. A tenant whose recheck throws stays
 * `applying` (the next tick rechecks it) and the first such error is thrown after the others. Those of
 * the databases `off` are left as they are.
 */
export async function recheckApplying(
  rollout: Pick<Rollout, 'id' | 'templateId' | 'targetVersion'>,
  ctx: WaveContext,
  report: WaveReport,
  off: readonly string[] = [],
): Promise<void> {
  const aim: Aim = {
    rolloutId: rollout.id,
    templateId: rollout.templateId,
    targetVersion: rollout.targetVersion,
  };
  const targets = (
    await db().query<Record<string, unknown>>(APPLYING_SQL, [rollout.id, [...off]])
  ).map(targetOf);
  const errors = await mapLimit(targets, ROLLOUT_CONCURRENCY, async (target) => {
    try {
      const version = await upgradeWrittenOf(target.tenantId, aim, target.plannedAt);
      if (version !== null) {
        if (await markApplied(aim, target.tenantId, version, ctx)) report.applied++;
      } else {
        await db().query(BACK_TO_PLANNED_SQL, [rollout.id, ctx.holder, target.tenantId]);
      }
      return null;
    } catch (error) {
      // Not reached any more since it was asked: the target stays `applying`.
      if (error instanceof TenantReachOffError) ctx.leftOut?.(error.databaseId);
      return { error };
    }
  });
  const first = errors.find((e) => e !== null);
  if (first) throw first.error;
}

/** One target of a batch: applied, or rechecked and failed; throws when the apply threw. */
async function applyTarget(
  aim: Aim,
  target: Target,
  actor: Actor,
  ctx: WaveContext,
  report: WaveReport,
): Promise<void> {
  const apply = ctx.deps.apply ?? applyUpgrade;
  const [outcome] = (await apply(
    [target.tenantId],
    { templateId: aim.templateId, version: aim.targetVersion },
    actor,
  )) as (UpgradeOutcome | undefined)[];
  if (!outcome) throw new Error('rollout: the upgrade gave no outcome');
  if (outcome.ok) {
    const { version, notices = [] } = outcome;
    if (await markApplied(aim, target.tenantId, version, ctx, notices)) report.applied++;
    return;
  }
  // Not upgraded by this call: another writer may have (a CONFLICT), or nobody did.
  const written = await upgradeWrittenOf(target.tenantId, aim, target.plannedAt);
  if (written !== null) {
    if (await markApplied(aim, target.tenantId, written, ctx)) report.applied++;
    return;
  }
  const { code, message } = outcome;
  if (await markFailed(aim, target.tenantId, ctx, { code, message })) report.failed++;
}

/**
 * Applies one claimed batch, four at a time. A target whose apply throws (not an outcome: the
 * call itself failed, as a cut-off process would) stays `applying` for the recheck of the next
 * tick; the others of the batch finish, then the first error is thrown and the unit ends.
 */
async function applyBatch(
  current: Current,
  targets: Target[],
  ctx: WaveContext,
  report: WaveReport,
): Promise<void> {
  const { rollout } = current;
  const aim: Aim = {
    rolloutId: rollout.id,
    templateId: rollout.templateId,
    targetVersion: rollout.targetVersion,
  };
  const actor: Actor = {
    userId: null,
    staffId: actorOf(current),
    requestId: `rollout:${rollout.id}`,
  };
  const errors = await mapLimit(targets, ROLLOUT_CONCURRENCY, async (target) => {
    try {
      await applyTarget(aim, target, actor, ctx, report);
      return null;
    } catch (error) {
      // Not reached any more since it was asked: the target stays `applying`.
      if (error instanceof TenantReachOffError) ctx.leftOut?.(error.databaseId);
      return { error };
    }
  });
  const first = errors.find((e) => e !== null);
  if (first) throw first.error;
}

// ---- the wave end and the gate ----

/** The wave's end, once it has no `planned` or `applying` target; only while running and held. */
const WAVE_END_SQL = `
update platform.rollouts r
   set wave_done_at = $4::timestamptz,
       cursor = ${withWave('r.cursor', '$3::int', `jsonb_build_object('doneAt', $5::text)`)}
 where r.id = $1::uuid and r.state = 'running' and r.current_wave = $3::int
   and r.wave_done_at is null and r.cursor ->> 'holder' = $2::text
   and not exists (select 1 from platform.rollout_targets t
                    where t.rollout_id = r.id and t.wave = $3::int
                      and t.state in ('planned', 'applying'))
returning ${ROLLOUT_COLUMNS}, cursor`;

/**
 * The gate passed (or was overridden): its result stored (`$5`, a jsonb object merged into the
 * wave's entry), and the rollout goes on to the next wave with targets, or is `done` after the
 * last.
 */
const NEXT_WAVE_SQL = `
with nxt as (
  select min(t.wave) as wave from platform.rollout_targets t
   where t.rollout_id = $1::uuid and t.wave > $3::int and t.state in ('planned', 'applying')
)
update platform.rollouts r
   set cursor = ${withWave('r.cursor', '$3::int', '$5::text::jsonb')},
       current_wave = coalesce((select wave from nxt), r.current_wave),
       wave_done_at = case when (select wave from nxt) is null then r.wave_done_at else null end,
       state = case when (select wave from nxt) is null then 'done' else 'running' end,
       finished_at = case when (select wave from nxt) is null then $4::timestamptz else null end
 where r.id = $1::uuid and r.state = 'running' and r.current_wave = $3::int
   and r.cursor ->> 'holder' = $2::text
returning r.state`;

/** The gate failed: stored, and the rollout `paused` with the first reason. */
const GATE_PAUSE_SQL = `
update platform.rollouts r
   set cursor = ${withWave('r.cursor', '$3::int', '$5::text::jsonb')},
       state = 'paused', pause_reason = $4::text
 where r.id = $1::uuid and r.state = 'running' and r.current_wave = $3::int
   and r.cursor ->> 'holder' = $2::text
returning r.state`;

/** What the wave end came to: go on with the next wave, or end the unit. */
type WaveEnd = 'next' | 'stop';

/**
 * The end of the current wave of a rollout without a `planned` target left in it: records the end
 * once, then gates it when due (see the top of this file). A gate a staff member overrode (a
 * resume after a gate pause whose wave had no wave after it) passes without being evaluated again.
 */
async function endWave(current: Current, ctx: WaveContext, report: WaveReport): Promise<WaveEnd> {
  let { rollout, cursor } = current;
  const wave = rollout.currentWave;
  if (wave === null) return 'stop';
  if (rollout.waveDoneAt === null) {
    const [ended] = await db().query<Record<string, unknown>>(WAVE_END_SQL, [
      rollout.id,
      ctx.holder,
      wave,
      ctx.now.toISOString(),
      ctx.now.toISOString(),
    ]);
    // Not ended: a target is still open, or the rollout moved or was lost meanwhile.
    if (!ended) return 'stop';
    ({ rollout, cursor } = currentOf(ended));
  }
  const stored = cursor.waves?.[String(wave)]?.gate;
  let patch: Record<string, unknown> = {};
  let reasons: GateReason[] = [];
  if (!stored?.overriddenBy) {
    let gate: GateResult;
    try {
      gate = await gateOf(
        rollout,
        wave,
        ctx.now,
        ctx.deps.queueOf !== undefined ? { queueOf: ctx.deps.queueOf } : {},
      );
    } catch (error) {
      // The job failures of a database that is not reached from here: the gate waits for a host that
      // reaches every database of the wave.
      if (!(error instanceof TenantReachOffError)) throw error;
      ctx.leftOut?.(error.databaseId);
      return 'stop';
    }
    if (!gate.due) return 'stop';
    reasons = gate.reasons;
    patch = {
      gate: {
        ok: gate.ok,
        reasons: gate.reasons,
        at: ctx.now.toISOString(),
        ...(gate.unchecked.length > 0 ? { unchecked: gate.unchecked } : {}),
      },
    };
  }
  const reason = reasons[0];
  if (reason === undefined) {
    const [moved] = await db().query<{ state: RolloutState }>(NEXT_WAVE_SQL, [
      rollout.id,
      ctx.holder,
      wave,
      ctx.now.toISOString(),
      JSON.stringify(patch),
    ]);
    if (!moved) return 'stop';
    report.gate = 'ok';
    return moved.state === 'running' ? 'next' : 'stop';
  }
  const [paused] = await db().query(GATE_PAUSE_SQL, [
    rollout.id,
    ctx.holder,
    wave,
    reason,
    JSON.stringify(patch),
  ]);
  if (!paused) return 'stop';
  report.gate = reason;
  await raiseAlert(ROLLOUT_PAUSED_RULE, pausedCondition(rollout.id, reason, wave), {
    now: ctx.now,
  });
  return 'stop';
}

/** Whether a customer is still to be upgraded, in whichever wave. */
const PLANNED_SQL = `
select 1 from platform.rollout_targets where rollout_id = $1::uuid and state = 'planned' limit 1`;

/** Paused because its person may not go on; only while running and held, and for that person. */
const STARTER_PAUSE_SQL = `
update platform.rollouts r set state = 'paused', pause_reason = $4::text
 where r.id = $1::uuid and r.state = 'running' and r.cursor ->> 'holder' = $2::text
   and coalesce(r.cursor ->> 'actor', r.created_by::text) is not distinct from $3::text
returning 1`;

/** The staff id the rollout's upgrades are written in the name of. */
export const actorOf = ({ rollout, cursor }: Current): string | null =>
  cursor.actor ?? rollout.createdBy;

/** Pauses a rollout whose person may not run upgrades (any more); whether it may go on. */
async function starterMayGoOn(current: Current, ctx: WaveContext): Promise<boolean> {
  const { rollout } = current;
  if ((await db().query(PLANNED_SQL, [rollout.id])).length === 0) return true;
  const staffId = actorOf(current);
  // Read anew each time, never from the cache of the gate.
  if (staffId !== null && (await editorRights(db(), staffId))?.includes('upgrades.run'))
    return true;
  const paused = await db().query(STARTER_PAUSE_SQL, [
    rollout.id,
    ctx.holder,
    staffId,
    STARTER_GONE,
  ]);
  if (paused.length > 0) {
    await raiseAlert(
      ROLLOUT_PAUSED_RULE,
      pausedCondition(rollout.id, STARTER_GONE, rollout.currentWave ?? 0),
      { now: ctx.now },
    );
  }
  return false;
}

// ---- the units ----

/**
 * The unit of a `running` rollout (see the top of this file): the recheck, then apply batches and
 * wave ends while at least `ctx.minLeftMs` is left and the rollout stays `running` and held.
 */
export async function applyRunningRollout(
  rolloutId: string,
  ctx: WaveContext,
  report: WaveReport,
): Promise<void> {
  const first = await readRollout(rolloutId);
  if (!first || first.cursor.holder !== ctx.holder) return;
  let off = await leftOutOf(rolloutId, ctx);
  await recheckApplying(first.rollout, ctx, report, off);
  for (;;) {
    if (ctx.left() < ctx.minLeftMs) {
      report.stoppedForBudget = true;
      return;
    }
    // Re-read before each batch: a pause or a cancel takes effect here.
    const current = await readRollout(rolloutId);
    if (current?.rollout.state !== 'running' || current.cursor.holder !== ctx.holder) return;
    if (!(await starterMayGoOn(current, ctx))) return;
    const claimed = (
      await db().query<Record<string, unknown>>(CLAIM_BATCH_SQL, [
        rolloutId,
        ctx.holder,
        ROLLOUT_CONCURRENCY,
        off,
      ])
    )
      .map(targetOf)
      .sort(byTenant);
    if (claimed.length > 0) {
      await applyBatch(current, claimed, ctx, report);
      continue;
    }
    if ((await endWave(current, ctx, report)) === 'stop') return;
    // The next wave may hold tenants of other databases.
    off = await leftOutOf(rolloutId, ctx);
  }
}

/**
 * The unit of a `paused` or `cancelled` rollout that still has `applying` targets: the recheck
 * only; nothing new is applied.
 */
export async function recheckStoppedRollout(
  rolloutId: string,
  ctx: WaveContext,
  report: WaveReport,
): Promise<void> {
  const current = await readRollout(rolloutId);
  if (!current || current.cursor.holder !== ctx.holder) return;
  await recheckApplying(current.rollout, ctx, report, await leftOutOf(rolloutId, ctx));
}
