// The rows of `portalUsers` (packages/api-contract/src/contract/portal-users.ts).
// People outside the workspace and their access.
import type { TenantContract } from '@erp/api-contract';
import { groundsOf, mergeGrounds, rowGrounds } from './grounds.ts';
import { defineRules } from './registry.ts';

type PortalUsers = TenantContract['portalUsers'];

defineRules('portalUsers', {
  list: {
    class: 'read',
    about: 'Lists the people invited to the customer portal, with status and linked record.',
    words: ['customers', 'clients', 'external'],
    grounds: groundsOf<PortalUsers['list']>((output) =>
      mergeGrounds(...output.users.map((user) => rowGrounds(user.record))),
    ),
  },
  disable: {
    class: 'always',
    about: 'Stops a portal user from signing in and ends their sessions.',
    words: ['block', 'customer', 'access'],
    repeat: 'safe',
    ids: { id: 'portalUser' },
  },
  // A second call would let in again somebody a colleague disabled after the first.
  enable: {
    class: 'always',
    about: 'Lets a disabled portal user sign in again.',
    words: ['unblock', 'customer', 'access'],
    repeat: 'once',
    ids: { id: 'portalUser' },
  },
  invite: {
    class: 'always',
    about:
      'Invites a person outside the workspace to the customer portal and sends them the invitation.',
    words: ['add customer', 'client', 'access'],
    repeat: 'once',
    ids: { 'record.typeId': 'type', 'record.id': 'record', roleIds: 'role' },
  },
  remove: {
    class: 'always',
    about: 'Deletes a portal user with their sessions. Use it only when the user asks.',
    words: ['remove customer', 'client', 'access'],
    repeat: 'safe',
    ids: { id: 'portalUser' },
  },
  resendInvitation: {
    class: 'always',
    about: 'Sends the invitation again to a portal user who has not signed in yet.',
    words: ['resend', 'customer'],
    repeat: 'once',
    ids: { id: 'portalUser' },
  },
  // It lifts the limit that slows whoever guesses at somebody's sign-in codes.
  resetSignIn: {
    class: 'never',
    why: 'It concerns how people sign in, their sessions or the rules for them.',
  },
  sessionsEnd: {
    class: 'always',
    about: 'Ends every session of one portal user, who has to sign in again.',
    words: ['log out', 'customer', 'sessions'],
    repeat: 'once',
    ids: { id: 'portalUser' },
  },
  // No version is checked: a second call could give back a role a colleague took away.
  update: {
    class: 'always',
    about:
      'Changes the name, email, linked record or roles of a portal user; a new email signs them out.',
    words: ['edit customer', 'access', 'roles'],
    repeat: 'once',
    ids: { id: 'portalUser', 'record.typeId': 'type', 'record.id': 'record', roleIds: 'role' },
  },
});
