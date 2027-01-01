// Owner tools keep off a tenant that is being moved (track TS6D, docs/design/part-30.md 2.20 and
// 2.21). `hosting.enter` lets the migrator pass, and the migrator writes no change-log row, so what
// such a tool writes in a moving tenant is seen neither by the read-only window nor by the
// catch-up. Each tool therefore asks here before it writes.
//
// `pnpm db:logs switch` (logs-switch.ts), `pnpm db:storage revert` and `pnpm feed:reset` (tools/db),
// `pnpm portal:end-links` (tools/portal), `tools/config/storage.ts` and `tools/money/default-entities.ts`
// write one tenant at a time, each under
// `withToolLocks`: the advisory lock `erp:tenant-tools:<tenant>` of the platform database, shared,
// so no tool waits for another. A move takes it exclusively while it stores the state `copying` or
// `read_only` (`setState` of copy/rows.ts), until its commit: a tool that has the lock keeps the
// move out of that state, and one that gets it later sees the state. The order of the locks is
// `erp:move:<id>`, `erp:online:meta`, `erp:tenant-tools:<tenant>`, then those of the tenant
// database (`erp:hosting:<tenant>`); a tool takes the third only, before any lock of the tenant
// database.
// `pnpm db:online` (online.ts) and the hourly phase of the generated migrations
// (generated/apply.ts) hold a lock of their own and only read the moves here.
//
// `tools/db/test/migrator-writers.test.ts` fails for a new place that opens a tenant as the migrator and
// neither asks here nor stands in its list with a reason.
//
// Not exported from the package entry: owner code imports it by path.
import type postgres from 'postgres';
import type { MoveState, Row, SqlRunner } from './contract.ts';
import { type Env, loadDbEnv } from './env.ts';
import { assertLockHolder, connect } from './migrate.ts';

/** The states of a move in which rows of its tenant are copied, compared or switched. */
export const MOVING_STATES = [
  'copying',
  'ready',
  'read_only',
  'verifying',
  'switching',
] as const satisfies readonly MoveState[];
/** Those of its window: the tenant is read-only and both copies must stay equal. */
export const WINDOW_STATES = [
  'read_only',
  'verifying',
  'switching',
] as const satisfies readonly MoveState[];

export interface MoveInProgress {
  /** The move's id (`platform.tenant_moves`). */
  id: string;
  tenantId: string;
  state: (typeof MOVING_STATES)[number];
}

/**
 * The moves in one of `MOVING_STATES`, of every tenant or of one, by id. `platform` is a
 * connection to the platform database that may read `platform.tenant_moves` (the migrator). A
 * platform database that does not have the table yet has no move.
 */
export async function movesInProgress(
  platform: SqlRunner,
  tenantId?: string,
): Promise<MoveInProgress[]> {
  const [table] = await platform.query<{ present: boolean }>(
    `select to_regclass('platform.tenant_moves') is not null as present`,
  );
  if (!table?.present) return [];
  const rows = await platform.query<{ id: string; tenant_id: string; state: string }>(
    `select m.id::text as id, m.tenant_id::text as tenant_id, m.state
       from platform.tenant_moves m
      where m.state in ('${MOVING_STATES.join("', '")}')
        and ($1::uuid is null or m.tenant_id = $1::uuid)
      order by m.id`,
    [tenantId ?? null],
  );
  return rows.map((r) => ({
    id: r.id,
    tenantId: r.tenant_id,
    state: r.state as MoveInProgress['state'],
  }));
}

/** A `postgres` connection, or a transaction on one, as the `SqlRunner` that `movesInProgress` takes. */
export function platformRunner(sql: Pick<postgres.Sql, 'unsafe'>): SqlRunner {
  return {
    async query<R extends Row = Row>(text: string, params: readonly unknown[] = []) {
      const rows = await sql.unsafe(text, params as never[]);
      return rows.map((row) => ({ ...row })) as unknown as R[];
    },
  };
}

/** Why a tool leaves a tenant alone, in one line. */
export const movingReason = (move: MoveInProgress): string =>
  `its move ${move.id} is in state ${move.state}; run this again when the move has ended`;

/** How long a tool, and a move, try for the lock of a tenant that the other side holds. */
export const TOOL_LOCK_MS = 10_000;
const TOOL_LOCK_POLL_MS = 100;
/** The key of the lock of the tenant whose id is the SQL text `tenant`. */
export const toolLockKey = (tenant: string): string =>
  `hashtextextended('erp:tenant-tools:' || ${tenant}, 0)`;

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/**
 * Runs `attempt` until it answers true, for at most `ms`, and answers whether it did. Both sides ask
 * for the lock like this, in short statements: one that waited inside a lock statement would keep a
 * snapshot, and could be half of a deadlock.
 */
export async function tryFor(ms: number, attempt: () => Promise<boolean>): Promise<boolean> {
  const started = Date.now();
  while (!(await attempt())) {
    if (Date.now() - started >= ms) return false;
    await sleep(TOOL_LOCK_POLL_MS);
  }
  return true;
}

export interface ToolLockOptions {
  /** The states of a move in which the tool leaves the tenant alone (default `MOVING_STATES`). */
  refusing?: readonly MoveState[];
  /** Default `TOOL_LOCK_MS`. */
  lockMs?: number;
}

/** Why a tenant was left alone; `move` is null when a move held the lock for the whole limit. */
export interface ToolRefusal {
  move: MoveInProgress | null;
  reason: string;
}

/**
 * Writes one tenant while no move of it can begin to copy or to close its window: takes the lock,
 * looks for the move after that, and calls `write` unless there is one that refuses the tool. The
 * lock is let go when `write` has ended, however it ended. `assertHeld` throws when the connection
 * that took the lock is gone, and the lock with it: a write of several transactions calls it before
 * each one, and it is called once more after `write`.
 */
export type GuardedWrite = <T>(
  tenantId: string,
  write: (assertHeld: () => Promise<void>) => Promise<T>,
) => Promise<{ refused: ToolRefusal } | { refused: null; result: T }>;

/**
 * Runs `fn` with a `GuardedWrite` on one platform connection of the migrator, which opens at the
 * first tenant and closes when `fn` has ended. `fn` writes one tenant after the other.
 */
export async function withToolLocks<R>(
  env: Env,
  { refusing = MOVING_STATES, lockMs = TOOL_LOCK_MS }: ToolLockOptions,
  fn: (guarded: GuardedWrite) => Promise<R>,
): Promise<R> {
  let connection: postgres.Sql | undefined;
  const guarded: GuardedWrite = async (tenantId, write) => {
    connection ??= connect(loadDbEnv('migrator', env).platformUrl);
    const platform = platformRunner(connection);
    let holder = 0;
    const taken = await tryFor(lockMs, async () => {
      const [row] = await platform.query<{ ok: boolean; backend: number }>(
        `select pg_try_advisory_lock_shared(${toolLockKey('$1::text')}) as ok,
                pg_backend_pid() as backend`,
        [tenantId],
      );
      holder = Number(row?.backend);
      return row?.ok === true;
    });
    if (!taken) {
      const reason = 'a move of it is beginning; run this again when the move has ended';
      return { refused: { move: null, reason } };
    }
    const assertHeld = async (): Promise<void> => {
      try {
        const [row] = await platform.query('select pg_backend_pid() as backend');
        assertLockHolder(holder, row?.backend);
      } catch (cause) {
        throw new Error(
          `the lock that keeps a move off tenant ${tenantId} was lost with its connection; run this again`,
          { cause },
        );
      }
    };
    try {
      const [move] = await movesInProgress(platform, tenantId);
      if (move && refusing.includes(move.state)) {
        return { refused: { move, reason: movingReason(move) } };
      }
      const result = await write(assertHeld);
      await assertHeld();
      return { refused: null, result };
    } finally {
      // When this fails the connection is gone, and the lock with it.
      await platform
        .query(`select pg_advisory_unlock_shared(${toolLockKey('$1::text')})`, [tenantId])
        .catch(() => {});
    }
  };
  try {
    return await fn(guarded);
  } finally {
    await connection?.end({ timeout: 5 });
  }
}
