// The rows of `me` (packages/api-contract/src/contract/me.ts).
import { defineRules } from './registry.ts';

defineRules('me', {
  get: {
    class: 'never',
    why: 'It notes that the workspace was opened, and tells how and when the user signed in.',
  },
});
