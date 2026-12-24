// Everything said with one lead, on every channel, and the reply. The slot `subject` holds what the
// page shows about the lead; `conversation` tells the page which conversation is answered, with
// `{ id, channelKind }`.
import { defineBlock } from '../../contract.ts';
import { type InboxConversationSettings, inboxConversationSettings } from './settings.ts';

export const inboxConversationBlock = defineBlock<InboxConversationSettings>({
  type: 'inboxConversation',
  version: 1,
  feature: 'inbox.core',
  settings: inboxConversationSettings,
  migrate: (settings) => inboxConversationSettings.parse(settings),
  data: () => [],
  ahead: () => ['inbox'],
  slots: ['subject'],
  events: ['conversation'],
  component: () => import('./Component.tsx'),
});
