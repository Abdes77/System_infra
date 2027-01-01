// The switch of a tenant move (docs/design/part-30.md 2.21, steps 4 to 6): both sides hold the same
// rows and the tenant is read-only. Each part may be done twice, so a run that ended anywhere is followed
// by one that begins again with part 1. Until the target is asked to open, which the platform is told
// first (`markOpening`), whatever fails gives the window up, as before: the target is shut for certain.
// From that mark on the move goes forward. The platform update of part 4 is the switch itself, and nothing
// else tells that it has happened: a later turn that finds the route on the source shuts the target and
// compares both sides again before it comes here (`goOn`, move.ts). Only the platform's own refusal of it
// leads back; any other error there may have come after the commit, and only a new connection can tell.
import type { SqlRunner } from '../contract.ts';
import { TARGET_NOT_ACTIVE } from '../move-rules.ts';
import { callHooks } from './hooks.ts';
import { setHosting } from './hosting.ts';
import type { Move, MoveRefusal } from './move.ts';
import { MOVE_POLICIES, type TableName } from './policies.ts';
import { saveError, saveStats } from './rows.ts';
import { type CopySide, readTenant, writeTenant } from './session.ts';
import { codeOf, DAY, later, type Turn } from './turn.ts';
import { advance, giveUp, WindowError } from './window.ts';

/** How long the old copy stays. */
const KEEP_DAYS = 7;

/** The platform update of the switch failed, and its commit may have happened all the same. */
export class OutcomeUnknownError extends Error {
  readonly code: string;
  constructor(cause: unknown) {
    super('the switch may have been written or not', { cause });
    this.name = 'OutcomeUnknownError';
    this.code = codeOf(cause) ?? 'unexpected';
  }
}

const laneOf = ({ lanes: [lane] }: CopySide): SqlRunner => {
  if (!lane) throw new TypeError('the switch needs a lane');
  return lane;
};

// ---------- the parts before the switch ----------

/**
 * What the trigger `tenants_route_guard` answers. It looks at the target's state in the update of the
 * route itself. A mark of a removal needs no look of its own: a marked row is `retired`
 * (`databases_state_guard`).
 */
const GUARD: Record<string, string> = {
  DATABASE_NOT_ACTIVE: TARGET_NOT_ACTIVE,
  DATABASE_IN_USE: 'database_in_use',
};

/** The sequences a copied table takes values from, by its policy. */
const SEQUENCES = Object.entries(MOVE_POLICIES).flatMap(([table, policy]) =>
  policy.policy !== 'skip' && policy.sequence
    ? [{ table: table as TableName, column: policy.sequence }]
    : [],
);

/** Takes each sequence past the copied rows; one that is further already stays. */
async function raiseSequences(target: CopySide, tenantId: string): Promise<void> {
  await writeTenant(laneOf(target), tenantId, async (tx) => {
    for (const { table, column } of SEQUENCES) {
      await tx.query(
        `select setval(s.seq, m.top)
           from (select pg_get_serial_sequence($2, $3)::regclass as seq) s,
                (select max(${column}) as top from ${table} where tenant_id = $1::uuid) m
          where m.top > coalesce(pg_sequence_last_value(s.seq), 0)`,
        [tenantId, table, column],
      );
    }
  });
}

/**
 * The epoch of the target is that of the source and one more, written as that value, so twice is no
 * more than once: transaction numbers mean something else there, and every cursor of before is
 * refused.
 */
async function writeEpoch(source: CopySide, target: CopySide, tenantId: string): Promise<void> {
  const epoch = await readTenant(laneOf(source), tenantId, async (tx) => {
    const [row] = await tx.query<{ epoch: number }>(
      'select epoch from tenant.change_feed_epoch where tenant_id = $1::uuid',
      [tenantId],
    );
    return Number(row?.epoch ?? 1) + 1;
  });
  await writeTenant(laneOf(target), tenantId, (tx) =>
    tx.query(
      `insert into tenant.change_feed_epoch (tenant_id, epoch, bumped_at)
       values ($1::uuid, $2::int, now())
       on conflict (tenant_id) do update set epoch = excluded.epoch, bumped_at = now()`,
      [tenantId, epoch],
    ),
  );
}

// ---------- the mark ----------

/** In `stats`: the window in which the target was, or is about to be, asked to open. */
const OPENING = 'targetOpening';
type Opening = Pick<Move['row'], 'stats' | 'readOnlyStartedAt'>;
/** What names a window: when it began. One that was given up leaves a mark that counts for no other. */
const windowOf = ({ readOnlyStartedAt }: Opening): string | null =>
  readOnlyStartedAt?.toISOString() ?? null;

/** The mark itself, as `stats` keeps it. */
export const openingMark = (row: Opening): object => ({ [OPENING]: windowOf(row) });

/**
 * Whether the target may be `active` by now. False is certain: the mark is stored before the target is
 * asked, so there its hosting row is `incoming`, and the source may open although nobody reaches it.
 */
export const mayBeOpen = (row: Opening): boolean =>
  OPENING in row.stats && row.stats[OPENING] === windowOf(row);

export const markOpening = (move: Move): Promise<void> => mark(move, openingMark(move.row));

/** The route of the tenant, and the state of the target in the registry; asks neither database. */
async function askPlatform({ platform, row }: Move) {
  const [now] = await platform.query<{ state: string | null; route: string }>(
    `select (select state from platform.databases where id = $2) as state, database_id as route
       from platform.tenants where id = $1::uuid`,
    [row.tenantId, row.toDatabaseId],
  );
  return { route: now?.route, state: now?.state };
}

/** Somebody sent the tenant elsewhere by hand: neither copy is this run's to open. */
function routeDiffers(move: Move): Promise<Turn> {
  move.inWindow = false;
  return later(move, 'route_differs');
}

/**
 * Ends the switch when the platform does not allow it any more; undefined while it does. `targetToo` as
 * for `giveUp`.
 */
export async function refusedByPlatform(
  move: Move,
  options?: { targetToo?: boolean },
): Promise<Turn | undefined> {
  const { route, state } = await askPlatform(move);
  if (route !== move.row.fromDatabaseId) return routeDiffers(move);
  if (state === 'active') return undefined;
  return giveUp(move, new WindowError(TARGET_NOT_ACTIVE), options);
}

/**
 * Gives up a switch whose target is not open: it is away and was never asked to open (`mayBeOpen` is
 * false), or it was seen; with `targetToo` it is made `incoming` first.
 */
export const goBack = async (
  move: Move,
  cause: unknown,
  options?: { targetToo?: boolean },
): Promise<Turn> => (await refusedByPlatform(move, options)) ?? giveUp(move, cause, options);

// ---------- the switch itself ----------

/**
 * Route, region and state in one transaction. Answers the code of the platform's refusal, with which
 * nothing was written; any other error is an `OutcomeUnknownError`.
 */
async function changeRoute(move: Move): Promise<string | undefined> {
  const { platform, row, deps } = move;
  const switchedAt = new Date(move.now());
  const cleanupAfter = new Date(switchedAt.getTime() + (deps.keepDays ?? KEEP_DAYS) * DAY);
  try {
    await platform.query('begin');
    // A lock that somebody keeps on the tenant's row must not keep the tenant out unseen.
    await platform.query(`set local lock_timeout = '5s'`);
    const routed = await platform.query(
      `update platform.tenants t set database_id = d.id, region = d.region
         from platform.databases d
        where d.id = $3 and t.id = $1::uuid and t.database_id = $2
        returning t.id`,
      [row.tenantId, row.fromDatabaseId, row.toDatabaseId],
    );
    if (routed.length === 0) throw new WindowError('route_differs');
    // The touch of a dedicated database (../touch.ts): nothing the move writes sends one, and its
    // worker may sleep and its size be the one of before the copy. The clean-up sends none.
    await platform.query(
      `update platform.databases set touched_at = now() where id = $1 and kind = 'dedicated'`,
      [row.toDatabaseId],
    );
    await advance(move, 'switched', {
      switchedAt,
      readOnlyEndedAt: switchedAt,
      cleanupAfter,
      error: null,
    });
    await platform.query('commit');
    return undefined;
  } catch (error) {
    // The state is what is stored, until that is known.
    move.row = row;
    await platform.query('rollback').catch(() => {});
    const { code, message } = error as { code?: unknown; message?: unknown };
    const refused = code === 'P0001' ? GUARD[String(message)] : undefined;
    if (refused) return refused;
    throw new OutcomeUnknownError(error);
  }
}

/** Parts 1 to 4, then 5 and 6. The state is `switching`; the target may be `active` already. */
export async function switchOver(move: Move): Promise<Turn> {
  const { row, limits } = move;
  const { tenantId } = row;
  // A run found `switching` has to take it again. No online step begins in this state, so it is free
  // soon.
  if (!(await move.keepOnlineOut())) throw new WindowError('online_step_running');

  await move.at('sequences');
  const targetToo = mayBeOpen(row);
  // Before a lane is opened: a target that was taken out of service may not answer any more.
  const stopped = await refusedByPlatform(move, { targetToo });
  if (stopped) return stopped;
  let target: CopySide;
  try {
    const sides = await move.sides();
    target = sides.target;
    await raiseSequences(target, tenantId);
    await move.at('epoch');
    await writeEpoch(sides.source, target, tenantId);
  } catch (error) {
    if (move.lost() || targetToo) throw error;
    return giveUp(move, error);
  }
  await move.at('mark targetOpening');
  if (!targetToo) await markOpening(move);
  await move.at('target active');
  await setHosting(laneOf(target), tenantId, 'active', null, limits.windowLock);
  await move.at('route');
  const refused = await changeRoute(move);
  if (refused) return giveUp(move, new WindowError(refused), { targetToo: true });
  move.log('db.move_switched');
  return finish(move);
}

// ---------- after the switch ----------

/** What `stats.hooks` keeps of a hook's `afterSwitch`: these, or the code of its last throw. */
const WAITING = 'waiting';
const DONE = 'done';

/** What tells how far a move is after its switch. */
type Switched = { row: Pick<Move['row'], 'stats'> };

const afterSwitchOf = ({ row }: Switched): Record<string, string> =>
  (row.stats.hooks as Record<string, string> | undefined) ?? {};

/** Whether everything that follows the switch is done, up to the cleaning. */
export const isFinished = (move: Switched): boolean =>
  move.row.stats.sourceMoved === true &&
  move.row.stats.queueRebuilt === true &&
  Object.values(afterSwitchOf(move)).every((state) => state === DONE);

async function mark(move: Move, stats: object): Promise<void> {
  await saveStats(move.platform, move.id, stats);
  move.row = { ...move.row, stats: { ...move.row.stats, ...stats } };
}

/**
 * Parts 5 and 6 as far as they are not marked: the tenant works on the target already. `sourceLost`: the
 * source is gone for good, so it is told nothing, and its mark stays away (`endLost`).
 */
export async function finish(
  move: Move,
  { sourceLost = false }: { sourceLost?: boolean } = {},
): Promise<Turn> {
  const { limits, row } = move;
  const { tenantId, toDatabaseId } = row;
  if (row.stats.sourceMoved !== true && !sourceLost) {
    await move.at('source moved');
    await move.setSource('moved', toDatabaseId, limits.windowLock);
    await move.at('mark sourceMoved');
    await mark(move, { sourceMoved: true });
  }
  if (row.stats.queueRebuilt !== true) {
    await move.at('queue');
    const failed = await rebuildQueue(move, tenantId);
    if (failed) {
      move.inWindow = false;
      return later(move, failed.code, [failed]);
    }
    await move.at('mark queueRebuilt');
    // In the same update, so that no hook is forgotten by a run that ends here.
    const names = move.hooks.flatMap((hook) => (hook.afterSwitch ? [hook.name] : []));
    const hooks = Object.fromEntries(names.map((name) => [name, WAITING]));
    await mark(move, { queueRebuilt: true, ...(names.length > 0 ? { hooks } : {}) });
  }
  await move.at('hooks afterSwitch');
  const refused: MoveRefusal[] = [];
  for (const [name, state] of Object.entries(afterSwitchOf(move))) {
    if (state === DONE) continue;
    const known = move.hooks.some((hook) => hook.name === name && hook.afterSwitch);
    const failed: MoveRefusal | null = known
      ? await callHooks(move, 'afterSwitch', name)
      : { code: 'hook_missing', message: `this run has no hook "${name}"`, detail: [name] };
    if (failed) {
      move.log('db.move_hook_failed', { hook: name, error: failed.code });
      refused.push(failed);
    }
    await mark(move, { hooks: { ...afterSwitchOf(move), [name]: failed?.code ?? DONE } });
  }
  move.inWindow = false;
  if (refused.length > 0) return later(move, 'hook_failed', refused);
  if (move.row.error !== null) await saveError(move.platform, move.id, null);
  return { next: null, again: false };
}

/**
 * The pointers of the tenant's open events are written again, now in the queue of the target. Both
 * roles, each time: a pointer that is there twice does nothing.
 */
async function rebuildQueue(move: Move, tenantId: string): Promise<MoveRefusal | undefined> {
  const { rebuildPointers } = move.deps;
  for (const role of ['client', 'admin'] as const) {
    let error = 'rebuild_missing';
    try {
      if (rebuildPointers) {
        await rebuildPointers({ tenantId, role });
        continue;
      }
    } catch (thrown) {
      error = codeOf(thrown) ?? 'unexpected';
    }
    move.log('db.move_rebuild_failed', { role, error });
    const code = rebuildPointers ? 'rebuild_failed' : error;
    return { code, message: `the queue was not rebuilt for ${role} (${error})`, detail: [role] };
  }
  return undefined;
}
