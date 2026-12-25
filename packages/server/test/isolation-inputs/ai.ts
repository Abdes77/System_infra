// Isolation inputs of `ai.*`. `ai.ask` carries no id: the tenant is the host's and the tools read
// through the record store of the caller's own tenant (test/ai holds the tools to it). The valid
// call runs the scripted mock model, which describes the schema and counts its first type.
// `ai.converse` (T13DS03a) names the owner's stored conversation and the message id of the
// question the owner asked in it when the world was built, so the valid call is a retry answered
// from what is stored. B's conversation id in its place is `NOT_FOUND` (no conversation of this
// user in A); B's message id in its place is a new question in A's conversation, answered from A's
// records alone (no message of A carries that id, and B's stays B's).
// `ai.conversationList` (T13DS03b) carries no id: it lists the caller's conversations only, and the
// world's sentinel of B must not appear in A's answer. `ai.conversationRemove` names the owner's
// spare conversation (so the valid call leaves the other one in place); B's id in its place is
// `NOT_FOUND`. `ai.conversationGet` (T13DS04) names the owner's conversation; B's id in its place is
// `NOT_FOUND` (no conversation of this user in A), so nothing of B's is read, shown or closed.
// `ai.actionConfirm` and `ai.actionDismiss` (T13BS03B) name one each of the two proposals of the
// owner's stored answer; B's id in its place is `NOT_FOUND` (no proposal of this user in A), so
// nothing of B's is performed or dismissed. Both may be sent again: a repeat answers the same.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'ai.ask': {
    input: () => ({ messages: [{ role: 'user', content: 'How many records are there?' }] }),
    swap: {},
  },
  'ai.converse': {
    input: (t) => ({
      conversationId: t.aiConversationId,
      messageId: t.aiMessageId,
      text: 'How many records are there?',
    }),
    swap: { aiConversationId: 'aiConversationId', aiMessageId: 'aiMessageId' },
  },
  'ai.conversationList': {
    input: () => ({}),
    swap: {},
  },
  'ai.conversationGet': {
    input: (t) => ({ id: t.aiConversationId }),
    swap: { aiConversationId: 'aiConversationId' },
  },
  'ai.conversationRemove': {
    input: (t) => ({ id: t.aiSpareConversationId }),
    swap: { aiSpareConversationId: 'aiSpareConversationId' },
  },
  'ai.actionConfirm': {
    input: (t) => ({ proposalId: t.aiProposalId }),
    swap: { aiProposalId: 'aiProposalId' },
  },
  'ai.actionDismiss': {
    input: (t) => ({ proposalId: t.aiSpareProposalId }),
    swap: { aiSpareProposalId: 'aiSpareProposalId' },
  },
};
