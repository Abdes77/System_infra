// The rows of `purchasing` (packages/api-contract/src/contract/purchasing.ts): what a purchase order
// comes to.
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
});
