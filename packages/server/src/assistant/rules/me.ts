// The rows of `me` (packages/api-contract/src/contract/me.ts).
import { defineRules } from './registry.ts';

defineRules('me', {
  get: {
    class: 'never',
    why: 'It notes that the workspace was opened, and tells how and when the user signed in.',
  },
  setName: {
    class: 'never',
    why: 'It names the account once, in every workspace of the person; they give it themselves.',
  },
  nameLater: {
    class: 'never',
    why: 'It is the answer to a question the app asks the person, not the assistant.',
  },
});
