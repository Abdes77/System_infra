// The rows of `audit` (packages/api-contract/src/contract/audit.ts).
import { defineRules } from './registry.ts';

defineRules('audit', {
  // The rows of `apiKeys`, `scim`, `signin` and `sso` keep the same from the assistant.
  list: {
    class: 'never',
    why: 'It holds the ends of keys, addresses people and programs call from, and sign-in rules.',
  },
});
