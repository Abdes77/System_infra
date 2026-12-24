// What the runtime gives the block `meetings` (TUI17). The reads and writes join `MeetingsAccess`
// with the meetings data layer; the runtime's half is `packages/runtime/src/data/meetings.ts`.
import { useBlockRuntime } from './hooks.ts';

export interface MeetingsAccess {
  /** The IANA time zone of the member's browser; `UTC` when the browser names none. */
  readonly timeZoneOfMember: string;
  /**
   * The member may change the configuration. It only chooses a sentence or a link; the server
   * decides every right.
   */
  readonly mayCustomize: boolean;
}

/** The meetings, or null without the feature `schedule.core` or a client that calls it. */
export function useMeetings(): MeetingsAccess | null {
  return useBlockRuntime('useMeetings').meetings ?? null;
}
