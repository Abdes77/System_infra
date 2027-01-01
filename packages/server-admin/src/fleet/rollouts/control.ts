// Staff control of a rollout (track T11E, docs/design/part-11.md 2.23 "Stop and undo", Q11.60,
// autobuild/steps/T11E-contract.md sections 2 and 4): start, pause, resume and cancel. Each is one
// `update … where id = $1 and state = <from> returning`, so of two calls at once one wins and the
// other answers the conflict of the state machine (`not_ready`, `not_running`, `not_paused`,
// `not_open`); an unknown rollout is `RolloutNotFoundError`. The staff id that starts or resumes a
// rollout is `cursor.actor`, the actor the tick applies as. A pause or a cancel takes effect before
// the tick's next batch (the tick re-reads the rollout before each); a batch in flight finishes.
// Resuming a rollout the gate paused overrides that wave's gate (`overriddenBy`) and goes on to the
// next wave with targets. Rollback (T11ES02b): `rollbackRollout` undoes applied targets under the
// rollout's lease, each with the shared `rollbackUpgrade`.
import { ConfigConflictError } from '@erp/config';
import { type Actor, authDb, type SqlRunner, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  rollbackUpgrade,
  type TenantOpener,
  UpgradeRollbackIssuesError,
} from '../../config/upgrade.ts';
import type { RoleConditionNotice } from '../../config/upgrade-check.ts';
import { mapLimit } from '../health.ts';
import {
  OPEN_ROLLOUT_STATES,
  ROLLOUT_COLUMNS,
  ROLLOUT_CONCURRENCY,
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
import { releaseRollout } from './tick.ts';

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
 * `staff`. Else `not_running`.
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
      where id = $1::uuid and state = 'running'
      returning ${ROLLOUT_COLUMNS}`,
    [rolloutId, given === '' ? STAFF_PAUSE_REASON : given],
    'not_running',
  );
}

/**
 * Pauses, on the caller's transaction, every running rollout that still has a customer to upgrade in the name
 * of one of `staffIds`, who were disabled or lost the right; answers their ids. The tick asks too, before each batch.
 */
export async function pauseRolloutsOf(
  tx: SqlRunner,
  staffIds: readonly string[],
): Promise<string[]> {
  if (staffIds.length === 0) return [];
  const rows = await tx.query<{ id: string }>(
    `update platform.rollouts r set state = 'paused', pause_reason = $2::text
      where r.state = 'running' and coalesce(r.cursor ->> 'actor', r.created_by::text) = any($1::text[])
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
 * Else `not_open`.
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
      where id = $1::uuid and state = any($3::text[])
      returning ${ROLLOUT_COLUMNS}`,
    [rolloutId, (opts.now ?? new Date()).toISOString(), [...OPEN_ROLLOUT_STATES]],
    'not_open',
  );
}

// ---- rollback (contract section 4, T11ES02b) ----

/** At most this many targets are rolled back per call; `left` counts the rest. */
export const ROLLBACK_MAX = 100;
/** How long a rollback holds the rollout's lease. */
export const ROLLBACK_LEASE_SECONDS = 120;

/** Which applied targets a rollback takes; none given means all of them. */
export interface RollbackRolloutOptions {
  wave?: number;
  tenantIds?: readonly string[];
  /** Default `ROLLBACK_MAX`; tests only. */
  max?: number;
  /**
   * Opens each tenant's database (`rollbackUpgrade`): `rollouts.rollback` passes `staffTenantDb`,
   * so a tenant whose own log row cannot be written is refused, unread and unchanged.
   */
  open?: TenantOpener;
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

/**
 * Rolls back the `applied` targets of a rollout that match `{ wave?, tenantIds? }`: each tenant
 * whose newest configuration version is still the one the rollout wrote (`config_version`) gets
 * back its previous version through `rollbackUpgrade`, and the target becomes `rolled_back`; a
 * refusal (`not_upgraded`, `not_provisioned`, `workflow_issues`, a known code or `ERROR`) is listed
 * and changes nothing. The rollout's lease is claimed in one statement before anything is written
 * and released at the end, also after a throw, so two rollbacks at once never roll one tenant back
 * twice. `running` → `rollout_running`; a held lease → `rollout_busy`; `planning`, `ready`, `empty`
 * → nothing to roll back. The rollout's own state does not change.
 */
export async function rollbackRollout(
  rolloutId: string,
  actor: Actor,
  opts: RollbackRolloutOptions = {},
): Promise<RollbackRolloutResult> {
  checkId(rolloutId);
  staffOf(actor);
  checkFilter(opts);
  const db = authDb('admin');
  const holder = newId();
  const [claimed] = await db.query<{ id: string }>(
    `update platform.rollouts
        set lease_until = now() + interval '${ROLLBACK_LEASE_SECONDS} seconds',
            cursor = jsonb_set(cursor, '{holder}', to_jsonb($2::text))
      where id = $1::uuid and state in ('paused', 'done', 'cancelled')
        and (lease_until is null or lease_until < now())
      returning id::text as id`,
    [rolloutId, holder],
  );
  if (!claimed) {
    const [row] = await db.query<{ state: string; held: boolean }>(
      `select state, (lease_until is not null and lease_until >= now()) as held
         from platform.rollouts where id = $1::uuid`,
      [rolloutId],
    );
    if (!row) throw new RolloutNotFoundError(rolloutId);
    if (row.state === 'running') throw rolloutConflict('rollout_running');
    if (['paused', 'done', 'cancelled'].includes(row.state)) throw rolloutConflict('rollout_busy');
    return { rolledBack: 0, refused: [], left: 0 };
  }
  try {
    const max = opts.max ?? ROLLBACK_MAX;
    const filter = [rolloutId, opts.wave ?? null, opts.tenantIds ? [...opts.tenantIds] : null];
    const where = `rollout_id = $1::uuid and state = 'applied'
        and ($2::int is null or wave = $2::int)
        and ($3::uuid[] is null or tenant_id = any($3::uuid[]))`;
    const [counted] = await db.query<{ n: string | number }>(
      `select count(*) as n from platform.rollout_targets where ${where}`,
      filter,
    );
    const targets = await db.query<{ tenant_id: string; config_version: number | null }>(
      `select tenant_id::text as tenant_id, config_version from platform.rollout_targets
        where ${where} order by tenant_id limit $4::int`,
      [...filter, max],
    );
    const outcomes = await mapLimit(targets, ROLLOUT_CONCURRENCY, async (target) => {
      const tenantId = target.tenant_id;
      if (target.config_version === null) return { tenantId, code: 'not_upgraded' };
      let notices: RoleConditionNotice[];
      try {
        ({ notices = [] } = await rollbackUpgrade(tenantId, actor, {
          expectVersion: Number(target.config_version),
          ...(opts.open ? { open: opts.open } : {}),
        }));
      } catch (error) {
        return { tenantId, code: refusalCode(error) };
      }
      await db.query(
        `update platform.rollout_targets set state = 'rolled_back',
               summary = ${summaryWithNotices('$3')}
          where rollout_id = $1::uuid and tenant_id = $2::uuid and state = 'applied'`,
        [rolloutId, tenantId, JSON.stringify(storedNotices(notices))],
      );
      return { tenantId, notices };
    });
    const refused = outcomes.filter((o): o is RollbackRefusal => 'code' in o);
    const told = outcomes.flatMap((o) => ('code' in o || o.notices.length === 0 ? [] : [o]));
    return {
      rolledBack: outcomes.length - refused.length,
      refused,
      left: Math.max(0, Number(counted?.n ?? 0) - targets.length),
      ...(told.length > 0 ? { notices: told } : {}),
    };
  } finally {
    await releaseRollout(rolloutId, holder);
  }
}
