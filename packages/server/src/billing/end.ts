// What the app tells of the end of a workspace (track TUI26). The one answer is `platform_api.workspace_end`
// (migration 5990); this only names its columns for `billing.status` and `me.get`, and counts no day.
import { platformApi, type WorkspaceEnd } from '@erp/db';

/** SQLSTATE undefined_function: a server released before the platform migration ran. */
const UNDEFINED_FUNCTION = '42883';

/** What `workspace_end` says; null in a database that does not have it: then nothing has ended. */
export async function workspaceEndOf(tenantId: string): Promise<WorkspaceEnd | null> {
  try {
    return await platformApi().workspace_end(tenantId);
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code === UNDEFINED_FUNCTION) return null;
    throw error;
  }
}

/** The days of the end, as the contract of `billing.status` names them. */
export interface EndFacts {
  /** Cancelled and still open: the last paid day, or once it ended the day it is open until. */
  endsAt: Date | null;
  /** The last paid day a cancellation made now would have. */
  cancelEndsAt: Date | null;
  /** The last paid day, once access ended. */
  endedAt: Date | null;
  /** The day access ends or ended, where it is later than the last paid day. */
  openUntil: Date | null;
  keptUntil: Date | null;
  keepDays: number;
  endedDayUnknown: boolean;
  payOpensDays: number | null;
}

/** `WorkspaceEnd` as it is told. */
export function endFacts(end: WorkspaceEnd): EndFacts {
  // `goneAt` of an ended workspace: nobody can use it any more, by the database's clock.
  const gone = end.endedAt !== null && end.goneAt !== null;
  const lastDay = end.endsAt ?? end.endedAt;
  const later = lastDay && end.openUntil && end.openUntil > lastDay;
  return {
    endsAt: end.endsAt ?? (end.endedAt && !gone ? end.openUntil : null),
    cancelEndsAt: end.wouldEndAt,
    endedAt: gone ? end.endedAt : null,
    openUntil: later ? end.openUntil : null,
    keptUntil: end.keepUntil,
    keepDays: end.keepDays,
    endedDayUnknown: end.dayUnknown,
    payOpensDays: end.payOpensDays,
  };
}
