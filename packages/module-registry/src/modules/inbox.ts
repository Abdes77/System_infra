// The unified inbox. Its leads are records: which rows and which columns a person gets, the record
// store says.
import { defineModuleParts } from '../parts.ts';
import { defineView } from '../view.ts';

/** The kinds of `inboxChannelKindSchema` of the API contract, which this package does not import. */
const channels = ['email', 'whatsapp', 'messenger', 'instagram', 'widget', 'test'].map((value) => ({
  value,
  labelKey: `inbox:channel.${value}`,
}));

/**
 * Stands for `inbox.leads.list` without its `unreadOnly`, which pages over another table. The
 * twin's filters are filters by `channels` and `assignee` here. `unreadCount` and `lastInboundAt`
 * are no fields of the record, so nobody sorts or filters by them.
 */
export const inboxLeads = defineView({
  module: 'inbox',
  name: 'leads',
  kind: 'rows',
  labelKey: 'inbox:leads.label',
  columns: {
    name: { type: 'text', labelKey: 'inbox:leads.columns.name', sort: true, filter: true },
    channels: {
      type: 'multiChoice',
      labelKey: 'inbox:leads.columns.channels',
      filter: true,
      options: channels,
    },
    lastChannel: {
      type: 'choice',
      labelKey: 'inbox:leads.columns.lastChannel',
      options: channels,
    },
    lastMessagePreview: { type: 'text', labelKey: 'inbox:leads.columns.lastMessagePreview' },
    lastMessageAt: { type: 'dateTime', labelKey: 'inbox:leads.columns.lastMessageAt', sort: true },
    assignee: { type: 'user', labelKey: 'inbox:leads.columns.assignee', filter: true },
    /** Unread for the whole team. */
    unreadCount: { type: 'number', labelKey: 'inbox:leads.columns.unreadCount' },
    lastInboundAt: { type: 'dateTime', labelKey: 'inbox:leads.columns.lastInboundAt' },
  },
  title: 'name',
  defaultSort: { column: 'lastMessageAt', dir: 'desc' },
});

export const inbox = defineModuleParts('inbox', { views: [inboxLeads], operations: [] });
