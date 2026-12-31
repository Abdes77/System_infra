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
// TINB2S10: the valid `inbox.channels.create` adds a WhatsApp channel of A for the number of A's
// spare `whatsapp_cloud` connection (proven against the world's fake Graph API; A holds the
// business account's route already); with B's spare connection in its place the connection is
// not found in A (`inbox_connection_invalid`) and nothing is proven, claimed or written. The
// world gives each tenant a WhatsApp channel and a widget channel: `inbox.whatsapp.templates.*`
// and `inbox.widget.rotateKey` with B's channel ids answer NOT_FOUND and change nothing of B; the
// valid `sync` queues one sync of A's channel and the valid `rotateKey` rotates A's widget secret
// (its version read again before every call).
//
// The AI's procedures (TINB3S08): `inbox.ai.settings.set` reads A's settings version first
// (`prepare`), so its valid call stores A's settings; `takeOver` and `release` take a conversation
// id, swapped for B's (`NOT_FOUND`, B's holds unchanged); `approveDraft` and `discardDraft` take a
// message id, swapped for B's (`NOT_FOUND`). The world seeds no AI draft and no procedure makes one,
// so their valid call names A's inbound message and answers `VALIDATION` `inbox_not_draft` (422),
// after the caller's rights on A's conversation passed.
//
// The leads' procedures (TINB4S08): the world binds each tenant's lead map and gives it a second lead
// and the open suggestion that the two are one person. `inbox.leads.assessment.get` and `.assessNow`
// take a lead id, `suggestions.accept` and `.dismiss` the suggestion's, `merge` both leads': each is
// swapped for B's (`NOT_FOUND`, nothing of B changed). The valid calls run in this order on A's one
// pair: dismissed, accepted after all (the merge is queued, no job runs here), and asked for again.
// The pair is between strangers, so the last two name its `peopleKey` (TINB4S08b), read before.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { newId } from '@erp/db/id';
import { templatesDir } from '../../../../tools/seed/templates.mjs';
import type { ProcedureEntry, ProcedureInputs, TenantIds } from './types.ts';

/** The lead map of the CRM template, as `inbox.settings.bindLeads` takes it. */
const leadMap = () =>
  JSON.parse(readFileSync(join(templatesDir, 'crm', 'inbox', 'lead-map.json'), 'utf8'));

/** The version of A's settings as `inbox.ai.settings.get` or its twin answered it in `prepare`. */
let settingsVersion = 0;
const readVersion =
  (path: 'inbox.ai.settings.get' | 'inbox.leads.settings.get'): ProcedureEntry['prepare'] =>
  async (call) => {
    const res = (await call(path)) as { status: number; data?: { version?: number } };
    if (res.status === 200 && typeof res.data?.version === 'number') {
      settingsVersion = res.data.version;
    }
  };

/** The `peopleKey` of A's open suggestion, which a confirmation between strangers names. */
let peopleKey: string | undefined;
const readPeopleKey: ProcedureEntry['prepare'] = async (call, ids) => {
  const res = (await call('inbox.leads.suggestions.list', {})) as {
    status: number;
    data?: { items?: { id: string; peopleKey: string }[] };
  };
  const found = res.data?.items?.find((s) => s.id === ids.inboxSuggestionId);
  if (found) peopleKey = found.peopleKey;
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
  // The valid call adds a WhatsApp channel of A through A's spare connection (its account proven,
  // its route claimed); B's connection id in its place is refused before any proof or claim.
  'inbox.channels.create': {
    input: (t) => ({
      kind: 'whatsapp',
      name: `${t.subdomain} added channel`,
      externalId: t.inboxWaSpareNumber,
      connectionId: t.inboxWaSpareConnectionId,
    }),
    swap: { inboxWaSpareConnectionId: 'inboxWaSpareConnectionId' },
  },
  'inbox.channels.update': byChannel((t) => ({
    expectedVersion: t.inboxChannelVersion,
    name: `${t.subdomain} renamed channel`,
  })),
  'inbox.channels.test': byChannel(),
  // A's test channel needs no mailbox proof (`verified`); B's channel id: NOT_FOUND (TINB2S16).
  'inbox.channels.verify': byChannel(),
  'inbox.test.receive': {
    input: (t) => ({
      channelId: t.inboxChannelId,
      from: `${t.subdomain}-visitor`,
      text: 'Hello from the isolation suite',
    }),
    swap: { inboxChannelId: 'inboxChannelId' },
  },
  'inbox.channels.remove': byChannel((t) => ({ expectedVersion: t.inboxChannelVersion })),
  'inbox.whatsapp.templates.list': {
    input: (t) => ({ channelId: t.inboxWaChannelId }),
    swap: { inboxWaChannelId: 'inboxWaChannelId' },
  },
  'inbox.whatsapp.templates.sync': {
    input: (t) => ({ channelId: t.inboxWaChannelId }),
    swap: { inboxWaChannelId: 'inboxWaChannelId' },
  },
  'inbox.widget.rotateKey': {
    input: (t) => ({ id: t.inboxWidgetChannelId, expectedVersion: t.inboxWidgetChannelVersion }),
    swap: { inboxWidgetChannelId: 'inboxWidgetChannelId' },
  },
  'inbox.conversations.list': { input: () => ({}), swap: {} },
  'inbox.conversations.get': byConversation(),
  'inbox.conversations.replyOptions': byConversation(),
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
      expectedVersion: settingsVersion,
      settings: { business: { name: 'Isolation suite' } },
    }),
    swap: {},
    prepare: readVersion('inbox.ai.settings.get'),
  },
  'inbox.conversations.takeOver': byConversation(),
  'inbox.conversations.release': byConversation(),
  'inbox.messages.approveDraft': byMessage(),
  'inbox.messages.discardDraft': byMessage(),
  'inbox.leads.list': { input: () => ({}), swap: {} },
  'inbox.leads.timeline': byLead(),
  'inbox.leads.markRead': byLead(),
  'inbox.settings.bindLeads': { input: () => ({ map: leadMap() }), swap: {} },
  'inbox.leads.settings.get': { input: () => undefined, swap: {} },
  'inbox.leads.settings.set': {
    input: () => ({ expectedVersion: settingsVersion, settings: { qualifyingScore: 60 } }),
    swap: {},
    prepare: readVersion('inbox.leads.settings.get'),
  },
  'inbox.leads.assessment.get': byLead(),
  'inbox.leads.assessNow': byLead(),
  'inbox.leads.suggestions.list': { input: () => ({}), swap: {} },
  'inbox.leads.suggestions.dismiss': {
    input: (t) => ({ id: t.inboxSuggestionId }),
    swap: { inboxSuggestionId: 'inboxSuggestionId' },
    // The pair is listed no more after it, and the two calls that follow name its people.
    prepare: readPeopleKey,
  },
  'inbox.leads.suggestions.accept': {
    input: (t) => ({
      id: t.inboxSuggestionId,
      keepId: t.inboxLeadId,
      strangersConfirmed: true,
      ...(peopleKey === undefined ? {} : { peopleKey }),
    }),
    swap: { inboxSuggestionId: 'inboxSuggestionId', inboxLeadId: 'inboxLeadId' },
    prepare: readPeopleKey,
  },
  'inbox.leads.merge': {
    input: (t) => ({
      keepId: t.inboxLeadId,
      mergeId: t.inboxOtherLeadId,
      strangersConfirmed: true,
      ...(peopleKey === undefined ? {} : { peopleKey }),
    }),
    swap: { inboxLeadId: 'inboxLeadId', inboxOtherLeadId: 'inboxOtherLeadId' },
    prepare: readPeopleKey,
  },
};
