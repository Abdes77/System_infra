// The tabs block: one slot per tab (named by the tab id); the active tab is held in a page
// variable and in the address (`?<variable>=<tab id>`). The slot names come from the settings, so
// the definition lists none.
import { defineBlock } from '../../contract.ts';
import { type TabsSettings, tabsSettings } from './settings.ts';

export const tabsBlock = defineBlock<TabsSettings>({
  type: 'tabs',
  version: 1,
  feature: 'core',
  audiences: ['members', 'portal'],
  settings: tabsSettings,
  migrate: (settings) => tabsSettings.parse(settings),
  component: () => import('./Component.tsx'),
});
