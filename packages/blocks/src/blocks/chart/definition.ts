// The chart block: bars, a line or a pie of totals grouped on the server.
import { defineBlock } from '../../contract.ts';
import { chartNeeds } from './query.ts';
import { type ChartSettings, chartSettings } from './settings.ts';

export const chartBlock = defineBlock<ChartSettings>({
  type: 'chart',
  version: 2,
  feature: 'core',
  audiences: ['members', 'portal'],
  settings: chartSettings,
  migrate: (settings) => chartSettings.parse(settings),
  data: chartNeeds,
  component: () => import('./Component.tsx'),
});
