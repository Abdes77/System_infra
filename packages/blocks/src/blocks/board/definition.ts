// The board block: records of one type as cards in columns, one column per option of a
// single-choice field; a drop on another column changes that field.
import { defineBlock } from '../../contract.ts';
import { boardNeeds } from './model.ts';
import { type BoardSettings, boardSettings } from './settings.ts';

export const boardBlock = defineBlock<BoardSettings>({
  type: 'board',
  version: 2,
  feature: 'core',
  audiences: ['members', 'portal'],
  settings: boardSettings,
  migrate: (settings) => boardSettings.parse(settings),
  data: boardNeeds,
  events: ['cardClick'],
  component: () => import('./Component.tsx'),
});
