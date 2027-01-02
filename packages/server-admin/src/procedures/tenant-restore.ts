// `tenantRestore.*` (docs/design/part-38.md §2.13, §2.14, §4.1; TRST1S08): staff preview, start,
// cancel and follow the restore of one tenant to a past moment. The procedures only write the run
// row (`requestRun`), or end a run before its swap (`cancelRun`), and open no tenant database (track T12H):
// the tenant's audit entry, with the staff job's event, is written by a pass of the staff tasks
// (`../restore/due.ts`), which the request starts and waits some seconds for, so it still answers why an
// entry was refused. The job `staff.tenant_restore.run` does the work. `CONFLICT` `background_off`, and nothing
// written, where no host reaches the tenant's database. Every procedure that
// names a tenant or a run first asks the tenant's feature `tenant_restore` (`assertRestoreFeature`,
// by the run's tenant for a run id), so a restore takes two deliberate steps: the feature switched
// on for that tenant (`overrides.setFeature`), then the request. A `RestoreError` answers with the
// existing shapes: `VALIDATION` with `data.issues[{ path, code }]`, `CONFLICT` with `data.reason`,
// `FORBIDDEN` with `data.reason: 'feature_off'`, `NOT_FOUND`. No answer holds record data or a
// URL: `get` returns the run's report (counts and ids). `preview`, `start` and `cancel` are audited
// as every staff change (their row names the run's tenant and the run); `get` and `list` are
// read-only.
import { authDb, type Row, TenantMovingError } from '@erp/db';
import { restoreRuntimeSource } from '../jobs/tenant-restore.ts';
import { DELETION_BEGUN } from '../lifecycle/operations.ts';
import {
  cancelRun,
  entryRefusal,
  loadRestoreRun,
  type RestoreActor,
  RestoreError,
  type RestoreRun,
  requestRun,
  stepDue,
} from '../restore/engine.ts';
import { assertRestoreFeature, RESTORE_FEATURE } from '../restore/feature.ts';
import { failedInPass, needBackground, seenWithin, startPass } from '../staff-tasks/index.ts';
import { type AdminContext, impl } from './base.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_LIMIT = 50;

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** The input field a refusal code of a request is about; `idPath` for `invalid_id`. */
function pathOf(code: string, idPath: string): string {
  switch (code) {
    case 'invalid_id':
    case 'not_cancellable':
      return idPath;
    case 'invalid_time':
    case 'at_in_future':
    case 'at_too_old':
    case 'source_unavailable':
      return 'at';
    case 'reason_length':
      return 'reason';
    case 'preview_required':
    case 'preview_expired':
    case 'preview_used':
      return 'previewRunId';
    case 'subdomain_mismatch':
      return 'confirmSubdomain';
    case 'access_review_required':
      return 'confirmAccessChanges';
    case 'deleted_review_required':
      return 'confirmDeleted';
    case 'keep_deleted_unknown':
      return 'keepDeleted';
    default:
      return idPath;
  }
}

/** Runs `fn`, answering a `RestoreError` with the staff API's error of its kind. */
async function mapped<T>(errors: unknown, idPath: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (!(error instanceof RestoreError)) throw error;
    const raise = errors as Raise;
    const make = raise[error.kind];
    if (!make) throw error;
    switch (error.kind) {
      case 'VALIDATION':
        throw make({ data: { issues: [{ path: pathOf(error.code, idPath), code: error.code }] } });
      case 'CONFLICT':
      case 'FORBIDDEN':
        throw make({ data: { reason: error.code } });
      default:
        throw make();
    }
  }
}

const invalidId = (): RestoreError => new RestoreError('VALIDATION', 'invalid_id');

const actorOf = (context: AdminContext): RestoreActor => ({
  staffId: context.staff.staffId,
  requestId: context.requestId,
  via: 'api',
});

/** How a request leaves what needs the tenant's database to a pass. */
const leftOver = {
  entry: 'due',
  ready: (databaseId: string) => needBackground([databaseId]),
} as const;

/** Starts a pass and waits for what the request left over; the run as it is then. */
function stepDone(runId: string): Promise<RestoreRun | null> {
  startPass();
  return seenWithin(
    () => loadRestoreRun(runId),
    (run) => !run || !stepDue(run),
  );
}

/** `stepDone` of a new run; throws why its entry was refused, as if the request had written it. */
async function entered(runId: string): Promise<void> {
  const run = await stepDone(runId);
  const refused = run && entryRefusal(run);
  if (!run || !refused) return;
  if (refused.moving) throw new TenantMovingError(run.tenantId, '');
  // The pass has reported it.
  if (refused.code === 'internal') throw failedInPass();
  throw new RestoreError(refused.code === DELETION_BEGUN ? 'CONFLICT' : 'VALIDATION', refused.code);
}

/** The run of a run id, or `NOT_FOUND`; its tenant's feature must be on. */
async function runOf(runId: string): Promise<RestoreRun> {
  if (!UUID.test(runId)) throw invalidId();
  const run = await loadRestoreRun(runId);
  if (!run) throw new RestoreError('NOT_FOUND', 'run_not_found');
  await assertRestoreFeature(run.tenantId);
  return run;
}

/** The audit row of a request names the run's tenant and the run. */
const recordAudit = (context: AdminContext, tenantId: string, runId: string) =>
  context.audit.record(undefined, { target: `tenant:${tenantId}`, detail: { runId } });

const iso = (value: Date | null): string | null => (value === null ? null : value.toISOString());

export const tenantRestorePreview = impl.tenantRestore.preview.handler(
  async ({ input, context, errors }) =>
    mapped(errors, 'tenantId', async () => {
      if (!UUID.test(input.tenantId)) throw invalidId();
      await assertRestoreFeature(input.tenantId);
      const { runId } = await requestRun(
        { tenantId: input.tenantId, at: input.at, reason: input.reason },
        actorOf(context),
        { source: restoreRuntimeSource(), ...leftOver },
      );
      await entered(runId);
      await recordAudit(context, input.tenantId, runId);
      return { runId };
    }),
);

export const tenantRestoreStart = impl.tenantRestore.start.handler(
  async ({ input, context, errors }) =>
    mapped(errors, 'previewRunId', async () => {
      if (!UUID.test(input.previewRunId)) throw invalidId();
      // The feature of the dry run's tenant; a run id that names no run is `preview_required`
      // (`requestRun`), as one that names no finished dry run.
      const preview = await loadRestoreRun(input.previewRunId);
      if (preview) await assertRestoreFeature(preview.tenantId);
      const { runId } = await requestRun(
        {
          previewRunId: input.previewRunId,
          confirmSubdomain: input.confirmSubdomain,
          restoreRemovedAccess: input.restoreRemovedAccess,
          confirmAccessChanges: input.confirmAccessChanges,
          keepDeleted: input.keepDeleted,
          confirmDeleted: input.confirmDeleted,
        },
        actorOf(context),
        { source: restoreRuntimeSource(), ...leftOver },
      );
      await entered(runId);
      await recordAudit(context, (preview as RestoreRun).tenantId, runId);
      return { runId };
    }),
);

export const tenantRestoreCancel = impl.tenantRestore.cancel.handler(
  async ({ input, context, errors }) =>
    mapped(errors, 'runId', async () => {
      const run = await runOf(input.runId);
      const { state } = await cancelRun(run.id, actorOf(context), {
        source: restoreRuntimeSource(),
        ...leftOver,
      });
      await stepDone(run.id);
      await recordAudit(context, run.tenantId, run.id);
      return { state };
    }),
);

export const tenantRestoreGet = impl.tenantRestore.get.handler(async ({ input, errors }) =>
  mapped(errors, 'runId', async () => {
    const run = await runOf(input.runId);
    return {
      id: run.id,
      tenantId: run.tenantId,
      at: run.at.toISOString(),
      dryRun: run.dryRun,
      previewId: run.previewId,
      state: run.state,
      reason: run.reason,
      options: {
        ...(typeof run.options.restoreRemovedAccess === 'boolean'
          ? { restoreRemovedAccess: run.options.restoreRemovedAccess }
          : {}),
        ...(typeof run.options.confirmAccessChanges === 'boolean'
          ? { confirmAccessChanges: run.options.confirmAccessChanges }
          : {}),
      },
      report: run.report,
      errorCode: run.errorCode,
      requestedBy: run.requestedBy,
      via: run.via === 'command' ? ('command' as const) : ('api' as const),
      createdAt: run.createdAt.toISOString(),
      startedAt: iso(run.startedAt),
      swappedAt: iso(run.swappedAt),
      finishedAt: iso(run.finishedAt),
    };
  }),
);

// ---- list ----

// Year 0000 passes `Date.parse`, but PostgreSQL has no such year.
const CURSOR_TIME = /^(?!0000)\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

/**
 * The cursor of a list ordered by a time and an id: base64url of `<time, UTC with
 * microseconds>|<id>`. The lists of `lifecycle.ts` use it too.
 */
export const encodeCursor = (createdAt: string, id: string): string =>
  Buffer.from(`${createdAt}|${id}`, 'utf8').toString('base64url');

/** The time and id of a cursor whose id matches `idPattern`; null when it is malformed. */
export function decodeCursor(
  cursor: string,
  idPattern: RegExp = UUID,
): { createdAt: string; id: string } | null {
  if (!/^[A-Za-z0-9_-]+$/.test(cursor)) return null;
  const buffer = Buffer.from(cursor, 'base64url');
  if (buffer.toString('base64url') !== cursor) return null;
  const [createdAt, id, ...rest] = buffer.toString('utf8').split('|');
  if (rest.length > 0 || !createdAt || !id || !idPattern.test(id) || !CURSOR_TIME.test(createdAt)) {
    return null;
  }
  const time = Date.parse(createdAt);
  // A day the month does not have would roll over: refused, as any time PostgreSQL would refuse.
  if (
    !Number.isFinite(time) ||
    new Date(time).toISOString().slice(0, 19) !== createdAt.slice(0, 19)
  ) {
    return null;
  }
  return { createdAt, id };
}

export const tenantRestoreList = impl.tenantRestore.list.handler(async ({ input, errors }) =>
  mapped(errors, 'tenantId', async () => {
    const cursor = input.cursor === undefined ? null : decodeCursor(input.cursor);
    if (input.cursor !== undefined && !cursor) {
      throw (errors as Raise).VALIDATION?.({
        data: { issues: [{ path: 'cursor', code: 'invalid_cursor' }] },
      });
    }
    const where: string[] = [];
    const params: unknown[] = [];
    const param = (value: unknown): string => {
      params.push(value);
      return `$${params.length}`;
    };
    if (input.tenantId !== undefined) {
      if (!UUID.test(input.tenantId)) throw invalidId();
      await assertRestoreFeature(input.tenantId);
      where.push(`r.tenant_id = ${param(input.tenantId)}::uuid`);
    } else {
      // Without a tenant: the runs of every tenant whose feature is on now (docs/DECISIONS.md).
      where.push(
        `exists (select 1 from platform_api.tenant_runtime(r.tenant_id) rt
                  where rt.features ? ${param(RESTORE_FEATURE)})`,
      );
    }
    if (cursor) {
      where.push(
        `(r.created_at, r.id) < (${param(cursor.createdAt)}::timestamptz, ${param(cursor.id)}::uuid)`,
      );
    }
    const limit = input.limit ?? DEFAULT_LIMIT;
    const rows = await authDb('admin').query<Row>(
      `select r.id::text as id, r.tenant_id::text as tenant_id, r.at, r.dry_run, r.state,
              r.created_at, r.finished_at,
              to_char(r.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as created_key
         from platform.tenant_restore_runs r
        where ${where.join(' and ')}
        order by r.created_at desc, r.id desc
        limit ${limit + 1}`,
      params,
    );
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    const time = (value: unknown): string => new Date(value as string | Date).toISOString();
    return {
      rows: page.map((row) => ({
        id: String(row.id),
        tenantId: String(row.tenant_id),
        at: time(row.at),
        dryRun: row.dry_run === true,
        state: String(row.state) as RestoreRun['state'],
        createdAt: time(row.created_at),
        finishedAt: row.finished_at === null ? null : time(row.finished_at),
      })),
      nextCursor:
        rows.length > limit && last
          ? encodeCursor(String(last.created_key), String(last.id))
          : null,
    };
  }),
);
