// The rows of `members` (packages/api-contract/src/contract/members.ts).
// Who belongs to the workspace, and with which roles, concerns access.
import { defineRules } from './registry.ts';

defineRules('members', {
  list: {
    class: 'read',
    about:
      'Lists the members and open invitations with email and roles, and the seats used. Use it for who has access.',
    words: ['users', 'team', 'seats', 'access'],
    grounds: 'none',
  },
  invite: {
    class: 'always',
    about: 'Sends an email invitation to join the workspace with the given roles.',
    words: ['add user', 'new member', 'access'],
    repeat: 'once',
    ids: { roleIds: 'role' },
  },
  remove: {
    class: 'always',
    about: 'Removes a member from the workspace, with their roles. Use it only when the user asks.',
    words: ['delete user', 'kick', 'access'],
    repeat: 'safe',
    ids: { userId: 'member' },
  },
  revokeInvitation: {
    class: 'always',
    about: 'Withdraws an invitation that was not accepted yet.',
    words: ['cancel invite', 'access'],
    repeat: 'safe',
    ids: { invitationId: 'invitation' },
  },
  // No version is checked: a second call would undo what a colleague changed after the first.
  setRoles: {
    class: 'always',
    about: 'Replaces the roles of one member, which changes what they may see and do.',
    words: ['permissions', 'access', 'change role'],
    repeat: 'once',
    ids: { userId: 'member', roleIds: 'role' },
  },
});
