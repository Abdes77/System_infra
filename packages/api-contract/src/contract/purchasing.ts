// `purchasing`: purchase orders and goods receipts of part 17 (docs/design/part-17.md 4.2). Every
// procedure needs the feature `purchasing.orders` (else NOT_FOUND). The group is made of member
// objects: a track that adds to it brings its members from a file of its own
// (`purchasing-<subject>.ts`) and names them in `purchasing` below.
import { procedure } from '../meta.ts';
import {
  purchasingOrdersCalculateInputSchema,
  purchasingOrdersCalculateOutputSchema,
  purchasingOrdersCancelInputSchema,
  purchasingOrdersCancelOutputSchema,
  purchasingOrdersCloseInputSchema,
  purchasingOrdersCloseOutputSchema,
  purchasingOrdersPlaceInputSchema,
  purchasingOrdersPlaceOutputSchema,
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

  /**
   * Places a draft order: it gets the next number of its company and its figures, and its lines are
   * open for receipts. Answers the record as the caller may see it; the same `commandId` again
   * answers it anew and changes nothing. `NOT_FOUND` as `calculate`; `FORBIDDEN` without the action
   * `post` of the order's type; `CONFLICT` `stale_version` when the order is not the one the caller
   * saw, and when `expectedTotal` is given and is not what the order comes to now: a line changed by
   * somebody else shows only there, unless the total stays the same. Else `VALIDATION` with every
   * issue of one kind together, `hidden_field` alone when a refusal rests on what is hidden from the
   * caller, and `hidden_field` at `expectedTotal` when the total is and the state is not. A refused
   * placing uses no number up.
   */
  place: procedure({ ...core, effect: 'change' })
    .input(purchasingOrdersPlaceInputSchema)
    .output(purchasingOrdersPlaceOutputSchema),

  /**
   * Closes a placed order, or the lines named: what is still open on them is expected no more. It
   * stays a placed order and ends when no line is open. Nothing open is no refusal: no record
   * changes, and the same `commandId` sent again closes nothing that is open by then. The event
   * `purchasing.order.closed` names in `lineIds` the lines this call closed; when it is empty none
   * was, and only `closed_at` of the order says that the order ended. Refused as `place`, with
   * `not_placed`, and `unknown_line` at `lineIds.<i>`; both are `hidden_field` at `id` for who may not
   * see the state, for only a placed order gets as far as its lines.
   */
  close: procedure({ ...core, effect: 'change' })
    .input(purchasingOrdersCloseInputSchema)
    .output(purchasingOrdersCloseOutputSchema),

  /**
   * Cancels a placed order for good; it keeps its number. Refused as `place`, with `not_placed`,
   * `has_receipts` and `has_invoices`.
   */
  cancel: procedure({ ...core, effect: 'change' })
    .input(purchasingOrdersCancelInputSchema)
    .output(purchasingOrdersCancelOutputSchema),
};

export const purchasing = { orders };
