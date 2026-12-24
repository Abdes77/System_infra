// The figure block: one number (count, sum or average) computed on the server.
import { defineBlock } from '../../contract.ts';
import { figureNeeds } from './query.ts';
import { type FigureSettings, figureSettings } from './settings.ts';

export const figureBlock = defineBlock<FigureSettings>({
  type: 'figure',
  version: 2,
  feature: 'core',
  audiences: ['members', 'portal'],
  settings: figureSettings,
  migrate: (settings) => figureSettings.parse(settings),
  data: figureNeeds,
  slots: 'children',
  component: () => import('./Component.tsx'),
});
