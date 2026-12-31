// The rows of `aiBuilder` (packages/api-contract/src/contract/ai-builder.ts).
import { defineRules } from './registry.ts';

defineRules('aiBuilder', {
  propose: {
    class: 'never',
    why: 'It is the assistant itself: a second model would propose the changes.',
    page: '/builder',
  },
});
