// The rows of `screens` (packages/api-contract/src/contract/screens.ts).
import { defineRules } from './registry.ts';

defineRules('screens', {
  // A block or a filter of the screen can hold the id of a record, a filter's without its type.
  check: {
    class: 'read',
    about: 'Cuts a screen made of blocks to what the user may see now. Nothing is stored.',
    words: ['view', 'dashboard', 'blocks', 'layout'],
    grounds: 'overflow',
  },
});
