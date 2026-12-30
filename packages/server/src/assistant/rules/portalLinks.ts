// The rows of `portalLinks` (packages/api-contract/src/contract/portal-links.ts). A public link is an
// address that opens a record to anybody who has it, without a sign-in.
import { defineRules } from './registry.ts';

defineRules('portalLinks', {
  options: {
    class: 'never',
    why: 'It only serves the form that makes a public link, which the assistant does not make.',
  },
  create: {
    class: 'never',
    why: 'It returns a link that works by itself, shown once, that opens a record to anybody.',
  },
  // It has no grant, but shows everybody's links to who manages the members: that is not asked
  // again when an answer is shown again, so the answer is not kept.
  list: {
    class: 'read',
    about:
      'Lists the public links to records of the customer portal: which record, until when, active or not.',
    words: ['share', 'shared record', 'public address', 'portal'],
    grounds: 'overflow',
  },
  revoke: {
    class: 'never',
    why: 'It ends an address for good: the user picks the right one in the list of the links.',
  },
});
