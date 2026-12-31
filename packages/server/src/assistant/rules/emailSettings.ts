// The rows of `emailSettings` (packages/api-contract/src/contract/email.ts).
import { defineRules } from './registry.ts';

defineRules('emailSettings', {
  get: {
    class: 'read',
    about:
      "Tells the workspace's reply and alert addresses, today's email count and whether sending is paused.",
    words: ['mail', 'limit', 'paused', 'reply to'],
    grounds: 'none',
  },
  set: {
    class: 'always',
    about: "Sets the workspace's reply address or the address that gets email alerts.",
    words: ['mail', 'reply to', 'alerts', 'change'],
    repeat: 'safe',
  },
  sendTest: {
    class: 'always',
    about: "Sends a test email to the user's own address. Use it to check that sending works.",
    words: ['mail', 'try', 'check'],
    repeat: 'once',
    ids: { senderId: 'sender' },
  },
});
