// The rows of `offline` (packages/api-contract/src/contract/offline.ts).
// A working set's filter can hold the id of a record.
import { defineRules } from './registry.ts';
import { nullMeans } from './types.ts';

defineRules('offline', {
  devices: {
    class: 'read',
    about: "Lists the user's own devices that are set up for offline use, also revoked ones.",
    words: ['phone', 'laptop', 'app'],
    grounds: 'none',
  },
  devicesAll: {
    class: 'read',
    about: 'Lists every device of the workspace set up for offline use, with its user.',
    words: ['phone', 'laptop', 'lost'],
    grounds: 'none',
  },
  policy: {
    class: 'read',
    about:
      'Tells whether the user may use the app offline, why not, and which records their device would keep.',
    words: ['no internet', 'app'],
    grounds: 'overflow',
  },
  settingsGet: {
    class: 'read',
    about:
      'Shows whether offline use is allowed, for which roles, how long, and which records devices keep.',
    words: ['no internet', 'app', 'sync'],
    grounds: 'overflow',
  },
  deviceRevoke: {
    class: 'always',
    about: 'Revokes a device so it loses its offline access. Use it for a lost or replaced device.',
    words: ['remove phone', 'lost', 'stolen'],
    repeat: 'safe',
    ids: { deviceId: 'device' },
  },
  // No version is checked: a second call would undo what a colleague changed after the first.
  settingsSet: {
    class: 'always',
    about: 'Allows or stops offline use, its length and roles. Stopping it revokes every device.',
    words: ['no internet', 'app', 'access'],
    repeat: 'once',
    ids: { roleIds: 'role' },
    // `[]` is nobody.
    card: nullMeans({ roleIds: { label: 'role', word: 'everyone' } }),
  },
  workingSetRemove: {
    class: 'always',
    about: 'Removes a record type from what devices keep for offline use.',
    words: ['sync', 'delete'],
    repeat: 'safe',
    ids: { typeId: 'type' },
  },
  workingSetSet: {
    class: 'always',
    about:
      'Sets which records of a type devices keep for offline use, for everybody who may read them.',
    words: ['sync', 'download', 'filter'],
    repeat: 'safe',
    ids: { typeId: 'type', 'filter.**': 'filter' },
    card: nullMeans({ filter: { label: 'filter', word: 'everything' } }),
  },
  enroll: {
    class: 'never',
    why: 'It gives a device a key, so it is done on that device.',
    page: '/settings/device',
  },
  check: {
    class: 'never',
    why: 'A device asks it about the records it keeps, thousands in one call.',
  },
});
