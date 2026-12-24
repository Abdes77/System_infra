// The query keys of the inbox (`inbox.*`): `['inbox', tenantId, ...]`. Not under `records`, so the
// device copy never stores customers' messages; the tenant is the second part, so the feed's `all`
// and `reset` reach them. They stand apart from `../keys.ts`, which is in the shell of the app.
import type { InboxLeadFilter } from '@erp/blocks';

export const inboxPrefix = (tenantId: string) => ['inbox', tenantId] as const;

/** The list of leads under one filter; its three entries are those of `pages.ts`. */
export const inboxLeadsKey = (tenantId: string, filter: InboxLeadFilter) =>
  [...inboxPrefix(tenantId), 'leads', filter] as const;

/** The messages of a lead; its three entries are those of `pages.ts`. */
export const inboxTimelineKey = (tenantId: string, leadId: string) =>
  [...inboxPrefix(tenantId), 'timeline', leadId] as const;

/** What is read beside a lead's messages: its record (`row`) and its conversations. */
export const inboxLeadKey = (tenantId: string, leadId: string) =>
  [...inboxPrefix(tenantId), 'lead', leadId] as const;

/** The reply options of every conversation; the conversation's id follows. */
export const inboxReplyKey = (tenantId: string) => [...inboxPrefix(tenantId), 'reply'] as const;
/** The files of one message. */
export const inboxFilesKey = (tenantId: string, messageId: string | null) =>
  [...inboxPrefix(tenantId), 'files', messageId] as const;
