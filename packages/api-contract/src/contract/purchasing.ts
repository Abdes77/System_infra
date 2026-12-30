// `purchasing`: purchase orders and goods receipts of part 17 (docs/design/part-17.md 4.2). Every
// procedure needs the feature `purchasing.orders` (else NOT_FOUND). The group is made of member
// objects: a track that adds to it brings its members from a file of its own
// (`purchasing-<subject>.ts`) and names them in `purchasing` below.
import { procedure } from '../meta.ts';
import {
  purchasingOrdersCalculateInputSchema,
  purchasingOrdersCalculateOutputSchema,
} from '../schemas/purchasing.ts';

const core = { feature: 'purchasing.orders', scope: 'tenant' } as const;

const orders = {
  /**
   * The net of each line of a draft order, their sum and every issue that stands against these
   * figures, or those a placed or cancelled order has. A placing refuses more: a missing date, a
   * supplier that is none, a closed period. `NOT_FOUND` for an order the caller may not read, and
   * with the reason `purchasing_not_installed` where the workspace has no purchasing types;
   * `FORBIDDEN` when a figure, or a value it is made of, is hidden from the caller. Writes nothing.
   */
  calculate: procedure({ ...core, effect: 'read' })
    .input(purchasingOrdersCalculateInputSchema)
    .output(purchasingOrdersCalculateOutputSchema),
};

export const purchasing = { orders };
