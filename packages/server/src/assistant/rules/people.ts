// The rows of `people` (packages/api-contract/src/contract/people.ts).
import { defineRules } from './registry.ts';

defineRules('people', {
  list: {
    class: 'read',
    about:
      'Finds members of the workspace by name, without email or role. Use it to name or pick a colleague.',
    words: ['colleague', 'user', 'who', 'assignee'],
    grounds: 'none',
  },
});
