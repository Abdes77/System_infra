// The rows of `hosting` (packages/api-contract/src/contract/hosting.ts).
import { defineRules } from './registry.ts';

defineRules('hosting', {
  notice: {
    class: 'read',
    about:
      'Shows whether maintenance of the workspace is announced: when it starts and for how many minutes nothing can be saved. For questions about it.',
    words: ['maintenance', 'read-only', 'moved', 'cannot save'],
    grounds: 'none',
  },
});
