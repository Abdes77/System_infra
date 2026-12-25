// The rows of `assistantFiles` (packages/api-contract/src/contract/assistant-files.ts).
import { defineRules } from './registry.ts';

defineRules('assistantFiles', {
  add: {
    class: 'never',
    why: 'It belongs to the assistant itself: the files of its own conversations.',
  },
  get: {
    class: 'never',
    why: 'It belongs to the assistant itself: the files of its own conversations.',
  },
  remove: {
    class: 'never',
    why: 'It belongs to the assistant itself: the files of its own conversations.',
  },
});
