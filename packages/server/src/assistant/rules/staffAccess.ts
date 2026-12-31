// The rows of `staffAccess` (packages/api-contract/src/contract/staff-access.ts).
import { defineRules } from './registry.ts';

defineRules('staffAccess', {
  list: {
    class: 'read',
    about:
      'Lists when a staff member of the platform signed in as a user of the workspace, newest first.',
    words: ['support', 'audit', 'who accessed'],
    grounds: 'none',
  },
});
