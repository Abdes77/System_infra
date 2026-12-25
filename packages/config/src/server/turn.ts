// Whose turn it is on a tenant's configuration (review of chain F's repairs 9, S2). The state row's
// lock keeps a record write and a publish apart, but PostgreSQL lets every new `for share` pass a
// `for update` that waits, so imports that overlap would keep a draft save or a publish waiting for
// as long as they run. An advisory lock queues: a shared one asked for after an exclusive one that
// waits gets its turn after it. So the writers of the configuration take it exclusively before the
// state row, and a write that holds a version takes it shared before the same row. The row's lock
// stays what decides; the order is the same everywhere, so the two cannot deadlock.
import type { SqlRunner } from '@erp/db';

const KEY = `hashtextextended('erp.config:' || ($1::uuid)::text, 0)`;
type Tx = SqlRunner & { readonly tenantId: string };

/** Before the state row of the tenant is locked `for update`: the next record write waits. */
export async function takeConfigTurn(tx: Tx): Promise<void> {
  await tx.query(`select pg_advisory_xact_lock(${KEY})`, [tx.tenantId]);
}

/**
 * The published version of the tenant of `tx`, held until the transaction ends: a publish that comes
 * now waits for it, one under way is waited for and the version read is the one it leaves; null for
 * a tenant without a configuration. For short write transactions only (one row of an import): every
 * change of the draft waits as well.
 */
export async function holdPublishedVersion(tx: Tx): Promise<number | null> {
  // `for share` locks above the join, so the turn comes first; a row changed while it was waited
  // for is read again by PostgreSQL before it is locked.
  const rows = await tx.query(
    `select s.published_version
       from (select pg_advisory_xact_lock_shared(${KEY}) offset 0) turn, tenant.config_state s
      where s.tenant_id = $1::uuid
        for share of s`,
    [tx.tenantId],
  );
  return rows[0] ? Number(rows[0].published_version) : null;
}
