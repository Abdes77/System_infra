// Where a tenant restore reads the past from (docs/design/part-38.md §2.3; track TRST1): a
// `RestoreSource` makes a snapshot of the databases at a moment and answers, per database id, an
// override of the configured admin URL (`{ host?, database? }`) that `snapshotTenantDb` and
// `snapshotPlatformDb` of `@erp/db` apply. A `ref` holds host ids and database names only, never
// a URL or a password, so it can be kept in the run row and given to `reopen` after a restart.
// The engine opens, reopens and closes snapshots through this interface only.
//
// `RESTORE_SOURCE` chooses: `none` (default; every call refused), `fake` (local copies of the
// databases, `fake.ts`), `neon` (a branch of the Neon project, `neon.ts`; refused without
// `NEON_API_KEY` or `NEON_PROJECT_ID`).
import type { SnapshotOverride } from '@erp/db';
import { PLATFORM_DATABASE_ID } from '@erp/db/snapshot-fake';
import { fakeSource } from './fake.ts';
import { neonProjectIdFromEnv, neonProjectIdsFromEnv, neonSource } from './neon.ts';

export type RestoreSourceKind = 'none' | 'fake' | 'neon';

export type RestoreSourceErrorCode = 'source_unavailable' | 'source_failed' | 'source_refused';

/**
 * A refusal (`source_unavailable`) or a failure (`source_failed`) of a restore source, or a stored
 * reference that names something the source did not make for this run (`source_refused`): nothing
 * it names is read or deleted, and staff are told (alert `restore_source_refused`).
 */
export class RestoreSourceError extends Error {
  readonly code: RestoreSourceErrorCode;
  constructor(code: RestoreSourceErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'RestoreSourceError';
    this.code = code;
  }
}

/**
 * An `open` with `readyWithinMs` whose snapshot was not ready within that time (T11FS08): what it
 * made is kept and `ref` names it so far (ids only), so the next `open` of the same run finds it
 * and a `close(ref)` removes it. Its code is `source_failed` for a caller that does not wait.
 */
export class RestoreSourceNotReadyError extends RestoreSourceError {
  readonly ref: RestoreSourceRef;
  constructor(ref: RestoreSourceRef) {
    super('source_failed', 'the snapshot is not ready yet');
    this.name = 'RestoreSourceNotReadyError';
    this.ref = ref;
  }
}

/** The id of the platform database among the keys of `overrides` and `ref.databases`. */
export const PLATFORM_DATABASE = PLATFORM_DATABASE_ID;

/** How a source finds its snapshot again: plain JSON, host ids and database names only. */
export interface RestoreSourceRef {
  kind: RestoreSourceKind;
  runId: string;
  /** Per database id (`platform` for the platform database): the snapshot's host id and/or name. */
  databases: Record<string, { hostId?: string; database?: string }>;
  /** Further ids of the source: the fake source's tag and captures, a Neon branch id. */
  ids: Record<string, string>;
}

export interface RestoreSourceOpenInput {
  /** The run's id (a UUID from `newId()`). */
  runId: string;
  /**
   * The moment to restore to. The restore engine always passes it and `fakeSource` refuses an
   * open without it; `neonSource` makes the branch from the head without it (an export, T11FS08).
   */
  at?: Date;
  /** The tenant database ids the run reads; the platform database is always included. */
  databaseIds: readonly string[];
  /**
   * How long this `open` may wait for its snapshot to be ready, in milliseconds (T11FS08). When
   * given and it passes first, `neonSource` keeps what it made and throws
   * `RestoreSourceNotReadyError`
   * (the next `open` of the same run finds it and waits again); without it the source's own
   * bound applies and a snapshot not ready in time is removed (TRST1).
   */
  readyWithinMs?: number;
}

export interface RestoreSourceOpened {
  ref: RestoreSourceRef;
  /** Per database id, `platform` included: what `snapshotTenantDb`/`snapshotPlatformDb` take. */
  overrides: Record<string, SnapshotOverride>;
}

export interface RestoreSource {
  readonly kind: RestoreSourceKind;
  /** The earliest moment this source can restore to, or null when it has none. */
  window(): Promise<Date | null>;
  /** Makes the run's snapshot at `at`; repeatable for the same run. */
  open(input: RestoreSourceOpenInput): Promise<RestoreSourceOpened>;
  /** The overrides of an opened snapshot again (a resumed run). */
  reopen(ref: RestoreSourceRef): Promise<Record<string, SnapshotOverride>>;
  /** Removes the snapshot; safe to call twice. */
  close(ref: RestoreSourceRef): Promise<void>;
  /** Removes snapshots older than `olderThan` that dead runs left; answers how many. */
  sweep(olderThan: Date): Promise<number>;
}

/** A source that refuses every call with `source_unavailable`. */
function refusingSource(kind: RestoreSourceKind, why: string): RestoreSource {
  const refuse = (): Promise<never> =>
    Promise.reject(new RestoreSourceError('source_unavailable', why));
  return { kind, window: refuse, open: refuse, reopen: refuse, close: refuse, sweep: refuse };
}

/**
 * The source `RESTORE_SOURCE` names: `none` when unset or empty, `fake` with the tag `default`,
 * `neon` with `NEON_API_URL` (default Neon's) and `NEON_API_KEY`, refused without the key or
 * `NEON_PROJECT_ID`. Any other value gives a source that refuses every call.
 */
export function restoreSource(
  env: Record<string, string | undefined> = process.env,
): RestoreSource {
  const name = (env.RESTORE_SOURCE ?? '').trim() || 'none';
  switch (name) {
    case 'none':
      return refusingSource('none', 'no restore source is configured (RESTORE_SOURCE=none)');
    case 'fake':
      return fakeSource({ tag: 'default', env });
    case 'neon': {
      const apiKey = env.NEON_API_KEY?.trim() ?? '';
      if (!apiKey) return refusingSource('neon', 'NEON_API_KEY is not set');
      if (!env.NEON_PROJECT_ID?.trim()) return refusingSource('neon', 'NEON_PROJECT_ID is not set');
      try {
        return neonSource({
          apiUrl: env.NEON_API_URL?.trim() || undefined,
          apiKey,
          projectIdFor: neonProjectIdFromEnv(env),
          projectIds: () => neonProjectIdsFromEnv(env),
        });
      } catch (error) {
        if (error instanceof RestoreSourceError) return refusingSource('neon', error.message);
        throw error;
      }
    }
    default:
      return refusingSource('none', 'RESTORE_SOURCE names no known source (none, fake, neon)');
  }
}

export { fakeSource, neonSource };
