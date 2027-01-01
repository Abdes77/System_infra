// The detail block: one record read-only, its fields in sections, with an edit event.
import { defineBlock } from '../../contract.ts';
import { recordNeeds } from '../form/needs.ts';
import { type DetailSettings, detailSettings } from './settings.ts';

export const detailBlock = defineBlock<DetailSettings>({
  type: 'detail',
  version: 1,
  feature: 'core',
  audiences: ['members', 'portal'],
  settings: detailSettings,
  migrate: (settings) => detailSettings.parse(settings),
  data: (settings, scope) => recordNeeds(settings.typeId, settings.recordId, scope),
  events: ['edit', 'deleted'],
  lazyPrint: () => import('./print.ts'),
  component: () => import('./Component.tsx'),
});
