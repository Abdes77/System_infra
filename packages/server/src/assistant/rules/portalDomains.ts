// The rows of `portalDomains` (packages/api-contract/src/contract/portal-domains.ts).
import { defineRules } from './registry.ts';

defineRules('portalDomains', {
  // As `domains.list`: it has the hosting check the DNS of every pending name again.
  list: {
    class: 'always',
    about:
      "Lists the customer portal's own web addresses with their status and the DNS record still to create.",
    words: ['domain', 'hostname', 'url', 'dns'],
    repeat: 'safe',
  },
  remove: {
    class: 'always',
    about: 'Removes a portal address; the portal stops answering on it and its sessions end.',
    words: ['domain', 'delete'],
    repeat: 'safe',
  },
  request: {
    class: 'always',
    about: 'Adds a custom domain for the customer portal and gives the DNS record to create.',
    words: ['domain', 'hostname', 'url'],
    repeat: 'safe',
  },
  verify: {
    class: 'always',
    about: 'Checks the DNS record of a portal domain and activates it when it is right.',
    words: ['domain', 'dns', 'activate'],
    repeat: 'safe',
  },
});
