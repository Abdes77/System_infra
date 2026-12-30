// Isolation inputs of part 16 (docs/design/part-16.md section 5): the procedures of `inventory.*`
// for the generated suite of the tenant API (isolation/procedures.test.ts), with tenant B's
// warehouse, legal entity and draft of a stock move in place of A's. The cases of their own are in
// isolation/part-16.test.ts. Later steps of part 16 add their procedures here.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'inventory.warehouses.list': { input: () => undefined, swap: {} },
  'inventory.warehouses.set': {
    input: (t) => ({
      orgUnitId: t.warehouseUnitId,
      legalEntityId: t.entityId,
      allowNegative: false,
      expectedVersion: t.warehouseVersion,
    }),
    swap: { warehouseUnitId: 'warehouseUnitId', entityId: 'entityId' },
  },
  'inventory.moves.preview': {
    input: (t) => ({ id: t.moveDraftId }),
    swap: { moveDraftId: 'moveDraftId' },
  },
};
