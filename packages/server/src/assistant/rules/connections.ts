// The rows of `connections` (packages/api-contract/src/contract/connections.ts). Secrets and the
// sign-in link stay on the connections page.
import { defineRules } from './registry.ts';

defineRules('connections', {
  types: {
    class: 'read',
    about:
      'Lists the kinds of outside systems that can be connected, with their settings and operations.',
    words: ['integrations', 'connectors', 'available'],
    grounds: 'none',
  },
  list: {
    class: 'read',
    about:
      'Lists the connections to outside systems with their status and last test, without secrets.',
    words: ['integrations', 'connected', 'slack', 'api'],
    grounds: 'none',
  },
  // A path can be filled from a record's values by the workflow that called.
  calls: {
    class: 'read',
    about:
      'Lists the recent calls of one connection, newest first. Use it to find out why a call failed.',
    words: ['integrations', 'log', 'errors', 'requests'],
    grounds: 'overflow',
  },
  'oauth.status': {
    class: 'read',
    about:
      'Tells whether a connection is signed in to its provider, until when, and if a refresh failed.',
    words: ['integrations', 'sign in', 'expired', 'token'],
    grounds: 'none',
  },
  test: {
    class: 'always',
    about:
      "Calls the outside system once to try a connection, with the workspace's credentials, and records the result.",
    words: ['integrations', 'check', 'try'],
    repeat: 'once',
    ids: { id: 'connection' },
  },
  remove: {
    class: 'always',
    about:
      'Deletes a connection; what uses it stops working. Use it only when the user asks for it.',
    words: ['integrations', 'delete', 'disconnect'],
    repeat: 'safe',
    ids: { id: 'connection' },
  },
  create: {
    class: 'never',
    why: 'It takes a secret, which is typed on the connections page only.',
    page: '/settings/connections',
  },
  update: {
    class: 'never',
    why: 'It takes a secret, which is typed on the connections page only.',
    page: '/settings/connections',
  },
  'oauth.start': {
    class: 'never',
    why: 'It gives a sign-in link that works by itself.',
    page: '/settings/connections',
  },
});
