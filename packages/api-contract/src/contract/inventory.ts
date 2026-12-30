// `inventory`: stock in warehouses (docs/design/part-16.md 4.3). Everything needs the feature
// `inventory.core` (else NOT_FOUND). Every member lists the warehouses; changing their settings
// needs the grant `customize` (else FORBIDDEN).
import { procedure } from '../meta.ts';
import {
  movePreviewInputSchema,
  movePreviewSchema,
  warehouseListSchema,
  warehouseSchema,
  warehouseSetInputSchema,
} from '../schemas/inventory.ts';

const member = { feature: 'inventory.core', scope: 'tenant' } as const;
const admin = { feature: 'inventory.core', scope: 'tenant', grant: 'customize' } as const;

export const inventory = {
  warehouses: {
    /** Every org unit of kind `warehouse`, set up or not, archived ones too. */
    list: procedure({ ...member, effect: 'read' }).output(warehouseListSchema),
    /** `CONFLICT` (reason `version`) when `expectedVersion` is not the stored version. */
    set: procedure({ ...admin, effect: 'change' })
      .input(warehouseSetInputSchema)
      .output(warehouseSchema),
  },
  moves: {
    /**
     * What posting a move the caller may read would do to stock and value, and what stands in its
     * way; of a posted move, what was stored. `NOT_FOUND` with the reason `inventory_not_installed`
     * in a workspace without the stock types.
     */
    preview: procedure({ ...member, effect: 'read' })
      .input(movePreviewInputSchema)
      .output(movePreviewSchema),
  },
};
