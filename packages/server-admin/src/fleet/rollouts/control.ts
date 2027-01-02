// Staff control of a rollout (track T11E, docs/design/part-11.md 2.23 "Stop and undo", Q11.60,
// autobuild/steps/T11E-contract.md sections 2 and 4): start, pause, resume and cancel. Each is one
// `update … where id = $1 and state = <from> returning`, so of two calls at once one wins and the
// other answers the conflict of the state machine (`not_ready`, `not_running`, `not_paused`,
// `not_open`); an unknown rollout is `RolloutNotFoundError`. The staff id that starts or resumes a
// rollout is `cursor.actor`, the actor the tick applies as. A pause or a cancel takes effect before
// the tick's next batch (the tick re-reads the rollout before each); a batch in flight finishes.
// Resuming a rollout the gate paused overrides that wave's gate (`overriddenBy`) and goes on to the
// next wave with targets. A one-off rollout (`one-off.ts`) is neither paused nor cancelled: it ends by itself
// within minutes. Rollback (T11ES02b, T12HS10): `rollbackRollout` has a staff task for each applied target, and
// `rollbackTarget` is the work of one, with the shared `rollbackUpgrade`.
import { ConfigConflictError } from '@erp/config';
import { type Actor, authDb, type SqlRunner, ValidationError } from '@erp/db';
import { rollbackUpgrade, UpgradeRollbackIssuesError, withNotices } from '../../config/upgrade.ts';
import type { RoleConditionNotice } from '../../config/upgrade-check.ts';
import { DELETION_BEGUN } from '../../lifecycle/operations.ts';
import type { AdminContext } from '../../procedures/base.ts';
import { conflict } from '../../staff-tasks/access-log.ts';
import { contractError } from '../../staff-tasks/errors.ts';
import { runStaffTasksOf, type StaffTaskAsk } from '../../staff-tasks/request.ts';
import { endOverdueTasks, tenantsMadeWith } from '../../staff-tasks/store.ts';
import {
  OPEN_ROLLOUT_STATES,
  ROLLOUT_COLUMNS,
  ROLLOUT_SELECTOR_MAX,
  type Rollout,
  type RolloutConflictReason,
  RolloutNotFoundError,
  rolloutConflict,
  rolloutOf,
  STARTER_GONE,
  storedNotices,
  summaryWithNotices,
} from './plan.ts';

/** Why a task about a tenant that is gone was refused. */
export const TENANT_GONE = 'tenant_gone';

/** The most of a staff member's pause reason that is kept. */
export const ROLLOUT_PAUSE_REASON_MAX = 200;
/** The pause reason when staff give none. */
export const STAFF_PAUSE_REASON = 'staff';

export interface RolloutControlOptions {
  /** The time `started_at` and `finished_at` record; default `new Date()`. */
  now?: Date;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The staff id of `actor`; a call without one is refused, writing nothing. */
function staffOf(actor: Actor): string {
  if (typeof actor?.staffId !== 'string' || !UUID.test(actor.staffId)) {
    throw new ValidationError([{ path: 'actor', code: 'invalid_shape' }]);
  }
  return actor.staffId;
}

function checkId(rolloutId: string): void {
  if (typeof rolloutId !== 'string' || !UUID.test(rolloutId)) {
    throw new RolloutNotFoundError(String(rolloutId));
  }
}

/**
 * Runs the one-statement transition; when it changed nothing, the rollout is read once more to
 * tell an unknown id (not found) from a wrong state (`conflict`).
 */
async function transition(
  rolloutId: string,
  sql: string,
  params: unknown[],
  conflict: RolloutConflictReason,
): Promise<Rollout> {
  const db = authDb('admin');
  const [row] = await db.query<Record<string, unknown>>(sql, params);
  if (row) return rolloutOf(row);
  const found = await db.query('select 1 from platform.rollouts where id = $1::uuid', [rolloutId]);
  if (found.length === 0) throw new RolloutNotFoundError(rolloutId);
  throw rolloutConflict(conflict);
}

/**
 * `ready` → `running`: `started_at`, `current_wave` the lowest wave with a planned target,
 * `cursor.actor` the staff id. Else `not_ready`.
 */
export async function startRollout(
  rolloutId: string,
  actor: Actor,
  opts: RolloutControlOptions = {},
): Promise<Rollout> {
  checkId(rolloutId);
  const staffId = staffOf(actor);
  return transition(
    rolloutId,
    `update platform.rollouts r
        set state = 'running', started_at = $3::timestamptz, pause_reason = null,
            current_wave = (select min(t.wave) from platform.rollout_targets t
                             where t.rollout_id = r.id and t.state = 'planned'),
            cursor = jsonb_set(r.cursor, '{actor}', to_jsonb($2::text))
      where r.id = $1::uuid and r.state = 'ready'
      returning ${ROLLOUT_COLUMNS}`,
    [rolloutId, staffId, (opts.now ?? new Date()).toISOString()],
    'not_ready',
  );
}

/**
 * `running` → `paused` with `pause_reason` the staff's reason (trimmed, cut to 200 characters) or
 * `staff`. Else `not_running`, as for a one-off.
 */
export async function pauseRollout(
  rolloutId: string,
  actor: Actor,
  reason?: string | null,
): Promise<Rollout> {
  checkId(rolloutId);
  staffOf(actor);
  // The server's own word: staff would say of somebody that they are gone who is not.
  if (typeof reason === 'string' && reason.trim() === STARTER_GONE) {
    throw new ValidationError([{ path: 'reason', code: 'not_allowed' }]);
  }
  const given = typeof reason === 'string' ? reason.trim().slice(0, ROLLOUT_PAUSE_REASON_MAX) : '';
  return transition(
    rolloutId,
    `update platform.rollouts
        set state = 'paused', pause_reason = $2::text
      where id = $1::uuid and state = 'running' and not one_off
      returning ${ROLLOUT_COLUMNS}`,
    [rolloutId, given === '' ? STAFF_PAUSE_REASON : given],
    'not_running',
  );
}

/**
 * Pauses, on the caller's transaction, every running rollout that still has a customer to upgrade in the name
 * of one of `staffIds`, who were disabled or lost the right; answers their ids. The tick asks too, before each batch.
 * A one-off is left running: its targets end `forbidden`.
 */
export async function pauseRolloutsOf(
  tx: SqlRunner,
  staffIds: readonly string[],
): Promise<string[]> {
  if (staffIds.length === 0) return [];
  const rows = await tx.query<{ id: string }>(
    `update platform.rollouts r set state = 'paused', pause_reason = $2::text
      where r.state = 'running' and not r.one_off and coalesce(r.cursor ->> 'actor', r.created_by::text) = any($1::text[])
        and exists (select 1 from platform.rollout_targets t
                     where t.rollout_id = r.id and t.state = 'planned')
      returning r.id::text as id`,
    [staffIds.map((id) => id.toLowerCase()), STARTER_GONE],
  );
  return rows.map((r) => r.id).sort();
}

/**
 * `paused` → `running`: `pause_reason` null, `cursor.actor` the staff id. When the gate of the
 * current wave paused it (`cursor.waves[n].gate.ok` false, not yet overridden), that gate gets
 * `overriddenBy` and the rollout goes on to the next wave with targets (`wave_done_at` cleared);
 * with no wave after it the wave stays and the tick finishes the rollout without gating it again.
 * Else `not_paused`.
 */
export async function resumeRollout(rolloutId: string, actor: Actor): Promise<Rollout> {
  checkId(rolloutId);
  const staffId = staffOf(actor);
  return transition(
    rolloutId,
    `with g as (
       select r.id as g_id,
              coalesce((r.cursor #>> array['waves', r.current_wave::text, 'gate', 'ok']) = 'false'
                       and (r.cursor #> array['waves', r.current_wave::text, 'gate', 'overriddenBy'])
                           is null, false) as gated,
              (select min(t.wave) from platform.rollout_targets t
                where t.rollout_id = r.id and t.wave > r.current_wave
                  and t.state in ('planned', 'applying')) as next_wave
         from platform.rollouts r
        where r.id = $1::uuid and r.state = 'paused'
     )
     update platform.rollouts r
        set state = 'running', pause_reason = null,
            cursor = case when g.gated
                          then jsonb_set(jsonb_set(r.cursor, '{actor}', to_jsonb($2::text)),
                                         array['waves', r.current_wave::text, 'gate', 'overriddenBy'],
                                         to_jsonb($2::text))
                          else jsonb_set(r.cursor, '{actor}', to_jsonb($2::text)) end,
            current_wave = case when g.gated then coalesce(g.next_wave, r.current_wave)
                                else r.current_wave end,
            wave_done_at = case when g.gated and g.next_wave is not null then null
                                else r.wave_done_at end
       from g
      where r.id = g.g_id and r.state = 'paused'
      returning ${ROLLOUT_COLUMNS}`,
    [rolloutId, staffId],
    'not_paused',
  );
}

/**
 * Any open state (`planning`, `ready`, `running`, `paused`) → `cancelled` with `finished_at`;
 * `planned` targets stay `planned` as history, and `applying` ones are rechecked by the tick.
 * Else `not_open`, as for a one-off.
 */
export async function cancelRollout(
  rolloutId: string,
  actor: Actor,
  opts: RolloutControlOptions = {},
): Promise<Rollout> {
  checkId(rolloutId);
  staffOf(actor);
  return transition(
    rolloutId,
    `update platform.rollouts
        set state = 'cancelled', finished_at = $2::timestamptz
      where id = $1::uuid and state = any($3::text[]) and not one_off
      returning ${ROLLOUT_COLUMNS}`,
    [rolloutId, (opts.now ?? new Date()).toISOString(), [...OPEN_ROLLOUT_STATES]],
    'not_open',
  );
}

// ---- rollback (contract section 4, T11ES02b) ----

/** At most this many targets are rolled back per call; `left` counts the rest. */
export const ROLLBACK_MAX = 100;
/** The staff task that rolls one tenant back (`../../staff-tasks/kinds/upgrades.ts`). */
export const ROLLBACK_KIND = 'rollouts.rollback';

/** Which applied targets a rollback takes; none given means all of them. */
export interface RollbackRolloutOptions {
  wave?: number;
  tenantIds?: readonly string[];
  /** Default `ROLLBACK_MAX`; tests only. */
  max?: number;
}

/** A target a rollback refused; the target is unchanged. */
export interface RollbackRefusal {
  tenantId: string;
  code: string;
}

/** What a rollback says of a tenant it rolled back (`roleConditionNotices`, TUI04S01e). */
export interface RollbackNotice {
  tenantId: string;
  notices: RoleConditionNotice[];
}

export interface RollbackRolloutResult {
  rolledBack: number;
  refused: RollbackRefusal[];
  /** Applied targets matching the filter that this call did not take (more than the maximum). */
  left: number;
  /** Only when a tenant has some; each stands on its target too, there without names. */
  notices?: RollbackNotice[];
}

/** The codes a refusal names as they are; anything else is `ERROR`. */
const ROLLBACK_KNOWN_CODES = new Set([
  'VALIDATION',
  'CONFLICT',
  'CONFIG_FORMAT',
  'TENANT_NOT_FOUND',
]);

/** The code of a tenant's refused rollback. */
function refusalCode(error: unknown): string {
  if (error instanceof ConfigConflictError) return String(error.reason);
  if (error instanceof UpgradeRollbackIssuesError) return 'workflow_issues';
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && ROLLBACK_KNOWN_CODES.has(code) ? code : 'ERROR';
}

function checkFilter(opts: RollbackRolloutOptions): void {
  if (opts.wave !== undefined && (!Number.isInteger(opts.wave) || opts.wave < 1)) {
    throw new ValidationError([{ path: 'wave', code: 'invalid_shape' }]);
  }
  const ids = opts.tenantIds;
  if (
    ids !== undefined &&
    (!Array.isArray(ids) ||
      ids.length === 0 ||
      ids.length > ROLLOUT_SELECTOR_MAX ||
      ids.some((t) => typeof t !== 'string' || !UUID.test(t)))
  ) {
    throw new ValidationError([{ path: 'tenantIds', code: 'invalid_shape' }]);
  }
  if (opts.max !== undefined && (!Number.isInteger(opts.max) || opts.max < 1)) {
    throw new ValidationError([{ path: 'max', code: 'out_of_range' }]);
  }
}

/** The input of a rollback's task, and, with every tenant the call named, what its tasks are compared by. */
export interface RollbackInput {
  rolloutId: string;
  /** The one tenant of the task. */
  tenantIds: string[];
}

/** The applied targets of `$1` that match the wave `$2` and the tenants `$3` (null: any). */
const MATCHING = `rollout_id = $1::uuid and state = 'applied'
        and ($2::int is null or wave = $2::int)
        and ($3::uuid[] is null or tenant_id = any($3::uuid[]))`;

const filterOf = (rolloutId: string, opts: RollbackRolloutOptions): unknown[] => [
  rolloutId,
  opts.wave ?? null,
  opts.tenantIds ? [...opts.tenantIds] : null,
];

/**
 * The targets a rollback takes now, by tenant id, and how many more there are. `running` → `rollout_running`;
 * the tick at work on it, or a task of an earlier call that is open → `rollout_busy`; `planning`, `ready`,
 * `empty` → nothing to roll back. In a transaction, with `lock`, a second call waits here until the tasks of
 * the first are there to see: each statement sees what was committed when it begins.
 */
async function rollbackTargets(
  db: SqlRunner,
  rolloutId: string,
  opts: RollbackRolloutOptions,
  lock = false,
): Promise<{ tenantIds: string[]; left: number }> {
  if (lock) {
    await db.query('select 1 from platform.rollouts where id = $1::uuid for update', [rolloutId]);
  }
  const [row] = await db.query<{ state: string; busy: boolean }>(
    `select r.state,
            (coalesce(r.lease_until >= now(), false)
             or exists (select 1 from platform.staff_tenant_tasks t
                         where t.kind = $2 and t.state in ('queued', 'running')
                           and t.input::jsonb ->> 'rolloutId' = r.id::text)) as busy
       from platform.rollouts r where r.id = $1::uuid`,
    [rolloutId, ROLLBACK_KIND],
  );
  if (!row) throw new RolloutNotFoundError(rolloutId);
  if (row.state === 'running') throw rolloutConflict('rollout_running');
  if (!['paused', 'done', 'cancelled'].includes(row.state)) return { tenantIds: [], left: 0 };
  if (row.busy) throw rolloutConflict('rollout_busy');
  const filter = filterOf(rolloutId, opts);
  const [counted] = await db.query<{ n: string | number }>(
    `select count(*) as n from platform.rollout_targets where ${MATCHING}`,
    filter,
  );
  const targets = await db.query<{ id: string }>(
    `select tenant_id::text as id from platform.rollout_targets
      where ${MATCHING} order by tenant_id limit $4::int`,
    [...filter, opts.max ?? ROLLBACK_MAX],
  );
  return {
    tenantIds: targets.map(({ id }) => id),
    left: Math.max(0, Number(counted?.n ?? 0) - targets.length),
  };
}

/** The code of a tenant whose task ended without a rollback. */
function codeOfEnd(error: unknown): string {
  const { code, data } = (error ?? {}) as { code?: unknown; data?: { reason?: unknown } };
  const reason = data?.reason;
  // A deletion of the tenant: one word for it, as before the tasks.
  if (reason === 'deletion_running' || reason === DELETION_BEGUN) return 'CONFLICT';
  if (reason === TENANT_GONE) return 'TENANT_NOT_FOUND';
  if (code === 'CONFLICT' && typeof reason === 'string') return reason;
  // What the runner refused: a target that is not applied any more, a staff member who lost the right.
  return code === 'NOT_FOUND' || code === 'FORBIDDEN' ? code : 'ERROR';
}

/**
 * Rolls back the `applied` targets of a rollout that match `{ wave?, tenantIds? }`, a staff task for each tenant,
 * all made in one transaction: each tenant whose newest configuration version is still the one the rollout wrote
 * (`config_version`) gets back its previous version (`rollbackTarget`), and the target becomes `rolled_back`; a
 * refusal (`not_upgraded`, `not_provisioned`, `workflow_issues`, a known code or `ERROR`), and a task that
 * expired or was interrupted, is listed with its code and changes nothing of the target. Two rollbacks at once
 * never take one tenant twice: the second is `rollout_busy` (`rollbackTargets`) and makes no task. The
 * rollout's own state does not change. Not done in 8 seconds: `task_pending`; the same call with the header then
 * waits for the tasks of the first, and never picks targets anew.
 */
export async function rollbackRollout(
  context: AdminContext,
  rolloutId: string,
  opts: RollbackRolloutOptions = {},
): Promise<RollbackRolloutResult> {
  checkId(rolloutId);
  checkFilter(opts);
  const id = rolloutId.toLowerCase();
  const { staffTask } = context;
  const asked = {
    rolloutId: id,
    wave: opts.wave ?? null,
    tenantIds: opts.tenantIds?.map((tenantId) => tenantId.toLowerCase()) ?? null,
  };
  const asksOf = (tenantIds: readonly string[]): StaffTaskAsk[] =>
    tenantIds.map((tenantId) => ({
      tenantId,
      input: { rolloutId: id, tenantIds: [tenantId] } satisfies RollbackInput,
      asked,
    }));
  let taken: { tenantIds: string[]; left: number };
  if (staffTask === undefined) {
    // A task whose runner died, or that nobody began in time, holds up no later call.
    await endOverdueTasks([ROLLBACK_KIND]);
    taken = await rollbackTargets(authDb('admin'), id, opts);
  } else {
    const staffId = context.staff.staffId;
    const tenantIds = UUID.test(staffTask)
      ? await tenantsMadeWith(staffTask, ROLLBACK_KIND, staffId)
      : [];
    if (tenantIds.length === 0) throw contractError('NOT_FOUND');
    const [rest] = await authDb('admin').query<{ n: string | number }>(
      `select count(*) as n from platform.rollout_targets
        where ${MATCHING} and not tenant_id = any($4::uuid[])`,
      [...filterOf(id, opts), tenantIds],
    );
    taken = { tenantIds, left: Number(rest?.n ?? 0) };
  }
  const ends = await runStaffTasksOf<{ notices?: RoleConditionNotice[] }>(
    context,
    ROLLBACK_KIND,
    asksOf(taken.tenantIds),
    {
      each: true,
      inTurn: async (tx) => {
        taken = await rollbackTargets(tx, id, opts, true);
        return asksOf(taken.tenantIds);
      },
    },
  );
  const refused: RollbackRefusal[] = [];
  const told: RollbackNotice[] = [];
  for (const [i, end] of ends.entries()) {
    const tenantId = taken.tenantIds[i] as string;
    if (!end.ok) refused.push({ tenantId, code: codeOfEnd(end.error) });
    else if (end.output.notices) told.push({ tenantId, notices: end.output.notices });
  }
  return {
    rolledBack: ends.length - refused.length,
    refused,
    left: taken.left,
    ...(told.length > 0 ? { notices: told } : {}),
  };
}

/**
 * The work of a rollback's task in its one tenant: `rollbackUpgrade` to the version before the one the rollout
 * wrote, then the mark on the target, with the notices of the way back (without names). A target of the rollout
 * that is not this tenant's, or not `applied` any more, is not found, and nothing is opened. A refusal is a
 * `CONFLICT` with its code; what nobody foresaw is thrown as it is, for the runner to report.
 */
export async function rollbackTarget(
  rolloutId: string,
  tenantId: string,
  actor: Actor,
): Promise<{ notices?: RoleConditionNotice[] }> {
  const db = authDb('admin');
  const [target] = await db.query<{ version: number | null }>(
    `select config_version as version from platform.rollout_targets
      where rollout_id = $1::uuid and tenant_id = $2::uuid and state = 'applied'`,
    [rolloutId, tenantId],
  );
  if (!target) throw contractError('NOT_FOUND');
  if (target.version === null) throw conflict('not_upgraded');
  let notices: RoleConditionNotice[];
  try {
    ({ notices = [] } = await rollbackUpgrade(tenantId, actor, {
      expectVersion: Number(target.version),
    }));
  } catch (error) {
    const code = refusalCode(error);
    throw code === 'ERROR' ? error : conflict(code);
  }
  await db.query(
    `update platform.rollout_targets set state = 'rolled_back',
            summary = ${summaryWithNotices('$3')}
      where rollout_id = $1::uuid and tenant_id = $2::uuid and state = 'applied'`,
    [rolloutId, tenantId, JSON.stringify(storedNotices(notices))],
  );
  return withNotices(notices);
}
