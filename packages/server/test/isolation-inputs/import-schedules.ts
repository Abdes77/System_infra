// Isolation inputs of `importSchedules.*` (K1 case 1 of docs/design/part-09.md section 5): B's
// connection as A is one that does not exist, and so is B's own record type; both are refused before
// any call. `prepare` makes sure A's connection is there (a valid `connections.remove` may have
// deleted it).
import { ensureConnection } from './connections.ts';
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'importSchedules.preview': {
    input: (t) => ({
      connectionId: t.connectionId,
      operation: 'request',
      input: { method: 'GET', path: '/items' },
      rows: { format: 'json', pointer: '/items' },
      mapping: [{ from: '/name', fieldId: t.nameFieldId }],
      typeId: t.sharedTypeId,
    }),
    swap: { connectionId: 'connectionId', sharedTypeId: 'typeId' },
    prepare: ensureConnection,
    // Never 200: the connection's host ends in `.test`, a name the gate calls nowhere, so the valid
    // call passes the judge of the definition and is refused at the gate (`rows`, `host_blocked`).
    valid: [422],
  },
};
