// The end of a move whose database is lost for good (finding TS6D-F5; `pnpm db:move end-lost`; runbook
// "A database is lost while a workspace moves"). An abort and a cleaning empty a database before they
// end, and one that never answers again keeps them, and with them the move, open for ever. Here the
// operator gives his word that it is lost, and nothing of it is emptied. It is asked one thing, once:
// whether it answers, for then it is not lost (`refuseIfItAnswers`).
//
// What may stand in it stays there: rows of the tenant, and the hosting row `active` when it was lost in
// the middle of the switch. So it is marked on the platform first (`lost_at`, migration 3033), which
// only a `disabled` database can be, and from then on the database itself refuses every state but
// `retired`. The route of a tenant leads to an `active` database only (`tenants_route_guard`, 3002).
// Hence the order before the switch: the mark, then the source opens, then the move ends. A run that is
// killed in between leaves a tenant that no switch can send away any more, and the next call goes on.
//
// Every statement that writes here proves again, in itself, that the registry still says what it is
// written for (`PROOF`), and all of them run on the connection that holds the lock of the move's runner.
// `changeRoute` (switch.ts) writes the route and `switched` in one transaction on such a connection: with
// the lock held and the route on the source, no switch was committed and none is on its way.
import { type SqlRunner, UnknownDatabaseError } from '../contract.ts';
import { newId } from '../id.ts';
import { type HostingState, readHosting, readSettledHosting } from './hosting.ts';
import type { Move } from './move.ts';
import { ABORT, MoveBusyError } from './rows.ts';
import { finish, isFinished } from './switch.ts';
import { codeOf, isLost, type Turn } from './turn.ts';
import { keepsOut, letWrite } from './window.ts';

/**
 * The place a test can stop it at that no other end of a move has; before and after it come
 * `source active` (when the move has shut it), and `state aborted` or `state done`.
 */
export const LOST_POINTS = ['database lost'] as const;
export type LostPoint = (typeof LOST_POINTS)[number];

/** What the staff audit calls it, as the other commands of the operator are called there. */
export const LOST_ACTION = 'db:move:end-lost';

/** The move is not to be ended like this, and nothing was changed. */
export class LostMoveError extends Error {
  readonly code:
    | 'move_over'
    | 'wrong_database'
    | 'not_given_up'
    | 'not_disabled'
    | 'answers'
    | 'not_asked'
    | 'route_differs'
    | 'not_hosted';
  constructor(code: LostMoveError['code'], message: string) {
    super(message);
    this.name = 'LostMoveError';
    this.code = code;
  }
}

const SWITCHED = `('switched', 'cleaning')`;
const isSwitched = ({ state }: Move['row']): boolean =>
  state === 'switched' || state === 'cleaning';

/**
 * Of the move `m`, its tenant `t` and the database `d`: $1 and $2 name the move and the state it was
 * found in, $3 the database. Before the switch the tenant's route names the source and `d` is the
 * target of a move that is given up, or that is `switching`, in which nobody can give it up; after the
 * switch the route names the target and `d` is the source.
 */
const PROOF = `
      m.id = $1::uuid and m.state = $2 and d.id = $3 and t.id = m.tenant_id
      and d.state = 'disabled'
      and case when m.state in ${SWITCHED}
               then d.id = m.from_database_id and t.database_id = m.to_database_id
               else d.id = m.to_database_id and t.database_id = m.from_database_id
                    and (m.state = 'switching' or m.cursor ? '${ABORT}') end`;

const LOCK_NOT_AVAILABLE = '55P03';

/**
 * Runs `fn` in a transaction that holds the tenant, both databases and the move, in the order of every
 * change of a move (`tenant-lock.ts` of `@erp/server-admin`); each is waited for 5 s at most.
 */
async function locked<T>({ platform, row }: Move, fn: () => Promise<T>): Promise<T> {
  await platform.query('begin isolation level read committed');
  try {
    await platform.query(`set local lock_timeout = '5s'`);
    await platform.query('select 1 from platform.tenants where id = $1::uuid for no key update', [
      row.tenantId,
    ]);
    await platform.query(
      'select 1 from platform.databases where id in ($1, $2) order by id for no key update',
      [row.fromDatabaseId, row.toDatabaseId],
    );
    await platform.query('select 1 from platform.tenant_moves where id = $1::uuid for update', [
      row.id,
    ]);
    const result = await fn();
    await platform.query('commit');
    return result;
  } catch (error) {
    await platform.query('rollback').catch(() => {});
    const { code } = error as { code?: unknown };
    throw code === LOCK_NOT_AVAILABLE ? new MoveBusyError(row.id, 'row_locked') : error;
  }
}

/** In the transaction of what it tells: no person, for a command of the operator has no staff user. */
const audit = (platform: SqlRunner, target: string, detail: object): Promise<unknown> =>
  platform.query(
    `insert into platform.staff_audit (id, staff_id, action, target, detail)
     values ($1::uuid, null, $2, $3, $4::text::jsonb)`,
    [newId(), LOST_ACTION, target, JSON.stringify(detail)],
  );

// ---------- what it refuses ----------

/** What the row of the move alone tells. */
function refuseUnfit({ row }: Move, lostId: string): void {
  const { state, cursor, fromDatabaseId: from, toDatabaseId: to } = row;
  if (state === 'done' || state === 'aborted' || state === 'failed') {
    throw new LostMoveError('move_over', `the move is over already (${state})`);
  }
  const [lost, home] = isSwitched(row) ? [from, to] : [to, from];
  if (lostId === home) {
    throw new LostMoveError(
      'wrong_database',
      `the move is in state ${state}, so the workspace lives in ${home}: that is its own database, ` +
        'which comes back from a backup; only the other one of a move can be given up as lost',
    );
  }
  if (lostId !== lost) {
    throw new LostMoveError('wrong_database', `the move goes from ${from} to ${to}, not ${lostId}`);
  }
  if (isSwitched(row) || state === 'switching' || ABORT in cursor) return;
  throw new LostMoveError(
    'not_given_up',
    `the move is in state ${state} and not given up yet; run "pnpm db:move abort" first, which ends ` +
      'it by itself when the database still answers',
  );
}

/**
 * The same that `PROOF` asks, for a sentence that says which part of it does not hold. Answers whether
 * the database is marked already, by a call that was cut off or for another move.
 */
async function refuseUnlessLost({ platform, row }: Move, lostId: string): Promise<boolean> {
  const [now] = await platform.query<{ state: string; isMarked: boolean; route: string | null }>(
    `select d.state, d.lost_at is not null as "isMarked",
            (select database_id from platform.tenants where id = $2::uuid) as route
       from platform.databases d where d.id = $1`,
    [lostId, row.tenantId],
  );
  if (now?.state !== 'disabled') {
    throw new LostMoveError(
      'not_disabled',
      `database ${lostId} is ${now?.state ?? 'not registered'}; only one that is disabled can be ` +
        'given up as lost (pnpm db:databases set --state disabled)',
    );
  }
  const home = isSwitched(row) ? row.toDatabaseId : row.fromDatabaseId;
  if (now.route === home) return now.isMarked;
  throw new LostMoveError(
    'route_differs',
    `the workspace is sent to ${now.route ?? 'no database'}, not to ${home} as a move in state ` +
      `${row.state} leaves it; nothing was changed`,
  );
}

/**
 * One connection, for the operator who gives up a database in a hurry that only had to wait for
 * something. Any other failure than that of a connection is not the silence of a lost database: a login
 * that is refused, nor a server that is full or starts (53300, 57P03), which `isLost` takes for a moment.
 */
async function refuseIfItAnswers(move: Move, lostId: string): Promise<void> {
  const ask = lostId === move.row.toDatabaseId ? move.onTarget : move.onSource;
  const anyway = 'when it is given up all the same, say so with --although-it-answers';
  try {
    await ask((lane) => lane.query('select 1'));
  } catch (error) {
    if (move.lost()) throw error;
    if (isLost(error) && !codeOf(error)?.startsWith('5')) return;
    const why =
      error instanceof UnknownDatabaseError
        ? 'this environment has no address of it'
        : (codeOf(error) ?? 'unexpected');
    throw new LostMoveError(
      'not_asked',
      `whether database ${lostId} still answers could not be seen (${why}); ${anyway}`,
    );
  }
  throw new LostMoveError(
    'answers',
    `database ${lostId} answers, so it is not lost: "pnpm db:move run" ends an abort or a cleaning ` +
      `that only had to wait; ${anyway}`,
  );
}

// ---------- what it writes ----------

/** The registry changed between the look and the statement, which has written nothing. */
const changed = (): LostMoveError =>
  new LostMoveError(
    'route_differs',
    'the move, the workspace or the database was changed meanwhile; look again, then repeat it',
  );

/** From its commit on the database never comes back into service. A second time it changes nothing. */
async function markLost(move: Move, lostId: string): Promise<void> {
  const { platform, id, row } = move;
  const isNew = await locked(move, async () => {
    const marked = await platform.query<{ isNew: boolean }>(
      `update platform.databases d
          set lost_at = coalesce(d.lost_at, now()), updated_at = now()
         from platform.tenant_moves m, platform.tenants t
        where ${PROOF}
        returning d.lost_at = now() as "isNew"`,
      [id, row.state, lostId],
    );
    const [first] = marked;
    if (!first) throw changed();
    // The move's own line follows with its end; this one stands although that may never come.
    if (first.isNew) await audit(platform, `database:${lostId}`, { move: id, state: row.state });
    return first.isNew;
  });
  if (isNew) move.log('db.move_database_lost', { database: lostId });
}

/** The last statement: the move is over, and both databases are free of it. */
async function endMove(move: Move, lostId: string, to: 'aborted' | 'done'): Promise<void> {
  const { platform, id, row } = move;
  await locked(move, async () => {
    const ended = await platform.query(
      `update platform.tenant_moves m
          set state = $4, error = null, updated_at = now(),
              read_only_ended_at = coalesce(m.read_only_ended_at,
                case when m.read_only_started_at is not null then now() end)
         from platform.tenants t, platform.databases d
        where ${PROOF} and d.lost_at is not null
        returning m.id`,
      [id, row.state, lostId, to],
    );
    if (ended.length === 0) throw changed();
    await audit(platform, `move:${id}`, {
      tenantId: row.tenantId,
      from: row.fromDatabaseId,
      to: row.toDatabaseId,
      lost: lostId,
      before: row.state,
      after: to,
    });
  });
  move.row = { ...row, state: to, error: null };
  move.log('db.move_lost_ended', { state: to, database: lostId });
}

// ---------- the two ways ----------

const ENDED: Turn = { next: null, again: false };

const notHosted = (id: string, found: string | null, wanted: string): LostMoveError =>
  new LostMoveError(
    'not_hosted',
    `database ${id} says "${found ?? 'no row'}" of the workspace, not ${wanted}; nothing was changed`,
  );

/** The tenant works on its source, as after an abort; the target is not asked. */
async function beforeSwitch(move: Move, lostId: string): Promise<Turn> {
  const { row, limits } = move;
  const { state, tenantId, fromDatabaseId: from } = row;
  // First of all: with a source that does not answer nothing is changed. Settled, for a run that was
  // cut off in its window may still shut it or open it.
  const here = await move.onSource((lane) => readSettledHosting(lane, tenantId, limits.windowLock));
  const found: HostingState | null = here?.state ?? null;
  if (found !== null && found !== 'active' && found !== 'read_only') {
    throw notHosted(from, found, 'active or read_only');
  }
  await move.at('database lost');
  await markLost(move, lostId);
  // As an abort does it: a `read_only` that no window of this move has set is not its own to take away.
  if (found === 'read_only' && (keepsOut(state) || row.readOnlyStartedAt !== null)) {
    await move.at('source active');
    await letWrite(move);
  }
  await move.at('state aborted');
  await endMove(move, lostId, 'aborted');
  return ENDED;
}

/** The tenant works on its target since the switch; only its old copy is lost. */
async function afterSwitch(move: Move, lostId: string): Promise<Turn> {
  const { state, tenantId, toDatabaseId: to } = move.row;
  // As a cleaning asks it: where the target does not serve the tenant, the old copy may be the only one.
  const there = await move.onTarget((lane) => readHosting(lane, tenantId));
  if (there?.state !== 'active') throw notHosted(to, there?.state ?? null, 'active');
  // What no run comes to, because the source has to be told first: the waiting jobs of the tenant. A
  // hook that a run left `waiting` is done here as well: once one has an `afterSwitch`, the command has
  // to be given the hooks a run is given (`deps.hooks`), or it answers `hook_missing` each time.
  if (state === 'switched' && !isFinished(move)) {
    const turn = await finish(move, { sourceLost: true });
    if (turn.next !== null) return turn;
  }
  await move.at('database lost');
  await markLost(move, lostId);
  await move.at('state done');
  await endMove(move, lostId, 'done');
  return ENDED;
}

/**
 * Ends the move although its database `lostId` can not be emptied; the caller holds the lock of the
 * move's runner. Answers a turn with refusals when what follows a switch could not be done yet.
 * `althoughItAnswers`: the operator gives it up without the question whether it answers, as one that
 * somebody else can reach.
 */
export async function endLost(
  move: Move,
  lostId: string,
  { althoughItAnswers = false }: { althoughItAnswers?: boolean } = {},
): Promise<Turn> {
  refuseUnfit(move, lostId);
  const isMarked = await refuseUnlessLost(move, lostId);
  // A mark is the word that was given before: nothing takes it back.
  if (!isMarked && !althoughItAnswers) await refuseIfItAnswers(move, lostId);
  return isSwitched(move.row) ? afterSwitch(move, lostId) : beforeSwitch(move, lostId);
}
