// The rows of `hosting` (packages/api-contract/src/contract/hosting.ts).
import { defineRules } from './registry.ts';

defineRules('hosting', {
  notice: {
    class: 'read',
    about:
      'Shows whether a maintenance window of the workspace is announced: when it starts and about how many minutes nothing can be saved. Use it when somebody asks about it, or when a save is refused because the workspace is being moved.',
    words: ['maintenance', 'read-only', 'moved', 'cannot save'],
    grounds: 'none',
  },
});
