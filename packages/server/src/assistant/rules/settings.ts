// The rows of `settings` (packages/api-contract/src/contract/settings.ts).
import { defineRules } from './registry.ts';

defineRules('settings', {
  'module.get': {
    class: 'read',
    about: "Shows one module's settings with the value in force and where it comes from.",
    words: ['configuration', 'options', 'preferences'],
    grounds: 'none',
  },
  'module.reset': {
    class: 'always',
    about: 'Resets one module setting to its default for the whole workspace.',
    words: ['restore', 'default', 'configuration'],
    repeat: 'safe',
  },
  'module.set': {
    class: 'always',
    about: 'Changes one module setting for the whole workspace.',
    words: ['configuration', 'options', 'preferences'],
    repeat: 'safe',
  },
});
