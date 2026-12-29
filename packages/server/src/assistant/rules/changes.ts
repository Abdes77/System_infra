// The rows of `changes` (packages/api-contract/src/contract/changes.ts).
import { defineRules } from './registry.ts';

defineRules('changes', {
  since: {
    class: 'never',
    why: 'It is the feed the screens poll: mass data, loaded with lazy access.',
  },
});
