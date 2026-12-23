// The record store (docs/contracts/records.md §6). Read side: `list`, `get`, `getMany`, `labels`, `totals`, `computed`, `allows`; write side: `create`, `update`, `remove`, `recompute`; `history` reads what the writes recorded.
// `deps.totals` (design part-06 2.6): the totals memory; `totals` reads it through its key, and a
// write through the store forgets the tenant's entries.
import type { RecordStore, RecordStoreDeps } from '../contract.ts';
import { effectivePolicy } from '../formula/classify.ts';
import { allows } from './actions.ts';
import { readComputed, recomputeJobs } from './computed.ts';
import { get, getMany } from './get.ts';
import { history } from './history.ts';
import { labels } from './labels.ts';
import { list } from './list.ts';
import { totals, totalsKeyPrefix } from './totals.ts';
import { create, remove, update } from './write.ts';

/**
 * records.md §6.1. The store applies `effectivePolicy` to the policy it is given (permissions.md
 * §3.10): a computed field that reads a hidden field is hidden, every computed field read-only.
 */
export function createRecordStore(deps: RecordStoreDeps): RecordStore {
  const ctx = {
    db: deps.db,
    schema: deps.schema,
    policy: effectivePolicy(deps.policy, deps.schema),
    actor: deps.actor,
    now: deps.now ?? (() => new Date()),
    ...(deps.actorOrgUnitId !== undefined ? { actorOrgUnitId: deps.actorOrgUnitId } : {}),
  };
  // A write through this store forgets the tenant's kept totals once it committed, so the next
  // total in this process shows it at once (any type: a read rule may follow a link to it).
  const memory = deps.totals?.memory;
  const prefix = totalsKeyPrefix(deps.db.tenantId);
  const forgetting = async <T>(write: Promise<T>): Promise<T> => {
    const result = await write;
    memory?.forget(prefix);
    return result;
  };
  const store: RecordStore = {
    list: (q) => list(ctx, q),
    get: (typeId, id) => get(ctx, typeId, id),
    labels: (typeId, ids) => labels(ctx, typeId, ids),
    getMany: (typeId, ids) => getMany(ctx, typeId, ids),
    totals: (q, options) => totals(ctx, q, options, deps.totals),
    create: (typeId, input) => forgetting(create(ctx, typeId, input)),
    update: (typeId, id, input) => forgetting(update(ctx, typeId, id, input)),
    remove: (typeId, id, input) => forgetting(remove(ctx, typeId, id, input)),
    history: (typeId, id, options) => history(ctx, typeId, id, options),
    allows: (typeId, action, recordId) => allows(ctx, typeId, action, recordId),
    // The loader reads through this very store, so under the caller's (effective) policy.
    computed: (typeId, ids, fieldIds) => readComputed(ctx, store, typeId, ids, fieldIds),
    // Only the ids this store may read are recomputed; the computation runs as the system.
    recompute: (typeId, ids) => recomputeJobs(ctx, typeId, ids),
  };
  return store;
}
