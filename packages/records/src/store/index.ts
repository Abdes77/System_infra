// The record store (docs/contracts/records.md §6). Read side: `list`, `get`, `labels`, `totals`; write side: `create`, `update`, `remove`.
import type { RecordStore, RecordStoreDeps } from '../contract.ts';
import { get } from './get.ts';
import { labels } from './labels.ts';
import { list } from './list.ts';
import { totals } from './totals.ts';
import { create, remove, update } from './write.ts';

/** records.md §6.1. */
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
    // Stub of docs/contracts/permissions.md §5; built by step S022.
    getMany: async () => {
      throw new Error('@erp/records: getMany is not built yet (step S022)');
    },
    totals: (q) => totals(ctx, q),
    create: (typeId, input) => create(ctx, typeId, input),
    update: (typeId, id, input) => update(ctx, typeId, id, input),
    remove: (typeId, id, input) => remove(ctx, typeId, id, input),
  };
}
