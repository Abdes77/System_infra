// The rows of `audit` (packages/api-contract/src/contract/audit.ts).
import { defineRules } from './registry.ts';

defineRules('audit', {
  // A row holds ids and values of records of any kind, most without their type.
  list: {
    class: 'read',
    about:
      'Lists who changed or opened what in the workspace, newest first, by time, person or kind.',
    words: ['log', 'history', 'support access', 'changes'],
    grounds: 'overflow',
  },
});
