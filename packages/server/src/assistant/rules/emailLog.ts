// The rows of `emailLog` (packages/api-contract/src/contract/email.ts).
import { defineRules } from './registry.ts';

defineRules('emailLog', {
  // A recipient, and what a message is about, can come from records the output does not name.
  list: {
    class: 'read',
    about:
      "Lists the workspace's sent email of 90 days with status. Use it to see whether a message arrived.",
    words: ['mail', 'delivery', 'bounced', 'history'],
    grounds: 'overflow',
  },
});
