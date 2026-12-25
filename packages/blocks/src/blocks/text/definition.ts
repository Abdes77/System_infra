// The text block: formatted text (a safe subset of Markdown); child blocks follow the text.
import { defineBlock } from '../../contract.ts';
import { type TextSettings, textSettings } from './settings.ts';

export const textBlock = defineBlock<TextSettings>({
  type: 'text',
  version: 1,
  feature: 'core',
  audiences: ['members', 'portal'],
  settings: textSettings,
  migrate: (settings) => textSettings.parse(settings),
  slots: 'children',
  print: ({ settings }) => ({
    kind: 'text',
    text: settings.text.en ?? Object.values(settings.text)[0] ?? '',
  }),
  component: () => import('./Component.tsx'),
});
