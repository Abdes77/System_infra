// The rows of `config` (packages/api-contract/src/contract/config.ts).
import { defineRules } from './registry.ts';

defineRules('config', {
  resolved: {
    class: 'never',
    why: 'It hands over the whole configuration in one call.',
  },
});
