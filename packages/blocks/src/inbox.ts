// What the runtime gives the inbox blocks (TUI17). The reads and writes join `InboxAccess` with the
// inbox data layer; the runtime's half is `packages/runtime/src/data/inbox.ts`.
import { useBlockRuntime } from './hooks.ts';

export interface InboxAccess {
  /** The tenant has the AI replies (`inbox.ai.reply`). */
  readonly ai: boolean;
  /** Files of a message can be read (`files.attachments`, and a client that calls it). */
  readonly files: boolean;
  /**
   * The member may change the configuration. It only chooses a sentence or a link; the server
   * decides every right.
   */
  readonly mayCustomize: boolean;
}

/** The inbox, or null without the feature `inbox.core` or a client that calls it. */
export function useInbox(): InboxAccess | null {
  return useBlockRuntime('useInbox').inbox ?? null;
}
