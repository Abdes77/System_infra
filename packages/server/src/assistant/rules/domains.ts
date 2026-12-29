// The rows of `domains` (packages/api-contract/src/contract/domains.ts).
import { defineRules } from './registry.ts';

defineRules('domains', {
  // For every name still pending it has the hosting check the DNS again, which can verify it there.
  list: {
    class: 'always',
    about:
      "Lists the workspace's own web addresses with their status and the DNS record still to create.",
    words: ['domain', 'hostname', 'url', 'dns'],
    repeat: 'safe',
  },
  request: {
    class: 'always',
    about:
      'Adds a custom domain for the workspace and gives the DNS record the user has to create.',
    words: ['domain', 'hostname', 'url', 'add'],
    repeat: 'safe',
  },
  verify: {
    class: 'always',
    about: 'Checks the DNS record of a custom domain and activates the domain when it is right.',
    words: ['domain', 'dns', 'activate', 'check'],
    repeat: 'safe',
  },
  remove: {
    class: 'always',
    about: 'Removes a custom domain; the workspace stops answering on that address.',
    words: ['domain', 'hostname', 'delete'],
    repeat: 'safe',
  },
});
