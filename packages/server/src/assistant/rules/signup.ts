// The rows of `signup` (packages/api-contract/src/contract/signup.ts).
import { defineRules } from './registry.ts';

defineRules('signup', {
  regions: {
    class: 'never',
    why: 'It is part of signing up for a new workspace, outside this one.',
  },
  start: {
    class: 'never',
    why: 'It is part of signing up for a new workspace, outside this one.',
  },
  status: {
    class: 'never',
    why: 'It is part of signing up for a new workspace, outside this one.',
  },
  terms: {
    class: 'never',
    why: 'It is part of signing up for a new workspace, outside this one.',
  },
  verify: {
    class: 'never',
    why: 'It is part of signing up for a new workspace, outside this one.',
  },
});
