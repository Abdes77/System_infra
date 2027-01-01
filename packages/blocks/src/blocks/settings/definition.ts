// The block `settings`: the settings of any module as a form (design part 60, 4.8). It reads and
// writes through `useModuleSettings` alone, declares no data need and prints nothing.
import { defineBlock } from '../../contract.ts';
import { type SettingsSettings, settingsSettings } from './settings.ts';

export const settingsBlock = defineBlock<SettingsSettings>({
  type: 'settings',
  version: 1,
  feature: 'blocks.general',
  settings: settingsSettings,
  migrate: (settings) => settingsSettings.parse(settings),
  events: ['saved'],
  component: () => import('./Component.tsx'),
});
