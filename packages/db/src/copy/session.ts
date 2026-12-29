// The transactions of a tenant move (docs/design/part-30.md 2.19): every statement the copy engine
// runs on a tenant database goes through `readTenant` or `writeTenant`. Both set the moving tenant
// before anything else, so row-level security keeps the statement inside that tenant: it hides
// the rows of a neighbour and refuses to write one (`42501`), in replica mode too. The engine
// works on connections it is given; this file opens none.
import type { Row, SqlRunner } from '../contract.ts';

/** One database of a move, with the connections the engine may use there. */
export interface CopySide {
  readonly databaseId: string;
  /** Each lane is one dedicated connection of `erp_migrator`, never a pool. */
  readonly lanes: readonly SqlRunner[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Local to the transaction. The output settings make the text of a value the same on both sides.
const SETTINGS = `select set_config('app.tenant_id', $1, true),
  set_config('TimeZone', 'UTC', true), set_config('DateStyle', 'ISO', true),
  set_config('IntervalStyle', 'postgres', true), set_config('extra_float_digits', '3', true)`;
// Triggers and foreign keys do not fire: the target gets the rows as they are, in any table order.
const REPLICA = 'set local session_replication_role = replica';
// The last statement before the commit. It fails when a statement failed and `fn` swallowed the
// error (the commit would roll back without a word), and finds no tenant when the transaction ended
// early (`fn` ended it, or the connection was lost and opened again).
const STILL_OPEN = `select current_setting('app.tenant_id', true) as tenant`;

// The lanes with an open transaction, and the runners given to their `fn`: a second call on either
// would send `begin` into that transaction and commit it half way.
const busy = new WeakSet<SqlRunner>();

async function transaction<T>(
  lane: SqlRunner,
  tenantId: string,
  opening: readonly { text: string; params?: readonly unknown[] }[],
  fn: (tx: SqlRunner) => Promise<T>,
): Promise<T> {
  if (busy.has(lane)) {
    throw new Error('copy session: the lane has an open transaction; use one lane per transaction');
  }
  busy.add(lane);
  let open = true;
  const tx: SqlRunner = {
    async query<R extends Row = Row>(text: string, params?: readonly unknown[]): Promise<R[]> {
      if (!open) throw new Error('copy session: the transaction has ended');
      return lane.query<R>(text, params);
    },
  };
  busy.add(tx);
  try {
    for (const { text, params } of opening) await lane.query(text, params);
    const result = await fn(tx);
    open = false;
    const [row] = await lane.query<{ tenant: string | null }>(STILL_OPEN);
    if (row?.tenant !== tenantId) {
      throw new Error('copy session: the transaction ended before its commit');
    }
    await lane.query('commit');
    return result;
  } catch (error) {
    open = false;
    // A rollback that fails means the connection is gone, and the transaction with it.
    await lane.query('rollback').catch(() => {});
    throw error;
  } finally {
    busy.delete(tx);
    busy.delete(lane);
  }
}

/**
 * Reads the source and the target at once, each on a lane of its own; one after the other where both
 * are the same lane. It ends when both have ended, so that no lane is still busy then.
 */
export async function readBoth<A, B>(
  [source, fromSource]: readonly [SqlRunner, (lane: SqlRunner) => Promise<A>],
  [target, fromTarget]: readonly [SqlRunner, (lane: SqlRunner) => Promise<B>],
): Promise<[A, B]> {
  if (source === target) return [await fromSource(source), await fromTarget(target)];
  const both = [fromSource(source), fromTarget(target)] as const;
  await Promise.allSettled(both);
  return Promise.all(both);
}

function assertTenantId(tenantId: string): void {
  if (typeof tenantId !== 'string' || !UUID.test(tenantId)) {
    throw new TypeError('copy session: the tenant id is not a UUID');
  }
}

/** Runs `fn` in one read-only transaction that sees the rows of `tenantId` only. */
export async function readTenant<T>(
  lane: SqlRunner,
  tenantId: string,
  fn: (tx: SqlRunner) => Promise<T>,
): Promise<T> {
  assertTenantId(tenantId);
  const opening = [{ text: 'begin read only' }, { text: SETTINGS, params: [tenantId] }];
  return transaction(lane, tenantId, opening, fn);
}

/**
 * Runs `fn` in one transaction in replica mode that sees and writes the rows of `tenantId` only.
 * It commits when `fn` resolves; any error rolls it back and is thrown on.
 */
export async function writeTenant<T>(
  lane: SqlRunner,
  tenantId: string,
  fn: (tx: SqlRunner) => Promise<T>,
): Promise<T> {
  assertTenantId(tenantId);
  const opening = [{ text: 'begin' }, { text: SETTINGS, params: [tenantId] }, { text: REPLICA }];
  return transaction(lane, tenantId, opening, fn);
}
