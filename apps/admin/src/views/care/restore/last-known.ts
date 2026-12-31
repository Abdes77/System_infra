// What is last known of the restores of a customer while restoring is switched off (QU19.7): the
// customer's audit log, the one source left. Pure.
import type { AuditEntry } from '@erp/api-contract-admin';

export interface LastKnownRun {
  runId: string;
  /** The action of the run's newest entry, as the log holds it. */
  action: string;
  at: string;
  staffId: string | null;
}

/**
 * One line per run from the entries of `audit.list` (`objectKind: 'tenant_restore_run'`, newest
 * first): each run's newest entry, the newest run first, and `opened` before all of them.
 */
export function lastKnownRuns(entries: readonly AuditEntry[], opened?: string): LastKnownRun[] {
  const runs = new Map<string, LastKnownRun>();
  const newest = [...entries].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  for (const entry of newest) {
    if (entry.objectId === null || runs.has(entry.objectId)) continue;
    runs.set(entry.objectId, {
      runId: entry.objectId,
      action: entry.action,
      at: entry.at,
      staffId: entry.actorStaffId,
    });
  }
  const first = opened === undefined ? undefined : runs.get(opened);
  if (!first) return [...runs.values()];
  return [first, ...[...runs.values()].filter((run) => run !== first)];
}
