// Owner tools keep off a tenant that is being moved (track TS6D, docs/design/part-30.md 2.20 and
// 2.21). `hosting.enter` lets the migrator pass, and the migrator writes no change-log row, so what
// such a tool writes in a moving tenant is seen neither by the read-only window nor by the
// catch-up. Each tool therefore asks here before it writes: `pnpm db:online` (online.ts), `pnpm
// db:logs switch` (logs-switch.ts), `pnpm db:storage revert` and `pnpm feed:reset` (tools/db).
//
// Not exported from the package entry: owner code imports it by path.
import type postgres from 'postgres';
import type { MoveState, Row, SqlRunner } from './contract.ts';
import { type Env, loadDbEnv } from './env.ts';
import { connect } from './migrate.ts';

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

/**
 * Runs `fn` with a lookup of the move in progress of one tenant (null: none), on one platform
 * connection of the migrator that opens at the first lookup and closes when `fn` has ended.
 */
export async function withMoveLookup<T>(
  env: Env,
  fn: (moveOf: (tenantId: string) => Promise<MoveInProgress | null>) => Promise<T>,
): Promise<T> {
  let sql: postgres.Sql | undefined;
  try {
    return await fn(async (tenantId) => {
      sql ??= connect(loadDbEnv('migrator', env).platformUrl);
      const [move] = await movesInProgress(platformRunner(sql), tenantId);
      return move ?? null;
    });
  } finally {
    await sql?.end({ timeout: 5 });
  }
}
