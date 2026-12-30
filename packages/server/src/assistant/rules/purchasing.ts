// The rows of `purchasing` (packages/api-contract/src/contract/purchasing.ts): what a purchase order
// comes to, its placing, closing and cancelling.
import { defineRules } from './registry.ts';

defineRules('purchasing', {
  // It names lines by their id and not by their type, and holds amounts of the order.
  'orders.calculate': {
    class: 'read',
    about:
      'Shows what a purchase order comes to: the net of each line and their sum, and for a draft what stands against these amounts.',
    words: ['purchase order total', 'order amount', 'check the purchase order', 'inköpsorder'],
    grounds: 'overflow',
  },
  // A placed order has its number and commits the workspace to buy; its lines never change again.
  'orders.place': {
    class: 'always',
    about:
      'Places a draft purchase order for good: it gets its number, and its goods can then be received.',
    words: ['order from the supplier', 'send the order', 'confirm the purchase', 'beställ'],
    repeat: 'command',
    ids: { id: 'purchaseOrder' },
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
});
