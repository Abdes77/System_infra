// Isolation inputs of `assistant.*`. The settings (TAS8S09r) are the caller's own row: no input names
// a user or a tenant, so there is nothing of tenant B to swap in.
//
// The turns (TAS1S04): `turn` names a turn of the owner that is done, whose answer names records and
// proposals of its tenant; `continue` and `cancel` name one that is `working`, which either would
// change. B's id in its place is `NOT_FOUND` (no turn of this user in A). `send` names the done turn
// again, so the valid call answers what is stored. B's conversation in its place is `NOT_FOUND`; B's
// file and record are not looked at, because nothing of a known turn is taken from the input. B's turn
// id is no swap here: in A it is an unused id, so it starts a turn of A, whose answer repeats the id
// that was sent, and the harness takes any id of B in an answer for a leak. That case, and a new turn
// with a foreign file, are in `test/assistant/turn-procedures.test.ts` (attack 4).
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'assistant.settingsGet': { input: () => undefined, swap: {} },
  'assistant.settingsSet': { input: () => ({ speakAnswers: true }), swap: {} },
  'assistant.send': {
    input: (t) => ({
      turnId: t.assistantTurnId,
      conversationId: t.aiConversationId,
      text: 'How many records are there?',
      files: [t.assistantFileId],
      place: { typeId: t.typeId, recordId: t.recordId },
    }),
    swap: {
      aiConversationId: 'aiConversationId',
      assistantFileId: 'assistantFileId',
      recordId: 'recordId',
    },
  },
  'assistant.turn': {
    input: (t) => ({ turnId: t.assistantTurnId }),
    swap: { assistantTurnId: 'assistantTurnId' },
  },
  'assistant.continue': {
    input: (t) => ({ turnId: t.assistantWorkingTurnId }),
    swap: { assistantWorkingTurnId: 'assistantWorkingTurnId' },
  },
  'assistant.cancel': {
    input: (t) => ({ turnId: t.assistantWorkingTurnId }),
    swap: { assistantWorkingTurnId: 'assistantWorkingTurnId' },
  },
};
