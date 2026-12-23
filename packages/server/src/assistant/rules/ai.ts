// The rows of `ai` (packages/api-contract/src/contract/ai.ts).
import { defineRules } from './registry.ts';

defineRules('ai', {
  ask: {
    class: 'never',
    why: 'It is the assistant itself: a question to it would ask a second model the same thing.',
  },
});
