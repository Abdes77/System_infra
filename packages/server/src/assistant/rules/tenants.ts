// The rows of `tenants` (packages/api-contract/src/contract/tenants.ts).
import { defineRules } from './registry.ts';

defineRules('tenants', {
  handoff: {
    class: 'never',
    why: 'It is about changing workspace, outside the one the assistant works in.',
  },
  mine: {
    class: 'never',
    why: 'It is about changing workspace, outside the one the assistant works in.',
  },
});
