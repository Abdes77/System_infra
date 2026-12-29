// The rows of `emailSuppressions` (packages/api-contract/src/contract/email.ts).
import { defineRules } from './registry.ts';

defineRules('emailSuppressions', {
  check: {
    class: 'read',
    about:
      'Tells whether email to one address is blocked after a bounce or complaint, and since when.',
    words: ['mail', 'blocked', 'bounce', 'suppressed'],
    grounds: 'none',
  },
  remove: {
    class: 'always',
    about: 'Unblocks an address, so that the workspace sends email to it again.',
    words: ['mail', 'unblock', 'bounce', 'suppressed'],
    repeat: 'safe',
  },
});
