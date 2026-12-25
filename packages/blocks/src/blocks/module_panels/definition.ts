// The block with a record's panels: one tab per registered panel this person is given. Each panel
// has its own feature, so the block has none; with no panel it is absent.
import { defineBlock } from '../../contract.ts';
import { panelClassReader, panelsFor } from '../../panels.ts';
import { arrange, needsClass } from './arrange.ts';
import { type ModulePanelsSettings, modulePanelsSettings } from './settings.ts';

export const modulePanelsBlock = defineBlock<ModulePanelsSettings>({
  type: 'module_panels',
  version: 1,
  feature: 'core',
  settings: modulePanelsSettings,
  migrate: (settings) => modulePanelsSettings.parse(settings),
  // A class is not known here, only that somebody can answer it: the component then decides.
  shown: (settings, view) =>
    arrange(panelsFor(settings.on, settings.typeId, view), settings).some(
      (panel) => !needsClass(panel) || panelClassReader() !== null,
    ),
  component: () => import('./Component.tsx'),
});
