// The rows of `apiKeys` (packages/api-contract/src/contract/api-keys.ts). A key is how a program
// signs in: its list shows the end of each key, and its use the addresses of who called.
import { defineRules } from './registry.ts';

defineRules('apiKeys', {
  create: {
    class: 'never',
    why: 'It returns a secret, which is shown once.',
  },
  list: {
    class: 'never',
    why: 'An API key signs a program in, so keys are managed on their own page only.',
  },
  rename: {
    class: 'never',
    why: 'An API key signs a program in, so keys are managed on their own page only.',
  },
  revoke: {
    class: 'never',
    why: 'An API key signs a program in, so keys are managed on their own page only.',
  },
  usage: {
    class: 'never',
    why: 'An API key signs a program in, so keys are managed on their own page only.',
  },
});
