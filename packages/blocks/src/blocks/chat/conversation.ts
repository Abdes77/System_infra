// The pure part of the chat: what the conversation holds and how an error becomes a catalog key.
import type { AskMessage } from '../../hooks.ts';

/** The most messages the server takes in one call (the contract's limit); the oldest drop first. */
export const MAX_MESSAGES = 40;

/** The conversation after the user sent `text`: trimmed to what one call may carry. */
export function withQuestion(messages: readonly AskMessage[], text: string): AskMessage[] {
  const next: AskMessage[] = [...messages, { role: 'user', content: text }];
  const cut = next.slice(-MAX_MESSAGES);
  // A call starts with the user's turn, never with an answer whose question was cut away.
  return cut[0]?.role === 'assistant' ? cut.slice(1) : cut;
}

/** The code of a failed call, when it has one. */
export const codeOf = (error: unknown): string | undefined =>
  (error as { code?: string } | null)?.code;

/** This session or preview keeps no conversation. */
export const NOT_STORED = 'HISTORY_UNAVAILABLE';

/** The catalog key (under `records:chat.`) of what a failed question shows. */
export function errorKey(code: string | undefined): string {
  switch (code) {
    case 'DAILY_LIMIT':
      return 'error.dailyLimit';
    case 'FORBIDDEN':
      return 'error.forbidden';
    case 'TENANT_LOCKED':
      return 'error.locked';
    case 'TENANT_READ_ONLY':
      return 'error.readOnly';
    case 'AI_DECLINED':
      return 'error.declined';
    case 'AI_UNAVAILABLE':
      return 'error.unavailable';
    case 'CONVERSATION_CLOSED':
      return 'history.closed';
    case 'CONVERSATION_FULL':
      return 'history.full';
    case 'TENANT_MOVING':
      return 'error.moving';
    default:
      return 'error.failed';
  }
}

/** The catalog key (under `records:chat.`) of what a failed confirm or dismiss shows. */
export function proposalErrorKey(code: string | undefined): string {
  switch (code) {
    case 'CONFLICT':
      return 'proposal.error.conflict';
    case 'FORBIDDEN':
    case 'NOT_FOUND':
      return 'proposal.error.forbidden';
    case 'VALIDATION':
      return 'proposal.error.invalid';
    case 'QUOTA_EXCEEDED':
    case 'PROPOSAL_LIMIT':
      return 'proposal.error.limit';
    case 'PROPOSAL_EXPIRED':
      return 'proposal.error.expired';
    case 'PROPOSAL_NOT_OPEN':
      return 'proposal.error.notOpen';
    case 'PROPOSAL_WITHHELD':
      return 'proposal.error.withheld';
    case 'TENANT_READ_ONLY':
      return 'error.readOnly';
    case 'TENANT_LOCKED':
      return 'error.locked';
    case 'TENANT_MOVING':
      return 'error.moving';
    case 'CONVERSATION_CLOSED':
      return 'history.closed';
    default:
      return 'proposal.error.failed';
  }
}
