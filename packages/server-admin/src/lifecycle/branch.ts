// Exports from a Neon branch (track T11F, docs/design/part-11.md 2.13; T11FS08): with
// `NEON_API_KEY` and the Neon project of the tenant's database set, and the database's admin
// connection in the environment, an export reads the tenant's rows from a branch of the database
// made for it, so a long export neither holds back vacuum nor meets the live transaction limits;
// otherwise it reads the live database in pages and the manifest says `snapshot: 'live'`.
//
// It reuses TRST1's Neon client (`neonSource` of `../restore/neon.ts`, with `branchPrefix`
// `erp-export-`, so it never touches a restore branch) and TRST1's snapshot reads
// (`snapshotTenantDb`, `closeSnapshot` of `@erp/db`); it has no Neon client of its own.
//
//   exportSourceFor   `'branch'` when the key and the Neon projects are set, else `'live'`: what
//                     the Neon variables allow. `sourceOf` is the decision of an export: it also
//                     asks that the environment names the database, because a snapshot read
//                     reaches no other (TS6BS09a). A database that only the registry knows is
//                     read live, through its sealed credential.
//   exportSource      the export runner's source (`export.ts`, phase `source`): per operation it
//                     opens the branch `erp-export-<operation id>` (from the head, one read-only
//                     endpoint) waiting at most what is left of the slice minus
//                     EXPORT_BRANCH_WAIT_RESERVE_MS; a branch not ready by then is kept and the
//                     phase answers `more` (the next slice finds it by name and waits again). The
//                     cursor keeps the ref only: project, branch and endpoint ids, never a host, a
//                     URL or a password. Tenant rows are read through `snapshotTenantDb` with the
//                     database id kept in the cursor and that database's override (`reopen` after a
//                     restart), so a tenant that moves meanwhile is still read from the branch as it
//                     was made; platform and sign-in rows stay live. An export that reads live keeps
//                     the database id too: `export.ts` begins it again when the tenant moved
//                     (TS6DS06c). A branch counts only when the tenant still lives in its database
//                     once it is ready: one made after a switch, or found by its name after a holder
//                     died, may lack rows, so it is deleted and the phase begins again. A live
//                     export answers `wait` while its tenant's last switch has not settled
//                     (`move-settle.ts`, TS6DS06e); a branch does not, because it is read by the
//                     kept database id and never by a route a process keeps. `close` (at `finish`, and the kind's `cleanup` when
//                     the export failed or was cancelled) ends the snapshot pools and deletes the
//                     branch: by the ref of a finished source phase, else by the branch's name
//                     (a process that ended inside `open` left no ref, or not every id).
//   exportBranches    hourly part (LIFECYCLE_HOURLY): `sweep` of `erp-export-*` branches older
//                     than EXPORT_BRANCH_MAX_AGE_MS that a dead export left.
//
// `NEON_PROJECT_ID_<DATABASE ID>` names the project of a tenant database, `NEON_PROJECT_ID` that of
// the platform and of `main` and of nothing else (`neonProjectIdFromEnv`): a database without a
// project of its own is never looked for in the platform's. The key goes only to `neonSource`,
// which sends it in the `Authorization` header to Neon's API and nowhere else; nothing here logs or
// keeps it.
import {
  authDb,
  closeSnapshot,
  datedPartsDatabaseIds,
  getTenantDb,
  type SnapshotOverride,
  snapshotTenantDb,
  type TenantDb,
} from '@erp/db';
import {
  type NeonSource,
  neonProjectIdFromEnv,
  neonProjectIdsFromEnv,
  neonSource,
} from '../restore/neon.ts';
import {
  PLATFORM_DATABASE,
  RestoreSourceError,
  RestoreSourceNotReadyError,
  type RestoreSourceRef,
} from '../restore/source.ts';
import type { ExportSource } from './export.ts';
import { switchSettlesAt } from './move-settle.ts';
import type { LifecyclePartContext, LifecyclePartReport } from './operations.ts';

type Env = Record<string, string | undefined>;

/** Where an export of a database reads tenant rows (design 2.13). */
export type ExportSourceKind = 'branch' | 'live';

/** The name prefix of every branch an export makes; its `sweep` deletes nothing else. */
export const EXPORT_BRANCH_PREFIX = 'erp-export-';
/** What the wait for a ready branch leaves of the slice (the brief: what is left minus 2 s). */
export const EXPORT_BRANCH_WAIT_RESERVE_MS = 2_000;
/** Export branches older than this are removed by `exportBranches`. */
export const EXPORT_BRANCH_MAX_AGE_MS = 24 * 60 * 60 * 1000;
/** One call to Neon of an export: well inside the 60-second lease. */
const EXPORT_CALL_TIMEOUT_MS = 10_000;
/** The hourly sweep does not start with less of its budget left. */
const SWEEP_RESERVE_MS = 2_000;

const DATABASE_ID = /^[a-z0-9_]{1,63}$/;

/**
 * `'branch'` when `NEON_API_KEY` is set and the database's Neon project is known
 * (`NEON_PROJECT_ID_<ID>`; for `main` `NEON_PROJECT_ID`) together with the platform's (the branch
 * holds both); else `'live'`. It reads the Neon variables only: an export asks `sourceOf`. TS6E
 * gives it a registry entry.
 */
export function exportSourceFor(databaseId: string, env: Env = process.env): ExportSourceKind {
  if (!env.NEON_API_KEY?.trim()) return 'live';
  const projectOf = neonProjectIdFromEnv(env);
  return projectOf(databaseId) && projectOf(PLATFORM_DATABASE) ? 'branch' : 'live';
}

/**
 * Where an export reads the rows of a tenant of `databaseId`, the one decision of `open`: from a
 * branch when `exportSourceFor` allows it and the environment names the database's admin
 * connection, else live. No database is opened to tell.
 */
async function sourceOf(databaseId: string, env: Env): Promise<ExportSourceKind> {
  if (exportSourceFor(databaseId, env) === 'live') return 'live';
  const named = await datedPartsDatabaseIds({ env, registry: false });
  return named.includes(databaseId) ? 'branch' : 'live';
}

/** Test seams of the export source and the sweep; each defaults to the real thing. */
export interface ExportBranchOptions {
  /** The environment, read at every call; `process.env` by default. */
  env?: () => Env;
  /** Handed to `neonSource`. */
  fetch?: typeof fetch;
  pollMs?: number;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
}

/** TRST1's Neon source on `erp-export-*` branches, from the environment. */
function exportNeon(env: Env, options: ExportBranchOptions): NeonSource {
  return neonSource({
    apiUrl: env.NEON_API_URL,
    apiKey: env.NEON_API_KEY ?? '',
    projectIdFor: neonProjectIdFromEnv(env),
    projectIds: () => neonProjectIdsFromEnv(env),
    branchPrefix: EXPORT_BRANCH_PREFIX,
    callTimeoutMs: EXPORT_CALL_TIMEOUT_MS,
    ...(options.fetch ? { fetch: options.fetch } : {}),
    ...(options.pollMs !== undefined ? { pollMs: options.pollMs } : {}),
    ...(options.now ? { now: options.now } : {}),
    ...(options.sleep ? { sleep: options.sleep } : {}),
  });
}

/** The source's state in the export's cursor (`cursor.source`): ids only. */
interface BranchState {
  kind: 'branch';
  /** The tenant's database id, fixed when the source phase began. */
  databaseId: string;
  /** The Neon ref (project, branch and endpoint ids); set once a branch was made or found. */
  ref?: RestoreSourceRef;
  /** Whether the branch was ready (the ref then names an endpoint per database). */
  ready?: boolean;
  /** Slices that found the branch not ready yet. */
  waits?: number;
}

const isBranchState = (
  state: Record<string, unknown>,
): state is BranchState & Record<string, unknown> =>
  state.kind === 'branch' &&
  typeof state.databaseId === 'string' &&
  DATABASE_ID.test(state.databaseId);

/** The key of a ref's snapshot in this process: its branch and endpoint ids. */
const refKey = (ref: RestoreSourceRef): string =>
  JSON.stringify(Object.entries(ref.ids ?? {}).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)));

/** The database id of a tenant, live. */
async function databaseIdOfTenant(tenantId: string): Promise<string | null> {
  const [row] = await authDb('admin').query<{ database_id: string }>(
    'select database_id from platform.tenants where id = $1::uuid',
    [tenantId],
  );
  return row?.database_id ?? null;
}

/**
 * The export source that chooses per operation (`sourceOf` the tenant's database):
 * a Neon branch, or the live database in pages.
 */
export function createExportSource(options: ExportBranchOptions = {}): ExportSource {
  const envOf = options.env ?? (() => process.env);
  /** Overrides of the snapshots this process opened or reopened, by `refKey`. */
  const opened = new Map<string, Record<string, SnapshotOverride>>();
  /**
   * The last ref an `open` of this process answered, by operation id: `close` ends its snapshot
   * pools when the cursor never kept it (a cancel before the source phase's checkpoint).
   */
  const known = new Map<string, RestoreSourceRef>();

  async function overridesOf(state: BranchState): Promise<Record<string, SnapshotOverride>> {
    const ref = state.ref;
    if (!ref || state.ready !== true)
      throw new RestoreSourceError('source_unavailable', 'the export branch is not open');
    const key = refKey(ref);
    let overrides = opened.get(key);
    if (!overrides) {
      // After a restart (or in another process): the endpoint hosts again from Neon.
      overrides = await exportNeon(envOf(), options).reopen(ref);
      opened.set(key, overrides);
    }
    return overrides;
  }

  const source: ExportSource = {
    snapshot: 'live',

    async open(operation, ctx, state) {
      let databaseId: string;
      if (isBranchState(state)) {
        databaseId = state.databaseId;
      } else {
        if (operation.attempts > 1 && envOf().NEON_API_KEY?.trim()) {
          // An earlier holder stopped inside `open`: a branch it left can be older than a move of
          // the tenant, and would be found by its name.
          await exportNeon(envOf(), options).closeRun(operation.id);
        }
        const found = await databaseIdOfTenant(operation.tenantId);
        if (!found || !DATABASE_ID.test(found) || (await sourceOf(found, envOf())) === 'live') {
          // The id first (`switchSettlesAt`). A branch needs no wait: no kept route leads to it.
          const wait = await switchSettlesAt(operation.tenantId, ctx.now);
          if (wait) return { wait };
          return { ready: { kind: 'live', databaseId: found }, snapshot: 'live' };
        }
        databaseId = found;
      }
      const waits =
        isBranchState(state) && Number.isSafeInteger(state.waits) ? (state.waits as number) : 0;
      try {
        const made = await exportNeon(envOf(), options).open({
          runId: operation.id,
          databaseIds: [databaseId],
          readyWithinMs: Math.max(0, ctx.left() - EXPORT_BRANCH_WAIT_RESERVE_MS),
        });
        opened.set(refKey(made.ref), made.overrides);
        known.set(operation.id, made.ref);
        const ready: BranchState = {
          kind: 'branch',
          databaseId,
          ref: made.ref,
          ready: true,
          waits,
        };
        if ((await databaseIdOfTenant(operation.tenantId)) !== databaseId) {
          // Moved while the branch was made (one per Neon project, across slices): it may be younger
          // than the switch, and then lacks what was written since. Nothing was read from it yet.
          await source.close(
            operation.tenantId,
            ready as unknown as Record<string, unknown>,
            operation.id,
          );
          return { more: {} };
        }
        return { ready: ready as unknown as Record<string, unknown>, snapshot: 'branch' };
      } catch (error) {
        if (!(error instanceof RestoreSourceNotReadyError)) throw error;
        known.set(operation.id, error.ref);
        // Kept: the next slice finds the branch by its name and waits again.
        const more: BranchState = { kind: 'branch', databaseId, ref: error.ref, waits: waits + 1 };
        return { more: more as unknown as Record<string, unknown> };
      }
    },

    tenantDb(tenantId, state): Pick<TenantDb, 'read'> {
      if (!isBranchState(state)) return getTenantDb(tenantId, 'admin');
      return {
        async read(fn) {
          const override = (await overridesOf(state))[state.databaseId];
          if (!override) {
            throw new RestoreSourceError('source_unavailable', 'the export branch has no database');
          }
          return snapshotTenantDb(tenantId, state.databaseId, override).read(fn);
        },
      };
    },

    async close(_tenantId, state, operationId) {
      if (state.kind === 'live') return;
      const kept = isBranchState(state) ? state : undefined;
      for (const ref of [kept?.ref, known.get(operationId)]) {
        const key = ref ? refKey(ref) : '';
        const overrides = opened.get(key);
        if (!overrides) continue;
        const seen = new Set<string>();
        for (const override of Object.values(overrides)) {
          const id = JSON.stringify([override.host ?? null, override.database ?? null]);
          if (seen.has(id)) continue;
          seen.add(id);
          await closeSnapshot(override);
        }
        opened.delete(key);
      }
      // Deletes the branches; an absent branch is done (safe to call twice).
      if (kept?.ref && kept.ready === true) {
        await exportNeon(envOf(), options).close(kept.ref);
      } else if (kept || envOf().NEON_API_KEY?.trim()) {
        // The source phase never finished: its cursor may name no branch, or not every one.
        await exportNeon(envOf(), options).closeRun(operationId);
      }
      known.delete(operationId);
    },
  };
  return source;
}

/** The export runner's source (`createExportRunner`'s default). */
export const exportSource: ExportSource = createExportSource();

/**
 * The hourly part `exportBranches` (`LIFECYCLE_HOURLY`): `sweep` of the `erp-export-*` branches
 * of every configured Neon project older than EXPORT_BRANCH_MAX_AGE_MS before `ctx.now`. Without
 * the key or a project it does nothing.
 */
export function createExportBranchSweep(
  options: ExportBranchOptions = {},
): (ctx: LifecyclePartContext) => Promise<LifecyclePartReport> {
  const envOf = options.env ?? (() => process.env);
  return async (ctx): Promise<LifecyclePartReport> => {
    const env = envOf();
    if (!env.NEON_API_KEY?.trim()) return { ran: false, units: 0, detail: { skipped: 'no_key' } };
    if (neonProjectIdsFromEnv(env).length === 0) {
      return { ran: false, units: 0, detail: { skipped: 'no_project' } };
    }
    if (ctx.left() < SWEEP_RESERVE_MS) {
      return { ran: false, units: 0, detail: { skipped: 'budget' } };
    }
    const removed = await exportNeon(env, options).sweep(
      new Date(ctx.now.getTime() - EXPORT_BRANCH_MAX_AGE_MS),
    );
    return { ran: true, units: removed };
  };
}

/** The hourly part of LIFECYCLE_HOURLY. */
export const exportBranches = createExportBranchSweep();
