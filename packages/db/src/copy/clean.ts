// The end of a tenant move (docs/design/part-30.md 2.21, "Abort" and "Cleaning"): before its switch a
// move can be given up, and seven days after it the old copy goes. Both delete rows with
// `emptyTenant` alone, in the database that the move's own row names: a cleaning in the one the tenant
// came from, an abort in the one it was to go to. Each part may be done twice, so a run that ended
// anywhere is followed by one that begins again.
//
// The old copy is as it was at the switch: what people save, and what is erased of them, from then on
// is saved and erased in the target alone. So the texts and the personal pages of a person whose data was
// erased since stand in the old copy until the cleaning, seven days after the switch, or as many as
// `--keep-days` says; nobody is served from it.
//
// The copy writes the target without the tenant's lock, so rows of a batch that is still open would
// land behind the purge. Therefore each lane of a copy to the target holds the lock
// `erp:copy:<move>` there, shared, for as long as its backend lives (`joinCopy`). An abort takes it
// alone first and keeps it until the target's hosting row is what it was: then every lane has ended,
// as the server itself sees it, and no other can begin. Nobody waits inside a statement for this lock,
// so it has no place in the order of the locks (`move-guard.ts`).
//
// An archive run of old audit months (`../archive-drop.ts`) drops a month part only when it holds
// exactly the rows that the run has counted. A copy whose rows such a run has counted is therefore not
// emptied before the run has ended; `../archive-moves.ts` says why that wait ends.
import { runNamesSql } from '../archive-moves.ts';
import type { MoveState, SqlRunner } from '../contract.ts';
import { tryFor } from '../move-guard.ts';
import { TARGET_NOT_ACTIVE, takesTenantSql } from '../move-rules.ts';
import {
  type HostingRow,
  type HostingState,
  readHosting,
  readSettledHosting,
  setHosting,
  WindowLockError,
} from './hosting.ts';
import type { Move, MoveRefusal, MoveStep } from './move.ts';
import { type EmptyTenantOptions, emptyTenant, MoveSafetyError } from './purge.ts';
import { ABORT, loadMove, MoveStateError, saveError } from './rows.ts';
import { later, MINUTE, type Turn } from './turn.ts';
import { advance, giveUp, keepsOut, letWrite, WindowError } from './window.ts';

/** The places a test can stop a run at, in their order; each is called before what it names. */
export const ABORT_POINTS = ['target emptied', 'target put back', 'state aborted'] as const;
export const CLEAN_POINTS = ['state cleaning', 'source emptied', 'state done'] as const;
export type CleanPoint =
  | (typeof ABORT_POINTS)[number]
  | (typeof CLEAN_POINTS)[number]
  /** Before a table of the copy that goes, by its name in schema `tenant`. */
  | `table ${string}`;

/** The states a move can be given up in: nobody was sent to the target yet. */
export const BEFORE_SWITCH: readonly MoveState[] = [
  'scheduled',
  'copying',
  'ready',
  'read_only',
  'verifying',
];
const BEFORE_SWITCH_SQL = `state in ('${BEFORE_SWITCH.join("', '")}')`;

/** Whether the row says that its move is to be given up, and it still can be. */
export const isGivenUp = ({ state, cursor }: Pick<Move['row'], 'state' | 'cursor'>): boolean =>
  ABORT in cursor && BEFORE_SWITCH.includes(state);

/** `isGivenUp` of the stored row; the query also shows that the connection lives. */
export async function askIfGivenUp(platform: SqlRunner, id: string): Promise<boolean> {
  const rows = await platform.query(
    `select id from platform.tenant_moves
      where id = $1::uuid and cursor ? '${ABORT}' and ${BEFORE_SWITCH_SQL}`,
    [id],
  );
  return rows.length > 0;
}

/**
 * Why a run is to stop in the middle of a step: `abort_requested` as `isGivenUp`, or, while it copies,
 * `database_not_active`: the target was taken out of service since the run looked (finding TS6B-F45).
 * A batch that is on its way then is still committed, one for each lane, and nothing is copied after it.
 * A window that is open goes on to its end, and writes the target in its last round and its repair: it
 * has its own look, in the change into `switching`.
 */
export async function askWhyToStop(
  platform: SqlRunner,
  id: string,
): Promise<typeof ABORT | typeof TARGET_NOT_ACTIVE | undefined> {
  const [move] = await platform.query<{ aborting: boolean; away: boolean }>(
    `select m.cursor ? '${ABORT}' and m.${BEFORE_SWITCH_SQL} as aborting,
            m.state in ('copying', 'ready')
              and not exists (select 1 from platform.databases d
                               where d.id = m.to_database_id and ${takesTenantSql('d')}) as away
       from platform.tenant_moves m where m.id = $1::uuid`,
    [id],
  );
  if (move?.aborting) return ABORT;
  return move?.away ? TARGET_NOT_ACTIVE : undefined;
}

/**
 * Stores that the move is to be given up, and answers its state. Nothing was copied for a move that
 * is `scheduled`: it is `aborted` by the same update. From then on no window of the move opens and
 * none ends in a switch (`setState`). Throws `MoveStateError` with the state when it is too late.
 */
export async function requestAbort(platform: SqlRunner, id: string): Promise<MoveState> {
  const [changed] = await platform.query<{ state: MoveState }>(
    `update platform.tenant_moves
        set cursor = jsonb_set(cursor, '{${ABORT}}', 'true'), updated_at = now(),
            error = case when state = 'scheduled' then null else error end,
            state = case when state = 'scheduled' then 'aborted' else state end
      where id = $1::uuid and ${BEFORE_SWITCH_SQL} returning state`,
    [id],
  );
  if (changed) return changed.state;
  const found = (await loadMove(platform, id))?.state;
  if (!found) throw new Error(`there is no move ${id}`);
  if (found !== 'aborted') throw new MoveStateError(id, 'move_state_changed', found);
  return found;
}

/** What a run stores as `abort_requested`, and then as `error`, of a move it gives up by itself. */
const TENANT_CLOSED = 'tenant_closed';

/**
 * Gives up a move whose tenant is closed and whose window has not opened: nobody waits for it, and a
 * deletion of the tenant waits for its end, while the checks of the move refuse to go on beside that
 * deletion. Stored as `requestAbort` does it, in one update with the look at the tenant, so a run that
 * ends during the abort is followed by one that finishes it, also when the tenant was opened again
 * since. True when this call stored it.
 */
export async function giveUpIfClosed(platform: SqlRunner, id: string): Promise<boolean> {
  const changed = await platform.query(
    `update platform.tenant_moves m
        set cursor = jsonb_set(m.cursor, '{${ABORT}}', to_jsonb($2::text)), updated_at = now(),
            error = case when m.state = 'scheduled' then $2::text else m.error end,
            state = case when m.state = 'scheduled' then 'aborted' else m.state end
      where m.id = $1::uuid and m.state in ('scheduled', 'copying', 'ready')
        and not m.cursor ? '${ABORT}'
        and exists (select 1 from platform.tenants t
                     where t.id = m.tenant_id and t.status = 'closed')
      returning m.id`,
    [id, TENANT_CLOSED],
  );
  return changed.length > 0;
}

// ---------- the lanes of a copy ----------

const copyLock = async (lane: SqlRunner, id: string, shared: '_shared' | ''): Promise<boolean> => {
  const [row] = await lane.query<{ ok: boolean }>(
    `select pg_try_advisory_lock${shared}(hashtextextended('erp:copy:' || lower($1::text), 0)) as ok`,
    [id],
  );
  return row?.ok === true;
};

/** Before a new lane to the target writes: it is a lane of the copy until its backend ends. */
export async function joinCopy(lane: SqlRunner, id: string): Promise<void> {
  if (!(await copyLock(lane, id, '_shared'))) {
    throw new Error(`the copy of the move ${id} is being removed by an abort`);
  }
}

// ---------- what both have in common ----------

const ENDED: Turn = { next: null, again: false };

/** `error` says why, and nothing more is done by itself: a person has to look. */
async function stop(move: Move, refusal: MoveRefusal): Promise<Turn> {
  await saveError(move.platform, move.id, refusal.code);
  move.log('db.move_purge_refused', { error: refusal.code });
  return { ...ENDED, refusals: [refusal] };
}

/** Another pair of hosting rows than a move in this state leaves: nothing is changed. */
function notHosted(move: Move, source: string | null, target: string | null): Promise<Turn> {
  const { state, fromDatabaseId: from, toDatabaseId: to } = move.row;
  return stop(move, {
    code: 'not_hosted',
    message: `the hosting rows of the tenant do not belong to a move in state ${state}`,
    detail: [`${from}: ${source ?? 'no row'}`, `${to}: ${target ?? 'no row'}`],
  });
}

/** `error` of a move whose copy an archive run still counts on; no person has to end that. */
const ARCHIVE_RUN_OPEN = 'archive_run_open';

/** Whether an open archive run of the database has counted rows of the tenant there. */
async function isArchiving({ platform, row }: Move, databaseId: string): Promise<boolean> {
  const rows = await platform.query(
    `select 1 from platform.archive_runs r
      where r.database_id = $1 and r.state in ('running', 'copied') and ${runNamesSql('r', '$2')}
      limit 1`,
    [databaseId, row.tenantId],
  );
  return rows.length > 0;
}

/** Stops `emptyTenant` before a table. */
class ArchiveRunError extends Error {}

/**
 * Empties the copy that may go; a turn when its conditions do not hold (any more). `next`: the step
 * that comes back when an archive run has to end first.
 */
async function empty(
  move: Move,
  copy: Pick<EmptyTenantOptions, 'databaseId' | 'expect'>,
  next: MoveStep,
): Promise<Turn | undefined> {
  const { env, signal } = move;
  const waits = () => later(move, ARCHIVE_RUN_OPEN, [], { next });
  if (await isArchiving(move, copy.databaseId)) return waits();
  try {
    const gone = await emptyTenant({
      ...copy,
      tenantId: move.row.tenantId,
      env,
      signal,
      async beforeTable(name) {
        await move.at(`table ${name}`);
        // The query also fails when the lock of this runner is gone: another one may be at work.
        if (await isArchiving(move, copy.databaseId)) throw new ArchiveRunError();
      },
    });
    const rows = Object.values(gone).reduce((sum, n) => sum + n, 0);
    move.log('db.move_copy_removed', { database: copy.databaseId, rows });
    return undefined;
  } catch (error) {
    if (error instanceof ArchiveRunError) return waits();
    if (!(error instanceof MoveSafetyError)) throw error;
    return stop(move, { code: error.code, message: error.message });
  }
}

const stateOf = (row: HostingRow | null): HostingState | null => row?.state ?? null;

// ---------- the abort ----------

/** What the source and the target may be while a move is given up; null: no row. */
const SOURCES: readonly (HostingState | null)[] = [null, 'active', 'read_only'];
const TARGETS: readonly (HostingState | null)[] = [null, 'moved', 'incoming'];

/**
 * Gives up a move whose row says so (`isGivenUp`), whatever is stored of it: the tenant writes on
 * the source, the target holds no row of it and its hosting row there is that of before the move.
 */
export async function abort(move: Move): Promise<Turn> {
  const { state, cursor } = move.row;
  if (state !== 'scheduled') {
    const kept = (await openSource(move)) ?? (await emptyTarget(move));
    if (kept) return kept;
  }
  await move.at('state aborted');
  const error = cursor[ABORT] === TENANT_CLOSED ? TENANT_CLOSED : null;
  await advance(move, 'aborted', { error });
  move.log('db.move_aborted');
  return ENDED;
}

/** The tenant works on the source again, before anything else is done. */
async function openSource(move: Move): Promise<Turn | undefined> {
  const { limits, row } = move;
  const { state, tenantId } = row;
  // Until the source is open, a lost platform connection does not end the run.
  move.inWindow = keepsOut(state);
  // Settled: a run that was cut off in its window may still shut the source or open it.
  const read = keepsOut(state) ? readSettledHosting : readHosting;
  const here = stateOf(await move.onSource((lane) => read(lane, tenantId, limits.windowLock)));
  let there: HostingState | null = null;
  let away: { error: unknown } | undefined;
  try {
    there = stateOf(await move.onTarget((lane) => readHosting(lane, tenantId)));
  } catch (error) {
    // A target that is away does not keep the tenant from its source. It opens in `switching` only.
    if (move.lost()) throw error;
    away = { error };
  }
  if (!SOURCES.includes(here) || !TARGETS.includes(there)) {
    move.inWindow = false;
    return notHosted(move, here, there);
  }
  if (keepsOut(state)) await giveUp(move, new WindowError(ABORT));
  // Only a move that had a window shut it: a `read_only` it did not set is not its own to take away.
  else if (here === 'read_only' && row.readOnlyStartedAt !== null) await letWrite(move);
  if (away) throw away.error;
  return undefined;
}

/** The target as it was before the move; nothing when it is that already. */
async function emptyTarget(move: Move): Promise<Turn | undefined> {
  const { id, limits, signal } = move;
  const { tenantId, toDatabaseId, stats } = move.row;
  signal.throwIfAborted();
  await move.closeSides();
  return move.onTarget(async (lane) => {
    const ended = await tryFor(limits.copyEndMs ?? MINUTE, async () => {
      signal.throwIfAborted();
      return copyLock(lane, id, '');
    });
    if (!ended) return later(move, 'copy_running', [], { next: 'abort' });
    // Read after the last lane has ended: that one may have set it.
    if (stateOf(await readHosting(lane, tenantId)) !== 'incoming') return undefined;
    await move.at('target emptied');
    const kept = await empty(move, { databaseId: toDatabaseId, expect: 'incoming' }, 'abort');
    if (kept) return kept;
    await move.at('target put back');
    // `prepare` (move.ts) stored it before it set `incoming`.
    const before = stats.targetHostingBefore as HostingRow | null | undefined;
    try {
      await setHosting(lane, tenantId, stateOf(before ?? null), before?.movedTo ?? null, {
        signal,
        ...limits.windowLock,
      });
    } catch (error) {
      if (!(error instanceof WindowLockError)) throw error;
      return later(move, error.code, [], { next: 'abort' });
    }
    return undefined;
  });
}

// ---------- the cleaning ----------

/** The time the old copy was kept for is over. */
export const cleanupIsDue = ({ row, now }: Move): boolean =>
  row.cleanupAfter !== null && now() >= row.cleanupAfter.getTime();

/** What a cleaning that has to wait answers as its next step: it is what is left after the switch. */
const CLEAN_STEP: MoveStep = 'finish';

/** Empties the database the tenant came from; its `moved` row there stays for ever. */
export async function clean(move: Move): Promise<Turn> {
  const { tenantId, fromDatabaseId } = move.row;
  // Asked before the state is stored as well: `cleaning` says that rows may be missing already.
  if (await isArchiving(move, fromDatabaseId)) {
    return later(move, ARCHIVE_RUN_OPEN, [], { next: CLEAN_STEP });
  }
  await move.closeSides();
  // Where the tenant is not served from the target, the old copy may be the only good one. Asked before
  // `cleaning` is stored too, which a target that does not answer would leave behind for nothing.
  const there = stateOf(await move.onTarget((lane) => readHosting(lane, tenantId)));
  if (there !== 'active') {
    const here = stateOf(await move.onSource((lane) => readHosting(lane, tenantId)));
    return notHosted(move, here, there);
  }
  if (move.row.state !== 'cleaning') {
    await move.at('state cleaning');
    await advance(move, 'cleaning', { error: null });
    move.log('db.move_cleaning');
  } else if (move.row.error !== null) {
    // It goes on: what the last run ended with is over, or is stored again.
    await saveError(move.platform, move.id, null);
  }
  await move.at('source emptied');
  const kept = await empty(move, { databaseId: fromDatabaseId, expect: 'moved' }, CLEAN_STEP);
  if (kept) return kept;
  await move.at('state done');
  await advance(move, 'done', { error: null });
  move.log('db.move_done');
  return ENDED;
}
