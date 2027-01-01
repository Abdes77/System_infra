// What stands between the card of a proposed change and the presses on it. The hook behind
// `Decisions` (`useDecisions`) lives above the messages, keyed by proposal id, so that what was
// decided outlives a card that goes. The pure rules here say how the card stands after a press.
import type { BlockDataError, ProposalOutcome } from '../../hooks.ts';
import { codeOf, proposalErrorKey } from './conversation.ts';
import { isOpen, type ProposalPart, reasonKey } from './proposal.ts';

export interface Decision {
  /** On its way to the server. */
  busy: 'confirm' | 'dismiss' | null;
  /** What the server answered. */
  settled: 'confirmed' | 'dismissed' | null;
  /** What a confirm that was answered gave. */
  outcome: ProposalOutcome | null;
  /** The code of the server's refusal. */
  code: string | null;
  /** Under `records:chat.`. */
  errorKey: string | null;
  /** No answer came, or none that says what was done: the outcome is not known. */
  unknown: boolean;
  /** Of a CONFLICT, only fields the person sees. */
  changedFields: readonly string[];
  /** The reading of the conversation that began after the answer, or after its absence. */
  reread: 'going' | 'failed' | 'done' | null;
  /** The last reading failed; it stays so while the next one is on its way. */
  unread: boolean;
  /** The result is still to be said in the live region. */
  tell: boolean;
}

export const UNDECIDED: Decision = {
  busy: null,
  settled: null,
  outcome: null,
  code: null,
  errorKey: null,
  unknown: false,
  changedFields: [],
  reread: null,
  unread: false,
  tell: false,
};

export interface Decisions {
  of(proposalId: string): Decision | undefined;
  confirm(part: ProposalPart, seq: number | null): void;
  dismiss(part: ProposalPart, seq: number | null): void;
  /** Reads the conversation again, sends nothing. */
  checkAgain(part: ProposalPart, seq: number | null): void;
  /** Null: no question can be asked now. */
  askAgain: ((question: string) => void) | null;
  /** For an answer that was withheld afterwards; `unknown` for a press that got no answer. */
  settledIn(seq: number): readonly ('confirmed' | 'dismissed' | 'unknown')[];
  /** The card has the result in words: the live region says it once. */
  say(proposalId: string, sentence: string): void;
}

export interface ProposalCardProps {
  part: ProposalPart;
  seq: number | null;
  question: string | null;
  decisions: Decisions | null;
}

/** What a refusal made of the proposal; a code that is not here leaves the state to the reading. */
const REFUSED_AS: Readonly<Record<string, Pick<ProposalPart, 'state' | 'code'>>> = {
  CONFLICT: { state: 'failed', code: 'conflict' },
  FORBIDDEN: { state: 'failed', code: 'forbidden' },
  VALIDATION: { state: 'failed', code: 'invalid' },
  PROPOSAL_LIMIT: { state: 'failed', code: 'limit_runs' },
  PROPOSAL_EXPIRED: { state: 'expired' },
};

/** Refusals after which the proposal can be confirmed as before; the last three come before any work. */
const STAYS_OPEN: ReadonlySet<string> = new Set([
  'QUOTA_EXCEEDED',
  'TENANT_READ_ONLY',
  'TENANT_LOCKED',
  'UNAUTHENTICATED',
  'SIGNIN_REQUIRED',
]);

/** The answer of a workspace that is being moved: it can come in the middle of the work. */
const MOVING = 'TENANT_MOVING';

/** A refusal that says nothing of the change itself, under a code of the block's own. */
const REFUSED = 'PROPOSAL_REFUSED';

/** Refusals that name no state: what became of the proposal, only a reading tells. */
const NAMES_NO_STATE: ReadonlySet<string> = new Set([
  'NOT_FOUND',
  'PROPOSAL_NOT_OPEN',
  'PROPOSAL_WITHHELD',
  'CONVERSATION_CLOSED',
  REFUSED,
]);

/**
 * The code of a refused press. A `VALIDATION` at the proposal itself (a feature that was switched
 * off) and a `CONFLICT` with a reason (a command id somebody else used) have the codes of a change
 * that is not valid and of a record that changed, but are neither.
 */
export function refusalCode(error: unknown): string | undefined {
  const code = codeOf(error);
  const { issues, reason } = (error ?? {}) as Partial<BlockDataError>;
  const ofProposal = code === 'VALIDATION' && issues?.some((i) => i.path === 'proposalId');
  return ofProposal || (code === 'CONFLICT' && reason !== undefined) ? REFUSED : code;
}

/** Whether the outcome is not known although the server answered: `code` says only why. */
export const isUnsure = (code: string | undefined): code is string => code === MOVING;

/** Whether the server refused the press with `code`; any other failure is no answer. */
export const isRefusal = (code: string | undefined): code is string =>
  code !== undefined &&
  (Object.hasOwn(REFUSED_AS, code) || STAYS_OPEN.has(code) || NAMES_NO_STATE.has(code));

/** Said for a press whose outcome nobody knows. */
export const UNKNOWN_KEY = 'proposal.unknown';

export interface Standing {
  part: ProposalPart;
  /** Under `records:chat.`: said in the place of the state, which is not known. */
  instead: string | null;
  /** Under `records:chat.`: said beside the state. */
  note: string | null;
}

/** What stands in the place of a card once nothing is kept any more (under `records:chat.`). */
export function goneKey(part: ProposalPart, decision: Decision | undefined): string {
  const state = decision?.settled ?? part.state;
  if (state === 'confirmed' || state === 'dismissed') return `proposal.state.${state}`;
  if (decision?.busy) return 'proposal.state.sent';
  if (decision?.unknown) return UNKNOWN_KEY;
  return isOpen(part) && part.begun ? 'proposal.state.begunUnsure' : 'proposal.error.notOpen';
}

/** An answered press as the part shows it: a decided proposal is never open again. */
function settledPart(part: ProposalPart, { settled, outcome }: Decision): ProposalPart {
  if (settled === null || part.state === settled) return part;
  const { begun: _begun, code: _code, ...rest } = part;
  if (settled === 'dismissed') return { ...rest, state: settled };
  const { typeId, recordId, runId } = outcome ?? {};
  return {
    ...rest,
    state: settled,
    ...(typeId === undefined ? {} : { typeId }),
    ...(recordId === undefined ? {} : { recordId }),
    ...(runId === undefined ? {} : { runId }),
  };
}

/**
 * How the card stands: the part as it was read last, unless the server has answered a press since.
 * An answer of the server holds until a reading that began after it is on screen.
 */
export function standingOf(read: ProposalPart, decision: Decision | undefined): Standing {
  if (!decision || decision.busy) return { part: read, instead: null, note: null };
  const part = settledPart(read, decision);
  const { settled, code, unknown, reread } = decision;
  if (settled) return { part, instead: null, note: codeNote(part, code) };
  // Another reading, begun before the press was given up, can have brought the end already.
  const ended = part.state === 'confirmed' || part.state === 'dismissed';
  if (reread !== 'done') {
    if (unknown && !ended) {
      return { part, instead: UNKNOWN_KEY, note: code === null ? null : proposalErrorKey(code) };
    }
    if (code !== null && isOpen(part)) {
      const as = Object.hasOwn(REFUSED_AS, code) ? REFUSED_AS[code] : undefined;
      if (as) return { part: { ...part, ...as }, instead: null, note: null };
      if (NAMES_NO_STATE.has(code)) return { part, instead: proposalErrorKey(code), note: null };
    }
  }
  // A begun one says itself that the result is not known.
  if (unknown && code === null)
    return { part, instead: null, note: isOpen(part) && !part.begun ? UNKNOWN_KEY : null };
  return { part, instead: null, note: codeNote(part, code) };
}

/** The refusal beside the state, unless the state says as much or has left it behind. */
function codeNote(part: ProposalPart, code: string | null): string | null {
  if (code === null || ((STAYS_OPEN.has(code) || code === MOVING) && !isOpen(part))) return null;
  // A dismiss is refused so while another tab's Confirm is begun, and that can be confirmed again.
  if (code === 'PROPOSAL_NOT_OPEN' && isOpen(part)) return null;
  const key = proposalErrorKey(code);
  if (part.state === 'expired' && code === 'PROPOSAL_EXPIRED') return null;
  if (
    part.state === 'failed' &&
    (Object.hasOwn(REFUSED_AS, code) || reasonKey(part.code) === key)
  ) {
    return null;
  }
  return key;
}
