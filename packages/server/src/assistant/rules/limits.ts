// The rows of `limits` (packages/api-contract/src/contract/limits.ts).
import { defineRules } from './registry.ts';

defineRules('limits', {
  status: {
    class: 'read',
    about:
      'Shows how much of each fair-use limit the workspace has used. Use it when something is refused for a limit.',
    words: ['quota', 'usage', 'how many'],
    grounds: 'none',
  },
});
