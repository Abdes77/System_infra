// The errors of a tenant restore (docs/design/part-38.md §4.1, §4.2; track TRST1). A request is
// refused with a `RestoreError` of a kind and a code; a run that stops ends with a code only. Codes
// reach the run row, the audit rows and the logs; messages never do, so a source's error text (a
// URL, a password) or the run's reason can never leak through them.
import { SnapshotError, TenantReachOffError } from '@erp/db';
import { FakeSnapshotError } from '@erp/db/snapshot-fake';
import { RestoreSourceError } from './source.ts';

export type RestoreErrorKind = 'VALIDATION' | 'FORBIDDEN' | 'CONFLICT' | 'NOT_FOUND';

/** A refused request or call of the engine: the kind of the staff API's error and its code. */
export class RestoreError extends Error {
  readonly kind: RestoreErrorKind;
  readonly code: string;
  constructor(kind: RestoreErrorKind, code: string) {
    super(code);
    this.name = 'RestoreError';
    this.kind = kind;
    this.code = code;
  }
}

/** A run refused at its check phase (a guard) or stopped by the engine with a code of its own. */
export class RestoreRefusal extends Error {
  readonly code: string;
  /** What changed, as entries of ids and prints (review.ts); never a value of a record. */
  readonly changed: readonly string[];
  constructor(code: string, changed: readonly string[] = []) {
    super(code);
    this.name = 'RestoreRefusal';
    this.code = code;
    this.changed = changed;
  }
}

/** The run row changed under the worker: ended, or its lease taken after it ran out. */
export class LeaseLost extends Error {}

/** A guard's code: a name, optionally `:` and one id (`changed_since:records`). */
export const REFUSAL_CODE = /^[a-z][a-z0-9_]{0,62}(?::[A-Za-z0-9_.-]{1,120})?$/;

/** The codes a run may end with besides the refusals of its guards. */
const KNOWN_CODES: ReadonlySet<string> = new Set([
  // The sources (source.ts) and the snapshot reads (@erp/db).
  'source_unavailable',
  'source_failed',
  'source_refused',
  'snapshot_invalid_override',
  'snapshot_host_refused',
  'snapshot_no_database',
  'snapshot_live_refused',
  // The owner functions of the stage and the swap (@erp/db restore.ts).
  'invalid_table',
  'invalid_column',
  'wrong_tenant',
  'invalid_argument',
  'stage_missing',
  'foreign_key_blocked',
  // The engine itself.
  'phase_unavailable',
  'internal',
]);

/** What the command says of a tenant whose database it does not reach. */
const DATABASE_UNREACHED = 'database_unreached';

/**
 * The one code of the swap function that names a table (@erp/db, migration 3811): the rows of a
 * table it compares and never writes are not the snapshot's any more.
 */
const CHANGED_SINCE = /^changed_since:[a-z_][a-z0-9_]{0,62}$/;

/**
 * The code a failure ends a run with: a refusal's own code, a known code of a source, a snapshot
 * read or an owner function, else `internal`. Never the error's message.
 */
export function failureCode(error: unknown): string {
  if (error instanceof RestoreRefusal || error instanceof RestoreError) {
    return REFUSAL_CODE.test(error.code) ? error.code : 'internal';
  }
  // No run ends with it: the run waits for a host that reaches the database. The command prints it.
  if (error instanceof TenantReachOffError) return DATABASE_UNREACHED;
  if (
    error instanceof RestoreSourceError ||
    error instanceof SnapshotError ||
    error instanceof FakeSnapshotError
  ) {
    return KNOWN_CODES.has(error.code) ? error.code : 'internal';
  }
  // An owner function refuses with SQLSTATE P0001 and the code as the whole message.
  const e = error as { code?: unknown; message?: unknown } | null;
  if (e?.code === 'P0001' && typeof e.message === 'string') {
    if (KNOWN_CODES.has(e.message) || CHANGED_SINCE.test(e.message)) return e.message;
  }
  return 'internal';
}
