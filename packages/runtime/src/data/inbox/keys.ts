// The query keys of the inbox (`inbox.*`): `['inbox', tenantId, userId, ...]`. Not under `records`, so the
// device copy never stores customers' messages; the tenant is the second part, so the feed's `all`
// and `reset` reach them, and the user the third: what one member read is never drawn for the next. They stand apart from `../keys.ts`, which is in the shell of the app.
import type { InboxLeadFilter } from '@erp/blocks';

export const inboxPrefix = (tenantId: string, userId: string) =>
  ['inbox', tenantId, userId] as const;

/** The list of leads under one filter; its three entries are those of `pages.ts`. */
export const inboxLeadsKey = (tenantId: string, userId: string, filter: InboxLeadFilter) =>
  [...inboxPrefix(tenantId, userId), 'leads', filter] as const;

/** The messages of a lead; its three entries are those of `pages.ts`. */
export const inboxTimelineKey = (tenantId: string, userId: string, leadId: string) =>
  [...inboxPrefix(tenantId, userId), 'timeline', leadId] as const;

/** What is read beside a lead's messages: its record (`row`) and its conversations. */
export const inboxLeadKey = (tenantId: string, userId: string, leadId: string) =>
  [...inboxPrefix(tenantId, userId), 'lead', leadId] as const;

/** The reply options of every conversation; the conversation's id follows. */
export const inboxReplyKey = (tenantId: string, userId: string) =>
  [...inboxPrefix(tenantId, userId), 'reply'] as const;
/** The files of one message. */
export const inboxFilesKey = (tenantId: string, userId: string, messageId: string | null) =>
  [...inboxPrefix(tenantId, userId), 'files', messageId] as const;
