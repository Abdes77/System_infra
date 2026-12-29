// The rows of `inbox` (packages/api-contract/src/contract/inbox.ts). Whatever speaks to a
// customer or changes who answers is asked.
import type { TenantContract } from '@erp/api-contract';
import { groundsOf, pageGrounds, rowGrounds, rowsGrounds } from './grounds.ts';
import { defineRules } from './registry.ts';

type Inbox = TenantContract['inbox'];

defineRules('inbox', {
  'ai.settings.get': {
    class: 'read',
    about:
      'Shows how the AI answers customer messages: whether it is on, its tone, limits and handover.',
    words: ['bot', 'auto reply', 'chatbot'],
    grounds: 'none',
  },
  'ai.settings.set': {
    class: 'always',
    about:
      'Replaces all settings of how the AI answers customers. Read the current settings first.',
    words: ['bot', 'auto reply', 'chatbot', 'change'],
    repeat: 'safe',
  },
  'settings.get': {
    class: 'read',
    about: 'Tells whether the inbox is set up and still fits the record types, with what is wrong.',
    words: ['messages', 'setup', 'binding'],
    grounds: 'none',
  },
  'settings.bind': {
    class: 'always',
    about: 'Connects the inbox to the published conversation, message and lead types.',
    words: ['messages', 'setup', 'activate'],
    repeat: 'safe',
  },
  // The map is the file of the template; the server refuses one that does not fit the lead type.
  'settings.bindLeads': {
    class: 'always',
    about: 'Connects the assessment of leads to the fields and the status of the lead type.',
    words: ['qualification', 'score', 'setup', 'activate'],
    repeat: 'safe',
  },
  'channels.list': {
    class: 'read',
    about: 'Lists the message channels, such as mailboxes, with their status and last error.',
    words: ['mailbox', 'email', 'whatsapp', 'connected'],
    grounds: 'none',
  },
  'channels.create': {
    class: 'never',
    why: 'It takes a secret, which is typed in the channel settings only.',
  },
  'channels.update': {
    class: 'never',
    why: 'It takes a secret, which is typed in the channel settings only.',
  },
  'channels.remove': {
    class: 'always',
    about:
      'Deletes a message channel; no more messages arrive on it. Use it only when the user asks.',
    words: ['mailbox', 'delete', 'disconnect'],
    repeat: 'safe',
    ids: { id: 'channel' },
  },
  'channels.test': {
    class: 'always',
    about: 'Tries to log in to a message channel and records the result.',
    words: ['mailbox', 'check', 'connection'],
    repeat: 'once',
    ids: { id: 'channel' },
  },
  // A second call can send another verification message, of which a day has few.
  'channels.verify': {
    class: 'always',
    about:
      'Looks for the proof that a mailbox belongs to the workspace, or sends a new verification message.',
    words: ['mailbox', 'confirm', 'unverified', 'ownership'],
    repeat: 'once',
    ids: { id: 'channel' },
  },
  'conversations.list': {
    class: 'read',
    about: 'Lists customer conversations with channel and state, with a filter and pages.',
    words: ['messages', 'chats', 'inbox', 'open'],
    grounds: groundsOf<Inbox['conversations']['list']>((output) =>
      rowsGrounds(output.items.map((item) => item.row)),
    ),
  },
  'conversations.get': {
    class: 'read',
    about: 'Shows one customer conversation with its channel and state.',
    words: ['messages', 'chat', 'thread'],
    grounds: groundsOf<Inbox['conversations']['get']>((output) => rowGrounds(output.row)),
  },
  // The end of the window tells when the customer last wrote, and that of a hold when a colleague
  // answered: values of messages, whose conversation the output does not name.
  'conversations.replyOptions': {
    class: 'read',
    about:
      'Tells how a conversation can be answered: whether the user may send, until when, the AI state and templates.',
    words: ['reply', 'window', 'whatsapp', 'template'],
    grounds: 'overflow',
  },
  'conversations.setStatus': {
    class: 'always',
    about: 'Sets a conversation to open, pending or closed.',
    words: ['close', 'reopen', 'resolve'],
    repeat: 'safe',
    ids: { id: 'conversation' },
  },
  'conversations.assign': {
    class: 'always',
    about: 'Assigns a conversation to a member of the workspace, or to nobody.',
    words: ['assignee', 'owner', 'hand over'],
    repeat: 'safe',
    ids: { id: 'conversation', userId: 'person' },
  },
  'conversations.takeOver': {
    class: 'always',
    about: "Stops the AI from answering a conversation's lead, so that the user answers.",
    words: ['pause', 'bot', 'human', 'handoff'],
    repeat: 'once',
    ids: { id: 'conversation' },
  },
  // A second call would also end a hold somebody set after the first one.
  'conversations.release': {
    class: 'always',
    about: 'Gives a conversation back to the AI, which may then answer an open customer message.',
    words: ['resume', 'bot', 'handoff'],
    repeat: 'once',
    ids: { id: 'conversation' },
  },
  // A message names its conversation by id, and the output does not say its record type; the
  // same holds for a lead's timeline.
  'messages.list': {
    class: 'read',
    about: 'Reads the messages of one conversation, newest first. Use it to see what was said.',
    words: ['chat', 'history', 'thread', 'replies'],
    grounds: 'overflow',
  },
  'messages.send': {
    class: 'always',
    about: "Sends a reply to a lead in the user's name on their channel. It cannot be taken back.",
    words: ['answer', 'write', 'email', 'whatsapp'],
    repeat: 'command',
    ids: { leadId: 'lead', conversationId: 'conversation' },
    // Without a conversation the reply goes to the one the lead wrote in last when it is sent, so
    // nobody can say before it is sent where it goes.
    card: async (_ctx, input) =>
      (input as { conversationId?: unknown }).conversationId === undefined
        ? 'hidden'
        : { rows: [], used: [] },
  },
  'messages.retry': {
    class: 'always',
    about: 'Sends a failed outgoing message again.',
    words: ['resend', 'failed', 'again'],
    repeat: 'once',
    ids: { messageId: 'message' },
  },
  'messages.approveDraft': {
    class: 'always',
    about: "Sends an AI's drafted reply to the customer, as it is or with changed text.",
    words: ['approve', 'send', 'draft', 'reply'],
    repeat: 'safe',
    ids: { messageId: 'message' },
  },
  'messages.discardDraft': {
    class: 'always',
    about: "Throws away an AI's drafted reply without sending it.",
    words: ['delete', 'reject', 'draft'],
    repeat: 'safe',
    ids: { messageId: 'message' },
  },
  // A page of unread leads can end on a lead the filter leaves out; its cursor holds that id.
  'leads.list': {
    class: 'read',
    about: 'Lists leads by their newest message, with unread count. Use it for who wrote or waits.',
    words: ['unread', 'inbox', 'contacts', 'new messages'],
    grounds: groundsOf<Inbox['leads']['list']>((output) =>
      pageGrounds(
        output.items.map((item) => item.row),
        output.nextCursor,
      ),
    ),
  },
  'leads.timeline': {
    class: 'read',
    about: "Reads one lead's messages across all channels, newest first.",
    words: ['history', 'chat', 'all messages'],
    grounds: 'overflow',
  },
  // A second call would also mark what arrived after the first one, which nobody has seen.
  'leads.markRead': {
    class: 'write',
    about: "Marks a lead's messages as read, for everybody.",
    words: ['seen', 'unread'],
    repeat: 'once',
    ids: { leadId: 'lead' },
  },
  'leads.settings.get': {
    class: 'read',
    about:
      'Shows what qualifies a lead: the budget, area, services and questions the AI goes by, and their version.',
    words: ['qualification', 'criteria', 'score'],
    grounds: 'none',
  },
  'leads.settings.set': {
    class: 'always',
    about: 'Replaces all settings of what qualifies a lead. Read the current settings first.',
    words: ['qualification', 'criteria', 'score', 'change'],
    repeat: 'safe',
  },
  // The values are a lead's own, whose record type the output does not say.
  'leads.assessment.get': {
    class: 'read',
    about:
      "Shows the AI's last assessment of a lead: score, whether it qualifies, why, and what is missing.",
    words: ['qualification', 'qualified', 'score', 'facts'],
    grounds: 'overflow',
  },
  // It costs AI tokens, and a day has few for each lead.
  'leads.assessNow': {
    class: 'always',
    about: 'Asks the AI to assess a lead again now, from its conversations. It costs AI usage.',
    words: ['qualify', 'score', 'again'],
    repeat: 'once',
    ids: { leadId: 'lead' },
  },
  // Its cursor holds the id of a suggestion, never one of a lead.
  'leads.suggestions.list': {
    class: 'read',
    about: 'Lists pairs of leads that may be the same person, with the reason.',
    words: ['duplicates', 'double', 'merge', 'same person'],
    grounds: groundsOf<Inbox['leads']['suggestions']['list']>((output) =>
      rowsGrounds(output.items.flatMap((item) => item.leads)),
    ),
  },
  // That two people nobody proved to be one are merged all the same is a line of the card.
  'leads.suggestions.accept': {
    class: 'always',
    about: 'Merges the two leads of a suggestion into the one that is kept. It cannot be undone.',
    words: ['duplicates', 'merge', 'same person'],
    repeat: 'safe',
    ids: { id: 'suggestion', keepId: 'lead' },
  },
  'leads.suggestions.dismiss': {
    class: 'always',
    about: 'Says that two suggested leads are not the same person; they are not suggested again.',
    words: ['duplicates', 'reject', 'different people'],
    repeat: 'safe',
    ids: { id: 'suggestion' },
  },
  'leads.merge': {
    class: 'always',
    about: 'Merges one lead into another, which is kept. It cannot be undone.',
    words: ['duplicates', 'join', 'same person'],
    repeat: 'safe',
    ids: { keepId: 'lead', mergeId: 'lead' },
  },
  'whatsapp.templates.list': {
    class: 'read',
    about: 'Lists the message templates of a WhatsApp channel with language and approval status.',
    words: ['approved messages', 'meta'],
    grounds: 'none',
  },
  'whatsapp.templates.sync': {
    class: 'always',
    about: 'Reads the message templates of a WhatsApp channel again from WhatsApp.',
    words: ['refresh', 'approved messages', 'meta'],
    repeat: 'once',
    ids: { channelId: 'channel' },
  },
  // The new secret is not in the answer. The version makes a second call a conflict.
  'widget.rotateKey': {
    class: 'always',
    about:
      'Gives the website chat a new secret and ends every open chat session. Only when the user asks.',
    words: ['website chat', 'key', 'security', 'visitors'],
    repeat: 'safe',
    ids: { id: 'channel' },
  },
  'test.receive': {
    class: 'always',
    about: 'Makes up an incoming customer message on a test channel, to try the inbox.',
    words: ['simulate', 'try', 'demo'],
    repeat: 'once',
    ids: { channelId: 'channel' },
  },
});
