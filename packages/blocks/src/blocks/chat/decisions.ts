// What stands between the card of a proposed change and the presses on it. The hook behind
// `Decisions` lives above the messages, keyed by proposal id, so that what was decided outlives a
// card that goes (TUI16S10 writes it).
import type { ProposalPart } from './proposal.ts';

export interface Decision {
  busy: 'confirm' | 'dismiss' | null;
  /** What the server answered. */
  settled: 'confirmed' | 'dismissed' | null;
  /** Under `records:chat.`. */
  errorKey: string | null;
  /** No answer came: the outcome is not known. */
  unknown: boolean;
  /** Of a CONFLICT, only fields the person sees. */
  changedFields: readonly string[];
}

export interface Decisions {
  of(proposalId: string): Decision | undefined;
  confirm(part: ProposalPart, seq: number | null): void;
  dismiss(part: ProposalPart, seq: number | null): void;
  /** Reads the conversation again, sends nothing. */
  checkAgain(proposalId: string): void;
  /** Null: no question can be asked now. */
  askAgain: ((question: string) => void) | null;
  /** For an answer that was withheld afterwards. */
  settledIn(seq: number): readonly ('confirmed' | 'dismissed')[];
}

export interface ProposalCardProps {
  part: ProposalPart;
  seq: number | null;
  question: string | null;
  decisions: Decisions | null;
}
