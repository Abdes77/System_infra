// The rows of `settings` (packages/api-contract/src/contract/settings.ts).
import { defineRules } from './registry.ts';

defineRules('settings', {
  'module.get': {
    class: 'read',
    about: "Shows one module's settings with the value in force and where it comes from.",
    words: ['configuration', 'options', 'preferences'],
    grounds: 'none',
  },
  'module.list': {
    class: 'read',
    about: 'Lists the modules that have settings, with how many each has.',
    words: ['configuration', 'options', 'preferences', 'modules'],
    grounds: 'none',
  },
  'module.reset': {
    class: 'always',
    about: 'Resets one module setting to its default for the whole workspace.',
    words: ['restore', 'default', 'configuration'],
    repeat: 'safe',
    card: async (_ctx, input, tools) => {
      const { module, key } = input as { module: unknown; key: unknown };
      return { rows: await tools.setting(module, key), used: ['module', 'key'] };
    },
  },
  'module.set': {
    class: 'always',
    about: 'Changes one module setting for the whole workspace.',
    words: ['configuration', 'options', 'preferences'],
    repeat: 'safe',
    card: async (_ctx, input, tools) => {
      const { module, key, value } = input as { module: unknown; key: unknown; value: unknown };
      const rows = await tools.setting(module, key, { value });
      return { rows, used: ['module', 'key', 'value'] };
    },
  },
});
