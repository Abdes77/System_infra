// The rows of `me` (packages/api-contract/src/contract/me.ts).
import { defineRules } from './registry.ts';

defineRules('me', {
  get: {
    class: 'read',
    about:
      'Tells who the user is, their workspace, roles, rights and switched-on features. Use it to know what they may do.',
    words: ['my account', 'profile', 'permissions'],
    grounds: 'none',
  },
});
