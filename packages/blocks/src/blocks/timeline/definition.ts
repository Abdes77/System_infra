// The timeline block: the comments, events and field changes of one record in one list, newest
// first. It declares no `data` (its reads are not lists of records) and has no `print`: the print
// context holds no comments.
import { defineBlock } from '../../contract.ts';
import { type TimelineSettings, timelineSettings } from './settings.ts';

export const timelineBlock = defineBlock<TimelineSettings>({
  type: 'timeline',
  version: 1,
  feature: 'records.comments',
  settings: timelineSettings,
  migrate: (settings) => timelineSettings.parse(settings),
  component: () => import('./Component.tsx'),
});
