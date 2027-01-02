// How a request waits for the operation it made due (`tenants.export`, `tenants.delete`; track T12H): it starts a pass
// of the staff tasks and looks at the operation's row, wherever its slices run, until there is something to
// answer. The row alone says it; the request opens no tenant database and runs no slice.
import { type OperationRow, readOperationRow } from '../lifecycle/operations.ts';
import { seenWithin, startPass } from '../staff-tasks/index.ts';

/**
 * What the request made due: its `not_before` (ISO time, of the platform database's clock, which every claim reads
 * too), and the last checkpoint the row had by then.
 */
export interface MadeDue {
  at: string;
  checkpointAt: string | null;
}

/**
 * Whether nothing more comes within seconds: the operation ended, or a slice since `due` put it back to wait,
 * holds it for the tenant's own names or failed, which is tried again once its lease is over (a claim keeps the
 * error of the slice before, and one that is made due has none). What the row of one that was taken over says of
 * an earlier look does not count: every slice that waits or holds keeps its position first.
 */
export function rests(row: OperationRow, due: MadeDue): boolean {
  const looked = row.checkpoint_at !== due.checkpointAt;
  if (row.state === 'queued') return looked && Date.parse(row.not_before) > Date.parse(due.at);
  if (row.state === 'running') {
    return row.error_code !== null || (looked && row.progress?.waitingFor === 'names');
  }
  return true;
}

/** Starts a pass and answers the operation's row once it rests, else as it is when the time of a request is over. */
export function lookedAfter(operationId: string, due: MadeDue): Promise<OperationRow | null> {
  startPass();
  return seenWithin(
    () => readOperationRow(operationId),
    (row) => !row || rests(row, due),
  );
}
