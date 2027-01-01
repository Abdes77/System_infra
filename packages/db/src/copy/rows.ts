// The row of a tenant move in `platform.tenant_moves` (docs/design/part-30.md 2.17, 3.5), read and
// written on a platform connection of the migrator. Staff write the same row meanwhile: they
// reschedule a move and store `abort_requested` in its cursor. So each update writes only its own
// columns and keys, and a change of state only happens from the state the caller expects. The states
// the owner tools must not write beside are stored under the lock of those tools (`move-guard.ts`).
import type { MoveState, Row, SqlRunner } from '../contract.ts';
import { TOOL_LOCK_MS, toolLockKey, tryFor } from '../move-guard.ts';
import { TARGET_NOT_ACTIVE, takesTenantSql } from '../move-rules.ts';

/** The key staff set in `cursor` to stop a move before its switch. */
export const ABORT = 'abort_requested';

export interface MoveRow {
  id: string;
  tenantId: string;
  fromDatabaseId: string;
  toDatabaseId: string;
  state: MoveState;
  windowAt: Date;
  noticeHours: number;
  noticeSentAt: Date | null;
  expectedMinutes: number | null;
  /** Where the copy is (`copy`, by `saveCursor`), and `abort_requested`. */
  cursor: Row;
  stats: Row;
  readOnlyStartedAt: Date | null;
  readOnlyEndedAt: Date | null;
  switchedAt: Date | null;
  cleanupAfter: Date | null;
  error: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** What a change of state may write beside the state; a field left out stays, null clears it. */
export interface MoveFields {
  readOnlyStartedAt?: Date | null;
  readOnlyEndedAt?: Date | null;
  switchedAt?: Date | null;
  cleanupAfter?: Date | null;
  error?: string | null;
}

const FIELDS: Record<keyof MoveFields, { column: string; type: string }> = {
  readOnlyStartedAt: { column: 'read_only_started_at', type: 'timestamptz' },
  readOnlyEndedAt: { column: 'read_only_ended_at', type: 'timestamptz' },
  switchedAt: { column: 'switched_at', type: 'timestamptz' },
  cleanupAfter: { column: 'cleanup_after', type: 'timestamptz' },
  error: { column: 'error', type: 'text' },
};

/** The tenant's people are kept out, or sent elsewhere, from these states on. */
const NOT_ONCE_ABORTED: readonly MoveState[] = ['read_only', 'switching'];

/**
 * From these states on the target is filled, or the tenant is about to be sent there, so the target
 * has to be in service (finding TS6B-F45).
 */
const INTO_TARGET: readonly MoveState[] = ['copying', 'read_only', 'switching'];

/** From these states on an owner tool that is writing the tenant would harm the move. */
const WITHOUT_TOOLS: readonly MoveState[] = ['copying', 'read_only'];

/**
 * What the row must still be for a change of state, beside its state. `windowAt`: the window is no
 * later than this one, which the caller found due. Staff may give a move another time until the
 * moment its window opens (`rescheduleTenantMove`), and are told that it has it.
 */
export interface MoveStill {
  windowAt: Date;
}

/** The row was not as the caller expected, and nothing was written. */
export class MoveStateError extends Error {
  readonly code:
    | 'move_state_changed'
    | 'abort_requested'
    | 'window_changed'
    | typeof TARGET_NOT_ACTIVE;
  /** The state the row has; null when there is no such move. */
  readonly found: MoveState | null;
  constructor(moveId: string, code: MoveStateError['code'], found: MoveState | null) {
    super(`the move ${moveId} was not changed (${code}); its state is ${found ?? 'unknown'}`);
    this.name = 'MoveStateError';
    this.code = code;
    this.found = found;
  }
}

const BUSY = {
  tool_running: 'an owner tool is writing its tenant',
  row_locked: 'somebody holds the row of the move or of its target in platform.databases',
};

/** Somebody else was at work for the whole limit; nothing was written: try again later. */
export class MoveBusyError extends Error {
  readonly code: keyof typeof BUSY;
  constructor(moveId: string, code: MoveBusyError['code'] = 'tool_running') {
    super(`the move ${moveId} was not changed (${code}): ${BUSY[code]}`);
    this.name = 'MoveBusyError';
    this.code = code;
  }
}

/**
 * How long the changes that lock the target's row wait for each lock: that one, and before it the one of
 * the move's own row. Into `switching` the tenant cannot save meanwhile, and a transaction that
 * somebody left open on such a row would keep it so without an end.
 */
const ROW_LOCK = '5s';
const LOCK_NOT_AVAILABLE = '55P03';

/** The move, or null when there is none with this id. */
export async function loadMove(platform: SqlRunner, id: string): Promise<MoveRow | null> {
  const [row] = await platform.query<Row & MoveRow>(
    `select id::text as id, tenant_id::text as "tenantId", from_database_id as "fromDatabaseId",
            to_database_id as "toDatabaseId", state, window_at as "windowAt",
            notice_hours as "noticeHours", notice_sent_at as "noticeSentAt",
            expected_minutes as "expectedMinutes", cursor, stats,
            read_only_started_at as "readOnlyStartedAt", read_only_ended_at as "readOnlyEndedAt",
            switched_at as "switchedAt", cleanup_after as "cleanupAfter", error,
            created_at as "createdAt", updated_at as "updatedAt"
       from platform.tenant_moves where id = $1::uuid`,
    [id],
  );
  return row ?? null;
}

/**
 * Takes the move from state `from` to `to` and writes `fields` in the same update; `from` and `to`
 * may be the same. Throws `MoveStateError` when the move is in another state by now, for
 * `read_only` and `switching` when staff asked to stop it, and with `still` when staff gave it a
 * later window meanwhile (`window_changed`). Into `copying`, `read_only` and `switching` also when the
 * target is not in service (`database_not_active`): the update looks at its row and locks it, so a
 * change of it that is not committed yet is waited for, 5 s for each of the two rows, the move's and the
 * target's (`MoveBusyError`, `row_locked`).
 * After a lost connection the update may have been written: the caller loads the move again, and never
 * repeats the call unseen.
 *
 * Into `copying` and `read_only` it first waits up to `lockMs` for the owner tools that are writing the
 * tenant, then throws `MoveBusyError` (`tool_running`). These three changes are a transaction of their
 * own on `platform`, which is therefore a connection without an open one that the driver does not
 * replace (`sql.reserve()`).
 */
export async function setState(
  platform: SqlRunner,
  id: string,
  from: MoveState,
  to: MoveState,
  fields: MoveFields = {},
  lockMs = TOOL_LOCK_MS,
  still?: MoveStill,
): Promise<void> {
  if (!INTO_TARGET.includes(to)) return writeState(platform, id, from, to, fields, null, still);
  const free = WITHOUT_TOOLS.includes(to)
    ? `pg_try_advisory_xact_lock(${toolLockKey('m.tenant_id::text')})`
    : 'true';
  const stored = await tryFor(lockMs, async () => {
    // Read committed, so the update sees what was committed before the lock was taken.
    await platform.query('begin isolation level read committed');
    try {
      const [lock] = await platform.query<{ free: boolean; began: string }>(
        `select ${free} as free, now()::text as began, set_config('lock_timeout', $2, true)
           from platform.tenant_moves m where m.id = $1::uuid`,
        [id, ROW_LOCK],
      );
      if (lock?.free !== false) {
        await writeState(platform, id, from, to, fields, lock?.began ?? null, still);
      }
      await platform.query('commit');
      return lock?.free !== false;
    } catch (error) {
      // A rollback that fails means the connection is gone, and the transaction with it.
      await platform.query('rollback').catch(() => {});
      const { code } = error as { code?: unknown };
      throw code === LOCK_NOT_AVAILABLE ? new MoveBusyError(id, 'row_locked') : error;
    }
  });
  if (!stored) throw new MoveBusyError(id);
}

/**
 * The update of `setState`; with `began`, the start of the transaction that took the lock, only in
 * that one. A driver that replaced a lost connection goes on outside any transaction, where the lock
 * ends with its own statement; `now()` is then another one for each statement.
 */
async function writeState(
  platform: SqlRunner,
  id: string,
  from: MoveState,
  to: MoveState,
  fields: MoveFields,
  began: string | null,
  still?: MoveStill,
): Promise<void> {
  const params: unknown[] = [id, from, to, began];
  const sets = ['state = $3', 'updated_at = now()'];
  for (const key of Object.keys(FIELDS) as (keyof MoveFields)[]) {
    if (fields[key] === undefined) continue;
    params.push(fields[key]);
    sets.push(`${FIELDS[key].column} = $${params.length}::${FIELDS[key].type}`);
  }
  const unlessAborted = NOT_ONCE_ABORTED.includes(to) ? `and not cursor ? '${ABORT}'` : '';
  let unlessLater = '';
  if (still) {
    params.push(still.windowAt);
    // A millisecond more: the row keeps microseconds, and the caller's time has none.
    unlessLater = `and window_at < $${params.length}::timestamptz + interval '1 millisecond'`;
  }
  const whileActive = INTO_TARGET.includes(to)
    ? `and exists (select 1 from platform.databases d
                    where d.id = m.to_database_id and ${takesTenantSql('d')} for share)`
    : '';
  const changed = await platform.query(
    `update platform.tenant_moves m set ${sets.join(', ')}
      where m.id = $1::uuid and m.state = $2 ${unlessAborted} ${unlessLater}
        and ($4::text is null or now()::text = $4) ${whileActive}
      returning m.id`,
    params,
  );
  if (changed.length > 0) return;
  const now = await loadMove(platform, id);
  let code: MoveStateError['code'] = 'move_state_changed';
  if (now?.state === from) {
    if (unlessAborted !== '' && ABORT in now.cursor) code = 'abort_requested';
    else if (still && now.windowAt.getTime() > still.windowAt.getTime()) code = 'window_changed';
    else if (whileActive !== '') {
      const active = await platform.query(
        `select 1 from platform.databases d where d.id = $1 and ${takesTenantSql('d')}`,
        [now.toDatabaseId],
      );
      if (active.length === 0) code = TARGET_NOT_ACTIVE;
    }
  }
  throw new MoveStateError(id, code, now?.state ?? null);
}

async function save(
  platform: SqlRunner,
  id: string,
  set: string,
  ...values: readonly (string | null)[]
): Promise<void> {
  const saved = await platform.query(
    `update platform.tenant_moves set ${set}, updated_at = now() where id = $1::uuid returning id`,
    [id, ...values],
  );
  if (saved.length === 0) throw new MoveStateError(id, 'move_state_changed', null);
}

const MERGE_STATS = 'stats = stats || ';

/**
 * Saves where the copy is, as the key `copy` of the cursor; its other keys stay as they are. The
 * given keys of the stats are written in the same update, so a count never runs ahead.
 */
export const saveCursor = (
  platform: SqlRunner,
  id: string,
  copy: object,
  stats: object = {},
): Promise<void> =>
  save(
    platform,
    id,
    `cursor = jsonb_set(cursor, '{copy}', $2::text::jsonb), ${MERGE_STATS}$3::text::jsonb`,
    JSON.stringify(copy),
    JSON.stringify(stats),
  );

/** Writes the given keys of the stats; the others stay as they are. */
export const saveStats = (platform: SqlRunner, id: string, stats: object): Promise<void> =>
  save(platform, id, `${MERGE_STATS}$2::text::jsonb`, JSON.stringify(stats));

/** Writes why the move does not go on, a code; null clears it. The state stays, whatever it is. */
export const saveError = (platform: SqlRunner, id: string, error: string | null): Promise<void> =>
  save(platform, id, 'error = $2::text', error);
