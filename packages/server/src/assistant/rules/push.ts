// The rows of `push` (packages/api-contract/src/contract/push.ts).
import { defineRules } from './registry.ts';

defineRules('push', {
  subscribe: {
    class: 'never',
    why: 'It registers the device it is called from, which only that device can do.',
  },
  unsubscribe: {
    class: 'never',
    why: 'It removes the registration of the device it is called from.',
  },
});
