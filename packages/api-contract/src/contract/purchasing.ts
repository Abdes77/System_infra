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
  purchasingReceiptsFromOrderInputSchema,
  purchasingReceiptsFromOrderOutputSchema,
  purchasingReceiptsPostInputSchema,
  purchasingReceiptsPostOutputSchema,
  purchasingReceiptsReverseInputSchema,
  purchasingReceiptsReverseOutputSchema,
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
   * caller, and `hidden_field` at `expectedTotal` when the total is and the state is not. Who may not
   * see the state gets `hidden_field` at `id` for every refusal of the order, another version or
   * total, a right that is missing on this order alone and the command id too; so does who
   * sees it, where another state of an order or a receipt is hidden from them and their right `post`
   * goes by a field that is hidden too. A refused placing uses no number up.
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
   * `not_placed`, and `unknown_line` at `lineIds.<i>`.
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

const receipts = {
  /**
   * Makes a draft receipt of a placed order, with a line for everything still open on it, and answers
   * its id; the same `commandId` again answers the same id, whatever became of the draft.
   * `NOT_FOUND` for an order the caller may not read; `FORBIDDEN` without the right to create the
   * receipt and its lines, or when something it takes over from the order is hidden from the caller;
   * `VALIDATION` at `orderId`: `order_not_open`, `nothing_open`, or `hidden_field` alone, which also
   * stands for a `FORBIDDEN` that only an open order gets as far as when its state is hidden.
   */
  fromOrder: procedure({ ...core, effect: 'change' })
    .input(purchasingReceiptsFromOrderInputSchema)
    .output(purchasingReceiptsFromOrderOutputSchema),

  /**
   * Posts a draft receipt: it gets the next number of the order's company, and its goods count as
   * received on the order. Answers the record as the caller may see it; the same `commandId` again
   * answers it anew and changes nothing. Refused as `orders.place`, with `unknown_order` when its
   * order is gone or the caller may not read it, `order_not_open`, and `over_receipt` with what is
   * still `available`. `CONFLICT` `stale_version` also when `expectedLines` is given and the receipt
   * has other lines, order lines or quantities by now: a line saved by somebody else does not raise
   * the version of the receipt. `hidden_field` at `expectedLines` when any of them is hidden from
   * the caller, and at `lines.<id>.order_line` when the goods of the order line are, which a posting
   * copies onto the receipt line, or at `order` when the receipt would show the company or supplier
   * that is hidden from the caller on the order. Who may not see the state of the receipt gets
   * `hidden_field` at `id` for every refusal of it, as for an order; who may not see that of the order,
   * for every one that only an open order gets as far as, other lines than shown too. A refused posting
   * uses no number up.
   */
  post: procedure({ ...core, effect: 'change' })
    .input(purchasingReceiptsPostInputSchema)
    .output(purchasingReceiptsPostOutputSchema),

  /**
   * Reverses a posted receipt for good: its goods are open on the order again, or cancelled when the
   * order was closed. It keeps its number. Refused as `post`, with `not_posted`, `already_reversed`,
   * and `already_invoiced` with what is `available`.
   */
  reverse: procedure({ ...core, effect: 'change' })
    .input(purchasingReceiptsReverseInputSchema)
    .output(purchasingReceiptsReverseOutputSchema),
};

export const purchasing = { orders, receipts };
