// The rows of `siteDomains` (packages/api-contract/src/contract/site-domains.ts).
import { defineRules } from './registry.ts';

defineRules('siteDomains', {
  // As `domains.list`: it has the hosting check the DNS of every pending name again.
  list: {
    class: 'always',
    about: "Lists a website's own web addresses with their status and the DNS record to create.",
    words: ['homepage', 'domain', 'hostname', 'url', 'dns'],
    repeat: 'safe',
    ids: { siteId: 'site' },
  },
  request: {
    class: 'always',
    about: 'Adds a custom domain for a website and gives the DNS record to create.',
    words: ['homepage', 'domain', 'hostname', 'url'],
    repeat: 'safe',
    ids: { siteId: 'site' },
  },
  verify: {
    class: 'always',
    about: 'Checks the DNS record of a website domain and activates it when it is right.',
    words: ['homepage', 'domain', 'dns', 'activate'],
    repeat: 'safe',
    ids: { siteId: 'site' },
  },
  remove: {
    class: 'always',
    about: 'Removes a custom domain of a website; the website stops answering on it.',
    words: ['homepage', 'domain', 'delete'],
    repeat: 'safe',
    ids: { siteId: 'site' },
  },
});
