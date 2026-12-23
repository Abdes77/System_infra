// The rows of `branding` (packages/api-contract/src/contract/branding.ts).
import { defineRules } from './registry.ts';

defineRules('branding', {
  get: {
    class: 'never',
    why: 'It is what the sign-in page shows before anyone is signed in, not a procedure of the workspace.',
  },
});
