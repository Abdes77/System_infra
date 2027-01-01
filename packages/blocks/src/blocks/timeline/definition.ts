// The timeline block: the comments, events, field changes and related records of one record in one
// list, newest first. It declares no `data` (its reads are not the block's own list of records)
// and has no `print`: the print context holds no comments. Version 2 added the optional settings
// `related` and `add`, so the settings of version 1 are valid as they are.
import { defineBlock } from '../../contract.ts';
import { type TimelineSettings, timelineSettings } from './settings.ts';

export const timelineBlock = defineBlock<TimelineSettings>({
  type: 'timeline',
  version: 2,
  feature: 'records.comments',
  settings: timelineSettings,
  events: ['openRelated', 'add'],
  migrate: (settings) => timelineSettings.parse(settings),
  component: () => import('./Component.tsx'),
});
