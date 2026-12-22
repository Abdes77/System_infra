// Isolation inputs of `dataSources.*` (K1 cases 1 and 5 of docs/design/part-09.md section 5): B's
// data source id as A answers NOT_FOUND. `prepare` makes sure the connection A's data source names is
// there (a valid `connections.remove` may have deleted it).
import { ensureConnection } from './connections.ts';
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'dataSources.rows': {
    input: (t) => ({ dataSourceId: t.dataSourceId, params: {} }),
    swap: { dataSourceId: 'dataSourceId' },
    prepare: ensureConnection,
    // Never 200: the connection's host ends in `.test`, a name the gate calls nowhere, so the valid
    // call passes every check of rights and is refused at the gate (`dataSource`, `host_blocked`).
    valid: [422],
  },
};
