// The button block: a button whose `click` event runs the action bound to it.
import { defineBlock } from '../../contract.ts';
import { type ButtonSettings, buttonSettings } from './settings.ts';

export const buttonBlock = defineBlock<ButtonSettings>({
  type: 'button',
  version: 1,
  feature: 'core',
  audiences: ['members', 'portal'],
  settings: buttonSettings,
  migrate: (settings) => buttonSettings.parse(settings),
  events: ['click'],
  component: () => import('./Component.tsx'),
});
