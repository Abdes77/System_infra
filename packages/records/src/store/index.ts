// The record store (docs/contracts/records.md §6). Read side: `list`, `get`, `labels`.
import type { RecordStore, RecordStoreDeps } from '../contract.ts';
import { notBuilt } from '../pending.ts';
import { get } from './get.ts';
import { labels } from './labels.ts';
import { list } from './list.ts';

/** records.md §6.1. Totals are built by S018, writes by S019. */
export function createRecordStore(deps: RecordStoreDeps): RecordStore {
  const ctx = {
    db: deps.db,
    schema: deps.schema,
    policy: deps.policy,
    actor: deps.actor,
    now: deps.now ?? (() => new Date()),
  };
  return {
    list: (q) => list(ctx, q),
    get: (typeId, id) => get(ctx, typeId, id),
    labels: (typeId, ids) => labels(ctx, typeId, ids),
    totals: async () => {
      throw notBuilt('store.totals', 'S018');
    },
    create: async () => {
      throw notBuilt('store.create', 'S019');
    },
    update: async () => {
      throw notBuilt('store.update', 'S019');
    },
    remove: async () => {
      throw notBuilt('store.remove', 'S019');
    },
  };
}
