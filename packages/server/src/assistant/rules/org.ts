// The rows of `org` (packages/api-contract/src/contract/org.ts).
// Units and groups decide who sees what.
import { defineRules } from './registry.ts';

defineRules('org', {
  groupsList: {
    class: 'read',
    about: 'Lists the groups of members with their names and size.',
    words: ['teams', 'user groups'],
    grounds: 'none',
  },
  membershipGet: {
    class: 'read',
    about: 'Shows which organisation units and groups one member belongs to.',
    words: ['team', 'department', 'branch'],
    grounds: 'none',
  },
  unitsList: {
    class: 'read',
    about: 'Lists the branches, departments and teams of the organisation as a tree.',
    words: ['organisation', 'structure'],
    grounds: 'none',
  },
  // No version is checked: a second call would undo what a colleague changed after the first.
  groupMembersSet: {
    class: 'always',
    about: 'Replaces who belongs to a group, which can change what they may see.',
    words: ['team', 'add to group', 'access'],
    repeat: 'once',
    ids: { groupId: 'group', userIds: 'person' },
  },
  groupSave: {
    class: 'always',
    about: 'Creates a group, or changes, renames or archives one.',
    words: ['team', 'new group'],
    repeat: 'safe',
    ids: { id: 'group' },
  },
  // No version is checked: a second call would undo what a colleague changed after the first.
  membershipSet: {
    class: 'always',
    about:
      'Replaces the units, and if given the groups, of one member, which can change what they see.',
    words: ['department', 'move', 'access'],
    repeat: 'once',
    ids: { userId: 'person', 'units[].orgUnitId': 'unit', groupIds: 'group' },
  },
  // A second call creates a second unit when the unit has no code.
  unitSave: {
    class: 'always',
    about: 'Creates a branch, department or team, or changes, moves or archives one.',
    words: ['organisation', 'structure', 'new department'],
    repeat: 'once',
    ids: { id: 'unit', parentId: 'unit' },
  },
});
