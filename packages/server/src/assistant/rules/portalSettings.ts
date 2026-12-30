// The rows of `portalSettings` (packages/api-contract/src/contract/portal-users.ts).
// The portal opens the workspace to people outside it.
import { defineRules } from './registry.ts';

defineRules('portalSettings', {
  get: {
    class: 'read',
    about:
      'Shows whether the customer portal is on, its title, how long sign-ins last and its address.',
    words: ['customer portal', 'clients'],
    grounds: 'none',
  },
  set: {
    class: 'always',
    about: 'Switches the customer portal on or off and sets its title and sign-in length.',
    words: ['customer portal', 'enable', 'clients'],
    repeat: 'safe',
  },
});
