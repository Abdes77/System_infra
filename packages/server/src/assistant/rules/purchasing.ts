// The rows of `purchasing` (packages/api-contract/src/contract/purchasing.ts): what a purchase order
// comes to, its placing, closing and cancelling, and the receipts of its goods.
import { defineRules } from './registry.ts';

/** The money in a member of the input, or null when the call names none that can be read. */
function moneyIn(input: unknown, member: string): { amount: number; currency: string } | null {
  const money = (input as Record<string, { amount?: unknown; currency?: unknown } | undefined>)[
    member
  ];
  return typeof money?.amount === 'number' && typeof money.currency === 'string'
    ? { amount: money.amount, currency: money.currency }
    : null;
}

defineRules('purchasing', {
  // It names lines by their id and not by their type, and holds amounts of the order.
  'orders.calculate': {
    class: 'read',
    about:
      'Shows what a purchase order comes to: the net of each line and their sum, and for a draft what stands against these amounts.',
    words: ['purchase order total', 'order amount', 'check the purchase order', 'inköpsorder'],
    grounds: 'overflow',
  },
  // A placed order has its number and commits the workspace to buy; its lines never change again. The
  // placing is refused when the total is another one by then, but only when the call names it:
  // without it there is no card, so nobody confirms an amount they did not see.
  'orders.place': {
    class: 'always',
    about:
      'Places a draft purchase order for good: it gets its number, and its goods can then be received. Needs expectedTotal, the total worked out before.',
    words: ['order from the supplier', 'send the order', 'confirm the purchase', 'beställ'],
    repeat: 'command',
    ids: { id: 'purchaseOrder' },
    card: async (_ctx, input, tools) => {
      const value = moneyIn(input, 'expectedTotal') ?? tools.hide();
      return {
        rows: [{ labelKey: 'assistant:card.expectedTotal', type: 'money', value }],
        used: ['expectedTotal'],
      };
    },
  },
  // Nothing opens a closed line again.
  'orders.close': {
    class: 'always',
    about:
      'Closes a placed purchase order, or only the lines named in lineIds: what is not received yet is expected no more.',
    words: ['no more deliveries', 'close the remaining lines', 'short delivery', 'avsluta order'],
    repeat: 'command',
    ids: { id: 'purchaseOrder', lineIds: 'purchaseOrderLine' },
  },
  // Only while nothing was received or invoiced on it.
  'orders.cancel': {
    class: 'always',
    about:
      'Cancels a placed purchase order for good, as long as nothing was received or invoiced on it.',
    words: ['take back the order', 'stop the purchase', 'makulera order', 'avbeställ'],
    repeat: 'command',
    ids: { id: 'purchaseOrder' },
  },
  // It makes a draft and its lines, a write no switch of the records covers.
  'receipts.fromOrder': {
    class: 'always',
    about:
      'Makes a draft goods receipt from a placed purchase order, with a line for everything not received yet.',
    words: ['goods arrived', 'receive the order', 'new delivery', 'inleverans'],
    repeat: 'command',
    ids: { orderId: 'purchaseOrder' },
  },
  // A posted receipt has its number and is counted on its order; only a reversal corrects it.
  'receipts.post': {
    class: 'always',
    about:
      'Posts a draft goods receipt for good: it gets its number, and its goods count as received on the order.',
    words: ['book the delivery', 'confirm the receipt', 'goods received', 'bokför inleverans'],
    repeat: 'command',
    ids: { id: 'purchaseReceipt' },
  },
  'receipts.reverse': {
    class: 'always',
    about:
      'Reverses a posted goods receipt for good: its goods no longer count as received on the order.',
    words: ['wrong delivery', 'undo the receipt', 'goods sent back', 'ångra inleverans'],
    repeat: 'command',
    ids: { id: 'purchaseReceipt' },
  },
});
