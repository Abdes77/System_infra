// The rows of `webhooks` (packages/api-contract/src/contract/webhooks.ts): the addresses outside the
// workspace that its events are sent to. Such an address often lets anybody post who knows it, so
// what gives or takes one is not offered. The ids come from the audit log or the user's page.
import { defineRules } from './registry.ts';

defineRules('webhooks', {
  events: {
    class: 'read',
    about: 'Lists the events the workspace can send to an address of another system.',
    words: ['outgoing', 'integrations', 'notify', 'topics'],
    grounds: 'none',
  },
  // A delivery names its record without the type.
  deliveries: {
    class: 'read',
    about:
      'Lists what was sent to one outgoing webhook, newest first. Use it to find out why it failed.',
    words: ['outgoing', 'log', 'errors', 'integrations'],
    grounds: 'overflow',
  },
  redeliver: {
    class: 'always',
    about: 'Sends one event to an outgoing webhook again.',
    words: ['outgoing', 'resend', 'retry', 'failed'],
    repeat: 'once',
    ids: { deliveryId: 'delivery' },
  },
  remove: {
    class: 'always',
    about: 'Deletes an outgoing webhook; events are no longer sent there. Only when the user asks.',
    words: ['outgoing', 'delete', 'endpoint', 'disconnect'],
    repeat: 'safe',
    ids: { id: 'endpoint' },
  },
  resume: {
    class: 'always',
    about: 'Starts a paused outgoing webhook again and sends the events held for it.',
    words: ['outgoing', 'activate', 'endpoint'],
    repeat: 'once',
    ids: { id: 'endpoint' },
  },
  test: {
    class: 'always',
    about: 'Sends a test event to an outgoing webhook and tells what it answered.',
    words: ['outgoing', 'check', 'try', 'endpoint'],
    repeat: 'once',
    ids: { id: 'endpoint' },
  },
  create: {
    class: 'never',
    why: 'It returns a secret, which is shown once.',
  },
  rotateSecret: {
    class: 'never',
    why: 'It returns a secret, which is shown once.',
  },
  list: {
    class: 'never',
    why: 'It shows full web addresses of other systems, which can work by themselves.',
  },
  update: {
    class: 'never',
    why: 'It takes the web address of another system, which can work by itself.',
  },
});
