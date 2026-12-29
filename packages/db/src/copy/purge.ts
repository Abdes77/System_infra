// The purge of the copy a move leaves behind (docs/design/part-30.md 2.21, "Cleaning" and "Abort"):
// it deletes every row of one tenant in one named database, and only while the tenant lives in
// another one. The batch deletion of `../purge.ts` is not for a move: it acts in the database the
// tenant lives in now, after the switch the one with the live rows. So this file opens the database
// it is given and calls the owner functions there.
//
// Each batch reads both conditions again, under locks that keep them true until it has committed:
//   1. on the platform database a share lock on the tenant's row: the switch of a move updates that
//      row and waits, so the route stays as it was read;
//   2. on the emptied database the tenant's lock, alone, as `setHosting` takes it: the hosting row
//      stays as the next statement reads it, and no write of the tenant is open;
//   3. the delete, in the transaction of 2;
//   4. the platform transaction is shown to be open still, then the database commits, then the platform.
// A lost connection undoes the batch, or, at the end, leaves it done; both are right.
//
// A pass begins with a look (`look`): one statement, under the same locks and conditions as a
// batch, names the tables that hold a row of the tenant, and only those get batches. So a table without
// one costs no round trips, and the last look sees every table empty at one moment, with no write open.
import { setTimeout as delay } from 'node:timers/promises';
import type { SqlRunner } from '../contract.ts';
import type { Env } from '../env.ts';
import { tablesWithRows } from './bulk.ts';
import type { HostingState } from './hosting.ts';
import { openCopySide, openPlatformLane } from './open.ts';
import type { TableName } from './policies.ts';
import { readTenant, writeTenant } from './session.ts';

/** The hosting state of a copy that may go: left by a switch, or never switched to. */
const EXPECTED = ['moved', 'incoming'] as const satisfies readonly HostingState[];

export interface EmptyTenantOptions {
  /** The database to empty. It is not the one the tenant lives in, or nothing is deleted. */
  databaseId: string;
  tenantId: string;
  /** What the tenant's hosting row there must be: `moved` to clean up, `incoming` to abort. */
  expect: (typeof EXPECTED)[number];
  env: Env;
  /** The most rows of one batch, 1 to 10,000. Default 1,000. */
  limit?: number;
  /** Longest wait for a lock at a time, 1 ms or more; then the batch is tried again. Default 5 s. */
  lockMs?: number;
  /** Stops before the next batch: the purge rejects with the signal's reason. */
  signal?: AbortSignal;
  /** Awaited before each table, by its name in schema `tenant`; a throw stops the purge there. */
  beforeTable?: (name: string) => Promise<void> | void;
}

export type MoveSafetyCode = 'lives_here' | 'tenant_unknown' | 'state_differs' | 'own_id_differs';

/** What a batch found; a field it did not come to read is left out. */
interface Found {
  /** The database the registry names; null when it does not have the tenant. */
  livesIn: string | null;
  /** The id the opened database has for itself; null when it has none. */
  ownId?: string | null;
  /** The tenant's hosting state there; null when it has no row. */
  state?: HostingState | null;
}

const told = (value: string | null | undefined): string =>
  value === undefined ? 'not read' : (value ?? 'none');

/** The rows may be live. Nothing of the batch was deleted; a person has to look. */
export class MoveSafetyError extends Error {
  readonly code: MoveSafetyCode;
  readonly databaseId: string;
  readonly tenantId: string;
  readonly expect: EmptyTenantOptions['expect'];
  readonly livesIn: Found['livesIn'];
  readonly ownId: Found['ownId'];
  readonly state: Found['state'];
  constructor(
    code: MoveSafetyCode,
    { databaseId, tenantId, expect }: EmptyTenantOptions,
    { livesIn, ownId, state }: Found,
  ) {
    super(
      `nothing more was deleted of tenant ${tenantId} in ${databaseId} (${code}): it lives in ` +
        `${told(livesIn)}, the database's own id is ${told(ownId)}, the hosting state there is ` +
        `${told(state)}, expected ${expect}`,
    );
    this.name = 'MoveSafetyError';
    this.code = code;
    this.databaseId = databaseId;
    this.tenantId = tenantId;
    this.expect = expect;
    this.livesIn = livesIn;
    this.ownId = ownId;
    this.state = state;
  }
}

const LIMIT = 1_000;
const MOST = 10_000;
const LOCK_MS = 5_000;
/** Between two tries, in which no lock is held. */
const PAUSE_MS = 250;
const LOCK_NOT_AVAILABLE = '55P03';

/**
 * Runs `fn` while the tenant's platform row is locked, so no switch of the tenant commits meanwhile.
 * `stillHeld` rejects when the lock is gone; `fn` calls it last, before it commits.
 */
async function whileElsewhere<T>(
  platform: SqlRunner,
  options: EmptyTenantOptions,
  fn: (livesIn: string, stillHeld: () => Promise<void>) => Promise<T>,
): Promise<T> {
  const { databaseId, tenantId, lockMs = LOCK_MS } = options;
  try {
    await platform.query('begin');
    await platform.query(
      `select set_config('app.tenant_id', $1, true), set_config('lock_timeout', $2, true)`,
      [tenantId, `${lockMs}ms`],
    );
    const [row] = await platform.query<{ livesIn: string }>(
      'select database_id as "livesIn" from platform.tenants where id = $1::uuid for share',
      [tenantId],
    );
    if (!row) throw new MoveSafetyError('tenant_unknown', options, { livesIn: null });
    const { livesIn } = row;
    if (livesIn === databaseId) throw new MoveSafetyError('lives_here', options, { livesIn });
    const result = await fn(livesIn, async () => {
      // The setting is local to the transaction, as the lock is.
      const [open] = await platform.query<{ tenant: string | null }>(
        `select current_setting('app.tenant_id', true) as tenant`,
      );
      if (open?.tenant !== tenantId) throw new Error('purge: the platform transaction has ended');
    });
    await platform.query('commit');
    return result;
  } catch (error) {
    // A rollback that fails means the connection is gone, and the lock with it.
    await platform.query('rollback').catch(() => {});
    throw error;
  }
}

/** What is done in the emptied database while both conditions hold. */
type Work<T> = (tx: SqlRunner) => Promise<T>;

/** One transaction in the emptied database: reads both conditions under their locks, then does `work`. */
const whileMayGo = <T>(
  platform: SqlRunner,
  lane: SqlRunner,
  options: EmptyTenantOptions,
  work: Work<T>,
): Promise<T> =>
  whileElsewhere(platform, options, (livesIn, stillHeld) => {
    const { databaseId, tenantId, expect, lockMs = LOCK_MS } = options;
    return writeTenant(lane, tenantId, async (tx) => {
      await tx.query(`select set_config('lock_timeout', $1, true)`, [`${lockMs}ms`]);
      await tx.query(
        `select pg_advisory_xact_lock(hashtextextended('erp:hosting:' || $1::uuid::text, 0))`,
        [tenantId],
      );
      // A statement after the lock, so it sees what was committed while it waited.
      const [here] = await tx.query<{ ownId: string | null; state: HostingState | null }>(
        `select (select value from hosting.settings where key = 'database_id') as "ownId",
                (select state from hosting.tenants where tenant_id = $1::uuid) as state`,
        [tenantId],
      );
      const found = { livesIn, ownId: here?.ownId ?? null, state: here?.state ?? null };
      if (found.ownId !== databaseId) throw new MoveSafetyError('own_id_differs', options, found);
      if (found.state !== expect) throw new MoveSafetyError('state_differs', options, found);
      const result = await work(tx);
      await stillHeld();
      return result;
    });
  });

/** One batch of one table; answers how many rows it deleted. */
const deleteBatch =
  ({ tenantId, limit = LIMIT }: EmptyTenantOptions, table: string): Work<number> =>
  async (tx) => {
    const [gone] = await tx.query<{ rows: number }>(
      'select tenant_fn.purge_tenant_batch($1::uuid, $2::text, $3::int4) as rows',
      [tenantId, table, limit],
    );
    return Number(gone?.rows);
  };

/** Which of these tables of schema `tenant` hold a row of the tenant, all at one moment. */
const look =
  (
    { tenantId, lockMs = LOCK_MS }: EmptyTenantOptions,
    tables: readonly string[],
  ): Work<ReadonlySet<string>> =>
  (tx) =>
    tablesWithRows(
      tx,
      tenantId,
      tables.map((name): TableName => `tenant.${name}`),
      lockMs,
    );

/** `whileMayGo`, again and again until it gets its locks or the signal stops it. */
async function whenFree<T>(
  platform: SqlRunner,
  lane: SqlRunner,
  options: EmptyTenantOptions,
  work: Work<T>,
): Promise<T> {
  const { signal } = options;
  for (;;) {
    signal?.throwIfAborted();
    try {
      return await whileMayGo(platform, lane, options, work);
    } catch (error) {
      if ((error as { code?: unknown } | null)?.code !== LOCK_NOT_AVAILABLE) throw error;
    }
    // An abort ends the pause; the next turn throws its reason.
    await delay(PAUSE_MS, undefined, { signal }).catch(() => {});
  }
}

/**
 * Deletes every row of the tenant in schema `tenant` of `databaseId`, until a look at all its tables
 * found none; answers how many rows went from each. Throws `MoveSafetyError` as soon as the
 * tenant lives there, or its hosting row there is not `expect`. After a stop or any error it can be
 * called again and goes on. Its hosting row, its queue and the ledger of its generated tables stay.
 */
export async function emptyTenant(options: EmptyTenantOptions): Promise<Record<string, number>> {
  const { databaseId, tenantId, expect, env, limit = LIMIT, beforeTable, signal } = options;
  const { lockMs = LOCK_MS } = options;
  if (!EXPECTED.includes(expect)) {
    throw new TypeError(`emptyTenant: expect is one of ${EXPECTED.join(', ')}`);
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > MOST) {
    throw new TypeError(`emptyTenant: the limit is a whole number from 1 to ${MOST}`);
  }
  // 0 would be no limit at all: a batch would wait without end, with the route locked.
  if (!Number.isInteger(lockMs) || lockMs < 1) {
    throw new TypeError('emptyTenant: lockMs is a whole number of milliseconds, 1 or more');
  }
  const platform = await openPlatformLane(env);
  try {
    const side = await openCopySide(databaseId, env, 1);
    try {
      const lane = side.lanes[0] as SqlRunner;
      const gone: Record<string, number> = {};
      for (;;) {
        // In every pass: the tenant's record types may have got tables of their own meanwhile.
        const order = await readTenant(lane, tenantId, (tx) =>
          tx.query<{ name: string }>('select t as name from tenant_fn.purge_order() t'),
        );
        const tables = order.map(({ name }) => name);
        const held = await whenFree(platform.runner, lane, options, look(options, tables));
        for (const name of tables) {
          await beforeTable?.(name);
          signal?.throwIfAborted();
          gone[name] ??= 0;
          if (!held.has(`tenant.${name}`)) continue;
          let rows: number;
          do {
            rows = await whenFree(platform.runner, lane, options, deleteBatch(options, name));
            gone[name] += rows;
          } while (rows === limit);
        }
        if (held.size === 0) return gone;
      }
    } finally {
      await side.close();
    }
  } finally {
    await platform.close();
  }
}
