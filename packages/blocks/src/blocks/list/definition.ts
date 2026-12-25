// The list block: records of one type in a table, filtered, sorted and paged on the server, with a
// totals row. The exemplar every other block follows (docs/BLOCKS.md).
import { defineBlock } from '../../contract.ts';
import { listNeeds } from './query.ts';
import { type ListSettings, listSettings } from './settings.ts';

export const listBlock = defineBlock<ListSettings>({
  type: 'list',
  version: 1,
  feature: 'core',
  audiences: ['members', 'portal'],
  settings: listSettings,
  migrate: (settings) => listSettings.parse(settings),
  data: listNeeds,
  events: ['rowClick', 'create'],
  component: () => import('./Component.tsx'),
});
