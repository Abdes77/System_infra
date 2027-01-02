// The rows of `sites.entries` (packages/api-contract/src/contract/site-entries.ts; track TWS8, step S04n).
// What the three reads answer are words of strangers: their `grounds` are `overflow`, as those of the
// inbox's messages, so nothing in them is ever taken for a word of the user.
import { defineRules } from './registry.ts';

defineRules('sites', {
  'entries.list': {
    class: 'read',
    about:
      'Lists what visitors sent through the forms of the websites, newest first, also what waits.',
    words: ['enquiry', 'form', 'request', 'message', 'suspicious', 'waiting'],
    grounds: 'overflow',
  },
  'entries.get': {
    class: 'read',
    about: 'Shows one enquiry from a website: who sent it, the answers, its lead and why it waits.',
    words: ['enquiry', 'form', 'request', 'message'],
    grounds: 'overflow',
  },
  'entries.forRecord': {
    class: 'read',
    about: 'Lists what was sent through the website for one record the user can read.',
    words: ['enquiry', 'form', 'request', 'history'],
    grounds: 'overflow',
  },
  'entries.accept': {
    class: 'always',
    about:
      'Accepts a doubtful enquiry from a website, or tries a waiting one again: a lead is made.',
    words: ['enquiry', 'form', 'approve', 'not spam', 'retry'],
    repeat: 'safe',
    ids: { entryId: 'siteEntry' },
  },
  'entries.discard': {
    class: 'always',
    about: 'Deletes an enquiry from a website that did not become a lead. It cannot be undone.',
    words: ['enquiry', 'form', 'delete', 'spam', 'remove'],
    repeat: 'once',
    ids: { entryId: 'siteEntry' },
  },
});
