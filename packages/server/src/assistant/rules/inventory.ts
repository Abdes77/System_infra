// The rows of `inventory` (packages/api-contract/src/contract/inventory.ts): the warehouses and their
// stock settings. A warehouse is an organisation unit and no record.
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
});
