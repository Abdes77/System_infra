// The list of the leads who wrote, newest message first; a row emits `open` with `{ id }`.
import { defineBlock } from '../../contract.ts';
import { type InboxLeadsSettings, inboxLeadsSettings } from './settings.ts';

export const inboxLeadsBlock = defineBlock<InboxLeadsSettings>({
  type: 'inboxLeads',
  version: 1,
  feature: 'inbox.core',
  settings: inboxLeadsSettings,
  migrate: (settings) => inboxLeadsSettings.parse(settings),
  data: () => [],
  ahead: () => ['inbox.leads'],
  events: ['open'],
  component: () => import('./Component.tsx'),
});
