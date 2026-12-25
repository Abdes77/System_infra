// The rows of `design` (packages/api-contract/src/contract/design.ts).
import { defineRules } from './registry.ts';

defineRules('design', {
  settingsGet: {
    class: 'read',
    about:
      "Tells the workspace's design choice, light or dark mode, and the designs to choose from.",
    words: ['theme', 'look', 'appearance', 'colours'],
    grounds: 'none',
  },
  settingsSet: {
    class: 'always',
    about: 'Changes the design and light or dark mode of the workspace, for everybody.',
    words: ['theme', 'look', 'appearance', 'colours'],
    repeat: 'safe',
  },
});
