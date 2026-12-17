// Isolation inputs of the inbox's administrator procedures (TINBS11; docs/design/part-36.md 5 and
// 6): every procedure that takes a channel id swaps in B's test channel, which must answer
// NOT_FOUND and leave B's channel, its secret box and its route unchanged. The world binds each
// tenant's inbox and gives it a test channel (`inboxChannelId`), whose version is read again
// before every call. `remove` comes last, so the calls before it find A's channel.
//
// The member procedures (TINBS17): each id of a lead, conversation or message swaps in B's, which
// A's store cannot read: `NOT_FOUND`, and nothing of B returned or changed. The world gives each
// tenant a lead with a conversation and an inbound message (stored by the ingest) and a failed
// outbound message; `setStatus` and `assign` read the conversation's version again before every
// call; the valid `retry` queues A's failed message again (it runs once).
//
// The AI's procedures (TINB3S08): `inbox.ai.settings.set` reads A's settings version first
// (`prepare`), so its valid call stores A's settings; `takeOver` and `release` take a conversation
// id, swapped for B's (`NOT_FOUND`, B's holds unchanged); `approveDraft` and `discardDraft` take a
// message id, swapped for B's (`NOT_FOUND`). The world seeds no AI draft and no procedure makes one,
// so their valid call names A's inbound message and answers `VALIDATION` `inbox_not_draft` (422),
// after the caller's rights on A's conversation passed.
import { newId } from '@erp/db/id';
import type { ProcedureEntry, ProcedureInputs, TenantIds } from './types.ts';

/** The version of A's AI settings as `inbox.ai.settings.get` answered it in `prepare`. */
let aiSettingsVersion = 0;
const readAiVersion: ProcedureEntry['prepare'] = async (call) => {
  const res = (await call('inbox.ai.settings.get')) as {
    status: number;
    data?: { version?: number };
  };
  if (res.status === 200 && typeof res.data?.version === 'number') {
    aiSettingsVersion = res.data.version;
  }
};

const byMessage = (): ProcedureEntry => ({
  input: (t) => ({ messageId: t.inboxMessageId }),
  swap: { inboxMessageId: 'inboxMessageId' },
  valid: [422],
});

const byConversation = (
  extra: (t: TenantIds) => Record<string, unknown> = () => ({}),
): ProcedureEntry => ({
  input: (t) => ({ id: t.inboxConversationId, ...extra(t) }),
  swap: { inboxConversationId: 'inboxConversationId' },
});
const byLead = (): ProcedureEntry => ({
  input: (t) => ({ leadId: t.inboxLeadId }),
  swap: { inboxLeadId: 'inboxLeadId' },
});

const byChannel = (
  extra: (t: TenantIds) => Record<string, unknown> = () => ({}),
): ProcedureEntry => ({
  input: (t) => ({ id: t.inboxChannelId, ...extra(t) }),
  swap: { inboxChannelId: 'inboxChannelId' },
});

export const procedures: ProcedureInputs = {
  'inbox.settings.get': { input: () => undefined, swap: {} },
  // Binds A's inbox again to its published types.
  'inbox.settings.bind': { input: () => undefined, swap: {} },
  'inbox.channels.list': { input: () => undefined, swap: {} },
  // The valid call adds a second test channel of A with a fresh account (its route claimed).
  'inbox.channels.create': {
    input: (t) => ({
      kind: 'test',
      name: `${t.subdomain} added channel`,
      externalId: `${t.subdomain}-added-${newId()}`,
      secrets: { secret: `${t.subdomain}-added-signing-secret` },
    }),
    swap: {},
  },
  'inbox.channels.update': byChannel((t) => ({
    expectedVersion: t.inboxChannelVersion,
    name: `${t.subdomain} renamed channel`,
  })),
  'inbox.channels.test': byChannel(),
  'inbox.test.receive': {
    input: (t) => ({
      channelId: t.inboxChannelId,
      from: `${t.subdomain}-visitor`,
      text: 'Hello from the isolation suite',
    }),
    swap: { inboxChannelId: 'inboxChannelId' },
  },
  'inbox.channels.remove': byChannel((t) => ({ expectedVersion: t.inboxChannelVersion })),
  'inbox.conversations.list': { input: () => ({}), swap: {} },
  'inbox.conversations.get': byConversation(),
  'inbox.conversations.setStatus': byConversation((t) => ({
    expectedVersion: t.inboxConversationVersion,
    status: 'pending',
  })),
  'inbox.conversations.assign': byConversation((t) => ({
    expectedVersion: t.inboxConversationVersion,
    userId: t.memberId,
  })),
  'inbox.messages.list': {
    input: (t) => ({ conversationId: t.inboxConversationId }),
    swap: { inboxConversationId: 'inboxConversationId' },
  },
  // One case with B's lead and A's conversation, one with A's lead and B's conversation.
  'inbox.messages.send': {
    input: (t) => ({
      leadId: t.inboxLeadId,
      conversationId: t.inboxConversationId,
      text: 'A reply from the isolation suite',
      commandId: newId(),
    }),
    swap: { inboxLeadId: 'inboxLeadId', inboxConversationId: 'inboxConversationId' },
  },
  'inbox.messages.retry': {
    input: (t) => ({ messageId: t.inboxFailedMessageId }),
    swap: { inboxFailedMessageId: 'inboxFailedMessageId' },
  },
  'inbox.ai.settings.get': { input: () => undefined, swap: {} },
  'inbox.ai.settings.set': {
    input: () => ({
      expectedVersion: aiSettingsVersion,
      settings: { business: { name: 'Isolation suite' } },
    }),
    swap: {},
    prepare: readAiVersion,
  },
  'inbox.conversations.takeOver': byConversation(),
  'inbox.conversations.release': byConversation(),
  'inbox.messages.approveDraft': byMessage(),
  'inbox.messages.discardDraft': byMessage(),
  'inbox.leads.list': { input: () => ({}), swap: {} },
  'inbox.leads.timeline': byLead(),
  'inbox.leads.markRead': byLead(),
};
