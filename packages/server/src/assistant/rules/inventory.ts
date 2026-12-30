// The rows of `inventory` (packages/api-contract/src/contract/inventory.ts): the warehouses and their
// stock settings, and the stock moves. A warehouse is an organisation unit and no record; a move, its
// lines, the products and the balances are.
import { defineRules } from './registry.ts';

defineRules('inventory', {
  'warehouses.list': {
    class: 'read',
    about:
      'Lists the warehouses with the legal entity that owns their stock, their address and whether stock may go below zero.',
    words: ['warehouse', 'stock', 'inventory', 'lager', 'lagerställe'],
    grounds: 'none',
  },
  // It says whose books the stock belongs to. The version read makes a second call a conflict, also
  // one that named none for a warehouse that was not set up.
  'warehouses.set': {
    class: 'always',
    about:
      'Sets a warehouse up, or changes its legal entity, its address and whether its stock may go below zero.',
    words: ['warehouse', 'set up', 'negative stock', 'inventory', 'lager', 'lagerställe'],
    repeat: 'safe',
    ids: { orgUnitId: 'unit', legalEntityId: 'entity' },
  },
  // It holds the ids of lines and what is on hand, without the types of the records they are of.
  'moves.preview': {
    class: 'read',
    about:
      'Shows what posting a stock move would do to the stock and its value, and what stands in the way of posting it.',
    words: [
      'stock move',
      'receipt',
      'transfer',
      'on hand',
      'inventory',
      'lagerrörelse',
      'inleverans',
    ],
    grounds: 'overflow',
  },
});
