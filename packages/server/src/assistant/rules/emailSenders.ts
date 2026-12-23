// The rows of `emailSenders` (packages/api-contract/src/contract/email.ts).
import { defineRules } from './registry.ts';

defineRules('emailSenders', {
  list: {
    class: 'read',
    about:
      'Lists the sender addresses the workspace can send email from and which one is the default.',
    words: ['mail', 'from', 'address'],
    grounds: 'none',
  },
  create: {
    class: 'always',
    about: 'Adds a sender address on a verified sending domain, with its name and reply address.',
    words: ['mail', 'from', 'add'],
    repeat: 'safe',
  },
  update: {
    class: 'always',
    about: 'Changes the name or reply address of a sender address, or makes it the default.',
    words: ['mail', 'from', 'default', 'edit'],
    repeat: 'safe',
    ids: { id: 'sender' },
  },
  remove: {
    class: 'always',
    about: 'Removes a sender address. Use it only when the user asks for it.',
    words: ['mail', 'from', 'delete'],
    repeat: 'safe',
    ids: { id: 'sender' },
  },
});
