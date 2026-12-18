// Staff control of a rollout (track T11E, docs/design/part-11.md 2.23 "Stop and undo", Q11.60,
// autobuild/steps/T11E-contract.md sections 2 and 4): start, pause, resume and cancel. Each is one
// `update … where id = $1 and state = <from> returning`, so of two calls at once one wins and the
// other answers the conflict of the state machine (`not_ready`, `not_running`, `not_paused`,
// `not_open`); an unknown rollout is `RolloutNotFoundError`. The staff id that starts or resumes a
// rollout is `cursor.actor`, the actor the tick applies as. A pause or a cancel takes effect before
// the tick's next batch (the tick re-reads the rollout before each); a batch in flight finishes.
// Resuming a rollout the gate paused overrides that wave's gate (`overriddenBy`) and goes on to the
// next wave with targets. Rollback is T11ES02b's.
import { type Actor, authDb, ValidationError } from '@erp/db';
import {
  OPEN_ROLLOUT_STATES,
  ROLLOUT_COLUMNS,
  type Rollout,
  type RolloutConflictReason,
  RolloutNotFoundError,
  rolloutConflict,
  rolloutOf,
} from './plan.ts';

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
