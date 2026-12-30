// Isolation inputs of part 17 (docs/design/part-17.md 4.2), used by the generated suite of the
// tenant API (isolation/procedures.test.ts): the procedures of `purchasing.*`, with tenant B's order
// id in place of A's. The world's order is a draft, which a calculation does not use up.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'purchasing.orders.calculate': {
    input: (t) => ({ id: t.purchaseOrderId }),
    swap: { purchaseOrderId: 'purchaseOrderId' },
  },
};
