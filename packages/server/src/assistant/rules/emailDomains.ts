// The rows of `emailDomains` (packages/api-contract/src/contract/email.ts).
import { defineRules } from './registry.ts';

defineRules('emailDomains', {
  list: {
    class: 'read',
    about: 'Lists the domains the workspace sends email from, with their status and DNS records.',
    words: ['mail', 'sending', 'dns', 'dkim'],
    grounds: 'none',
  },
  add: {
    class: 'always',
    about: 'Adds a domain to send email from and registers it with the email provider.',
    words: ['mail', 'sending', 'dns'],
    repeat: 'safe',
  },
  check: {
    class: 'always',
    about:
      "Asks the email provider to verify a sending domain again and reads its DNS records' status.",
    words: ['mail', 'verify', 'dns', 'dmarc'],
    // Each check asks the provider and counts against the domain's 20 an hour.
    repeat: 'once',
  },
  remove: {
    class: 'always',
    about:
      'Removes a sending domain and its sender addresses. Use it only when the user asks for it.',
    words: ['mail', 'delete'],
    repeat: 'safe',
  },
});
