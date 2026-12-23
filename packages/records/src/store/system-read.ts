// Reads of records as the system inside a transaction that is already open (docs/contracts/records.md
// §3.5). Only the module `@erp/records/system` exports them: its importers alone may read this way.
import type { TenantReadTx, TenantWriteTx } from '@erp/db';
import type { RecordStore, SchemaView } from '../contract.ts';
import { systemReader } from './computed.ts';

export interface SystemReadCtx {
  /** The transaction the reads run in: the one of a `commitChange`, or of `db.read`. */
  tx: TenantReadTx | TenantWriteTx;
  schema: SchemaView;
  /** The clock of `now` and `today` in a filter; default the real time. */
  now?: () => Date;
}
export type SystemReads = Pick<RecordStore, 'getMany' | 'list' | 'totals'>;

/** No user stands behind these reads: `user.id` in a filter has no value. */
const ACTOR = { userId: null, staffId: null, requestId: 'system-read' };

/**
 * The store's own `getMany`, `list` and `totals` under `systemPolicy()`, on `tx` itself: bound to
 * its tenant, they see the uncommitted rows of the change, open no connection and leave no setting
 * behind. A read the store refuses leaves the transaction usable. A read the database itself fails
 * (a stored date that is no date, a statement stopped by its time limit) does not: the driver then
 * rolls the whole change back at its end with that error, also when the caller caught it.
 *
 * - Nobody's rights are checked. No answer, and nothing worked out from one, may go to a caller
 *   whose right to it nobody checked; that is up to the code that calls this.
 * - The limits of the store hold. `getMany` refuses more than `GET_MANY_IDS_MAX` ids and `list` a
 *   page of more than `LIST_LIMIT_MAX` rows. `totals` does NOT refuse too many groups: it answers
 *   the first `TOTALS_GROUPS_MAX` with `truncated: true`, so a caller must look at `truncated`
 *   before it uses the groups as all there are. A `count` without `groupBy` stops at 10,000 with
 *   `capped: true`; `exactCount: true` asks for the exact one (records.md §6.7). The guard
 *   on large types (records.md §6.13) may refuse or stop a `list` or a `totals` with
 *   `QueryLimitError`.
 * - The reads run one at a time, each in a savepoint that is rolled back after it. Await them before
 *   the next statement on `tx`, and make one `SystemReads` per transaction: a write sent while a
 *   read runs would be rolled back with the read's savepoint, without an error.
 * - A transaction is `READ COMMITTED`: each statement has its own snapshot, so two reads are not one
 *   picture. Another change may commit between them; lock what must not move.
 */
export function systemReads(c: SystemReadCtx): SystemReads {
  const now = c.now ?? (() => new Date());
  return systemReader({ schema: c.schema, actor: ACTOR, now }, c.tx);
}
