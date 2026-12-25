// The rows of `publicApi` (packages/api-contract/src/contract/public-api.ts).
import { defineRules } from './registry.ts';

defineRules('publicApi', {
  schema: {
    class: 'never',
    why: 'It answers a program that signs in with an API key, never a person.',
  },
  self: {
    class: 'never',
    why: 'It answers a program that signs in with an API key, never a person.',
  },
});
