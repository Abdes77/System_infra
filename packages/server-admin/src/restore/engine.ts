// The tenant restore engine (docs/design/part-38.md §2.11, §2.12, §4.1, §4.2, §4.4; track TRST1):
// - `requestRun` checks a request, writes the run row and the tenant's `tenant.restore.requested`
//   entry, or leaves the entry to the run (`entry: 'due'`, the staff procedures: a request opens no tenant);
// - `advanceRun` claims the run's 60-second lease and moves it through the phase table
//   (`RESTORE_PHASES`) within a time budget, saving its position in the run row after every step,
//   so a stop at any point (a crash, the budget) resumes where it was;
// - `cancelRun` ends a run before its swap; the rest of a cancel can be left over in the same way;
// - `enterRun` and `endCancel` do what was left over (`due.ts`, the pass of the staff tasks);
// - `failRun` ends a run that changed nothing live `failed` with a code from outside its phases
//   (the staff job when the tenant's feature `tenant_restore` is off, TRST1S08).
// A failure before the swap ends the run `failed` with a code: the snapshot is closed, the stage
// cleared, the tenant's `tenant.restore.failed` entry and the staff row `tenantRestore.finished`
// written. Codes only reach the run row, the audit rows and what is thrown out of the engine; the
// reason stays in the run row and the staff log of the request.
//
// What a request leaves over is a mark in `phase_cursor`, and the mark goes once the work is done:
//   entryDue    the entry `tenant.restore.requested` is not written yet. Whoever holds the run (the pass, the
//               job, the command) writes it before anything else, under its claim, with the job's event; when it
//               cannot be written the run ends `failed`, and the cursor keeps why for the request (`refused`);
//   cancelDue   the run is `cancelled`, and its snapshot, stage and log entries are still to be seen to.
//               No run that ended has a lease: whoever does it takes the mark for 60 seconds (`cancelTaken`).
//
// A phase is a function of the table: it does one step of its work and answers either the next
// state or `again` (its position saved with `saveCursor`). `counting` (count.ts, TRST1S05b) fills
// the report of design 3.3; `staging` (stage.ts) and `swapping` (swap.ts, TRST1S06) replace the
// tenant's rows in one transaction; `finishing` of a real run rebuilds the tenant's queue
// pointers. A swap ended by the transaction limit leaves the run in `needs_command`, whose phase
// is the swap again (the command resumes it without a limit). In the swap's states a run is ended
// `failed`, or left waiting for the command, only with the run's lock held and no entry of the swap
// in the tenant's log (`decideSwap`): while another worker's swap is open the run stays as it is, and
// a run whose swap was applied always goes on to `auth`. The lease is renewed while a phase from
// the swap on works. From the swap's commit on, an error
// never ends a run `failed`: it stays in its phase and is resumed. `auth` (access.ts, TRST1S07)
// narrows the tenant's sign-in rows after the swap, in the same call as the swap whatever the
// budget (the restored tenant never waits for it), and the check phase refuses
// `no_owner_after`.
import {
  type Actor,
  AUDIT_LOG_SOURCE,
  authDb,
  closeSnapshot,
  commitChange,
  getTenantDb,
  type Json,
  type JsonObject,
  type OutboxEvent,
  type Row,
  restoreStageClear,
  type SnapshotOverride,
  type SqlRunner,
  snapshotPlatformDb,
  snapshotTenantDb,
  TENANT_TABLES,
  type TenantDb,
  TenantMovingError,
  TenantReachOffError,
  type TenantReadTx,
  type TenantTableInfo,
  tenantReach,
  withTickReach,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { rebuildPointers } from '@erp/jobs';
import { type ObjectStore, objectStore } from '@erp/server/adapters';
import { staffAudit } from '../audit.ts';
import {
  lifecycleOperationGuard,
  OTHER_REGION,
  removalBegunSql,
  servedElsewhere,
} from '../lifecycle/operations.ts';
import { lockTenant } from '../tenant-lock.ts';
import { authPhase, noOwnerAfter } from './access.ts';
import { COUNT_PAGE_KEYS, countingPhase } from './count.ts';
import { type DeletedChoice, deletedChoice } from './deleted.ts';
import { failureCode, LeaseLost, REFUSAL_CODE, RestoreError, RestoreRefusal } from './errors.ts';
// Registers the replay hook `intake.stop`: every way into a restore passes this file.
import './intake.ts';
import './knowledge-replay.ts';
import { checkRestoreGuards } from './replay.ts';
import { accessToReview } from './review.ts';
import {
  PLATFORM_DATABASE,
  type RestoreSource,
  RestoreSourceError,
  type RestoreSourceRef,
  restoreSource,
} from './source.ts';
import { stagingPhase } from './stage.ts';
import { APPLIED_ACTION, decideSwap, RUN_OBJECT, SwapUnsettled, swappingPhase } from './swap.ts';

export { RestoreError, RestoreRefusal } from './errors.ts';
export { RUN_OBJECT } from './swap.ts';

export type RestoreRunState =
  | 'requested'
  | 'snapshot'
  | 'checking'
  | 'counting'
  | 'staging'
  | 'swapping'
  | 'auth'
  | 'finishing'
  | 'needs_command'
  | 'done'
  | 'failed'
  | 'cancelled';

const TERMINAL: ReadonlySet<RestoreRunState> = new Set(['done', 'failed', 'cancelled']);
/** How many unconfirmed changes a failed run's report names. */
const NOT_CONFIRMED_MAX = 200;
/** The states of the swap: a failure there that changed nothing ends the run `failed`. */
const SWAP_STATES: readonly RestoreRunState[] = ['swapping', 'needs_command'];
/** The states a run can still be cancelled in, and a failure ends it `failed` in. */
const BEFORE_SWAP: readonly RestoreRunState[] = [
  'requested',
  'snapshot',
  'checking',
  'counting',
  'staging',
];

/** How long a claim holds a run, in seconds; renewed with every save. */
export const LEASE_SECONDS = 60;
/** How often the lease is renewed while a phase from the swap on works, in milliseconds. */
export const RENEW_EVERY_MS = (LEASE_SECONDS * 1000) / 4;
/** The time one `advanceRun` call works when the caller names none, in milliseconds. */
export const DEFAULT_BUDGET_MS = 20_000;
/** How long a finished dry run can be started from, in milliseconds. */
export const PREVIEW_VALID_MS = 24 * 3_600_000;
/** How far in the past a restore point must be, in milliseconds. */
export const MIN_AGE_MS = 60_000;
/** The staff log's row written when a run ends. */
export const FINISHED_ACTION = 'tenantRestore.finished';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_TIME =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}(?::?\d{2})?)$/i;

/** Who asks: a staff member, through the API or the command. */
export interface RestoreActor {
  staffId: string;
  requestId: string;
  via: 'api' | 'command';
}

/** A dry run (`tenantRestore.preview`). */
export interface DryRunRequest {
  tenantId: string;
  /** ISO 8601 with `Z` or an offset, or a Date. */
  at: string | Date;
  reason: string;
}

/** A real run of a finished dry run (`tenantRestore.start`). */
export interface RealRunRequest extends DeletedChoice {
  previewRunId: string;
  confirmSubdomain: string;
  restoreRemovedAccess?: boolean;
  confirmAccessChanges?: boolean;
}

export interface RequestRunOptions {
  source?: RestoreSource;
  now?: () => Date;
  /** More events of the request's change (the job event), or a function of the run id. Of `now` only. */
  events?: readonly OutboxEvent[] | ((runId: string) => readonly OutboxEvent[]);
  /**
   * `now` (the default): the tenant's entry is written here. `due`: nothing of the tenant is opened; the run
   * is marked, and whoever takes it first writes the entry with the event of the staff job.
   */
  entry?: 'now' | 'due';
  /** Asked with the tenant's database once nothing else refuses the request; a throw refuses it, nothing written. */
  ready?: (databaseId: string) => Promise<void>;
}

/** A row of `platform.tenant_restore_runs`. */
export interface RestoreRun {
  id: string;
  tenantId: string;
  at: Date;
  dryRun: boolean;
  previewId: string | null;
  reason: string;
  options: JsonObject;
  requestedBy: string;
  via: string;
  state: RestoreRunState;
  phaseCursor: JsonObject;
  sourceKind: string | null;
  sourceRef: JsonObject;
  report: JsonObject;
  errorCode: string | null;
  leaseOwner: string | null;
  leaseUntil: Date | null;
  createdAt: Date;
  startedAt: Date | null;
  swappedAt: Date | null;
  finishedAt: Date | null;
}

const COLUMNS = `id, tenant_id, at, dry_run, preview_id, reason, options, requested_by, via, state,
  phase_cursor, source_kind, source_ref, report, error_code, lease_owner, lease_until, created_at,
  started_at, swapped_at, finished_at`;

const asObject = (value: unknown): JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonObject)
    : typeof value === 'string'
      ? asObject(JSON.parse(value))
      : {};
const asDate = (value: unknown): Date | null =>
  value === null || value === undefined ? null : new Date(value as string | Date);

/**
 * Where the run row keeps the id of its last claim: each claim of the lease writes a new one. Two
 * workers can have one lease owner (a job's event is its owner, and can run twice at once), so the
 * owner alone does not say whose write it is; the claim does. It is no option of the run.
 */
const CLAIM = 'claim';
const withoutClaim = ({ [CLAIM]: _claim, ...options }: JsonObject): JsonObject => options;

function runOf(row: Row): RestoreRun {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    at: asDate(row.at) as Date,
    dryRun: row.dry_run === true,
    previewId: row.preview_id === null ? null : String(row.preview_id),
    reason: String(row.reason),
    options: withoutClaim(asObject(row.options)),
    requestedBy: String(row.requested_by),
    via: String(row.via),
    state: String(row.state) as RestoreRunState,
    phaseCursor: asObject(row.phase_cursor),
    sourceKind: row.source_kind === null ? null : String(row.source_kind),
    sourceRef: asObject(row.source_ref),
    report: asObject(row.report),
    errorCode: row.error_code === null ? null : String(row.error_code),
    leaseOwner: row.lease_owner === null ? null : String(row.lease_owner),
    leaseUntil: asDate(row.lease_until),
    createdAt: asDate(row.created_at) as Date,
    startedAt: asDate(row.started_at),
    swappedAt: asDate(row.swapped_at),
    finishedAt: asDate(row.finished_at),
  };
}

/** The staff job that works on a run (`../jobs/tenant-restore.ts`); its event goes with the run's entry. */
export const TENANT_RESTORE_JOB = 'staff.tenant_restore.run';
const REQUESTED_ACTION = 'tenant.restore.requested';

/** The mark of a run whose entry is not written yet: the request's id, and whether the job's event goes with it. */
interface EntryDue {
  job: boolean;
  requestId: string;
}

/** The mark `entryDue` of the run, or null. */
function entryDueOf(run: RestoreRun): EntryDue | null {
  if (run.phaseCursor.entryDue === undefined) return null;
  const { job, requestId } = asObject(run.phaseCursor.entryDue);
  return { job: job === true, requestId: typeof requestId === 'string' ? requestId : run.id };
}

/** Whether something a request left over is still to be done. */
export const stepDue = (run: RestoreRun): boolean =>
  run.phaseCursor.entryDue !== undefined || run.phaseCursor.cancelDue === true;

/**
 * Why the run ended at its entry: the code, and whether the tenant's database took no change because it is
 * being moved. Null for any other run.
 */
export function entryRefusal(run: RestoreRun): { code: string; moving: boolean } | null {
  const { code, moving } = asObject(run.phaseCursor.refused);
  return typeof code === 'string' ? { code, moving: moving === true } : null;
}

const platform = (): SqlRunner => authDb('admin');

/** The run row, or null when there is none. */
export async function loadRestoreRun(runId: string): Promise<RestoreRun | null> {
  if (typeof runId !== 'string' || !UUID.test(runId)) return null;
  const [row] = await platform().query(
    `select ${COLUMNS} from platform.tenant_restore_runs where id = $1::uuid`,
    [runId],
  );
  return row ? runOf(row) : null;
}

/**
 * The totals of a run's report the audit rows carry: counts only. `forTenant`: for the row in the
 * tenant's own log, whose readers must not learn how much their colleagues made for themselves
 * (autobuild/SPEC.md Q47.14). The rows of the tables `personal_*` and the events `personal.*` are
 * not in its sums, which no reader could cut later; `tables` still counts every table.
 */
export function reportTotals(
  report: JsonObject,
  { forTenant = false }: { forTenant?: boolean } = {},
): JsonObject {
  const totals: Record<string, number> & JsonObject = {
    tables: 0,
    removed: 0,
    added: 0,
    kept: 0,
    setAside: 0,
    objectsMissing: 0,
    objectsNewer: 0,
    usersChanged: 0,
    rolesChanged: 0,
  };
  const tables = asObject(report.tables);
  for (const [name, value] of Object.entries(tables)) {
    const t = asObject(value);
    totals.tables = Number(totals.tables) + 1;
    if (forTenant && name.startsWith('personal_')) continue;
    for (const key of ['removed', 'added', 'kept'] as const) {
      const n = Number(t[key]);
      if (Number.isFinite(n)) totals[key] = Number(totals[key]) + n;
    }
  }
  const outbox = asObject(report.outbox);
  const setAside = Number(outbox.setAside);
  if (Number.isFinite(setAside)) totals.setAside = setAside;
  const links = Number(asObject(report.links).revoked);
  if (links > 0) totals.linksRevoked = links;
  if (forTenant) {
    for (const [topic, value] of Object.entries(asObject(outbox.byTopic))) {
      const n = Number(value);
      if (topic.startsWith('personal.') && Number.isFinite(n)) {
        totals.setAside = Number(totals.setAside) - n;
      }
    }
  }
  const deleted = Number(asObject(report.deleted).total);
  if (deleted > 0) totals.deletedBack = deleted;
  for (const [key, name] of [
    ['comments', 'commentsBack'],
    ['files', 'filesBack'],
  ] as const) {
    const back = Number(asObject(asObject(report.deleted)[key]).total);
    if (back > 0) totals[name] = back;
  }
  const objects = asObject(report.objects);
  for (const [key, field] of [
    ['objectsMissing', 'missing'],
    ['objectsNewer', 'newerKept'],
  ] as const) {
    const n = Number(objects[field]);
    if (Number.isFinite(n)) totals[key] = n;
  }
  const changed = asObject(report.access).tenantRolesChanged;
  if (Array.isArray(changed)) totals.usersChanged = changed.length;
  const roles = asObject(report.access).roleDefinitionsChanged;
  if (Array.isArray(roles)) totals.rolesChanged = roles.length;
  return totals;
}

// ---- audit ----

/** Thrown inside a change whose entry is already there (a resumed end): nothing is written. */
class AlreadyWritten extends Error {}

/**
 * One entry of the tenant's audit log about the run (and its event of the same topic), with a staff
 * member as actor, by the reach of the database; written once per run and action, and the entries of a
 * run come one after the other. `check` runs in the same transaction before it: when it throws, nothing
 * is written.
 */
async function tenantEntry(
  run: Pick<RestoreRun, 'id' | 'tenantId'>,
  action: string,
  detail: JsonObject,
  actor: Actor,
  more: readonly OutboxEvent[] = [],
  check?: (tx: TenantReadTx) => Promise<void>,
): Promise<void> {
  const write = () =>
    commitChange(getTenantDb(run.tenantId), {
      actor,
      action,
      object: { kind: RUN_OBJECT, id: run.id },
      authorize: async () => {},
      validate: async (tx) => {
        // Two that write at once: the second finds what the first has written.
        await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [
          `tenant_restore.entry:${run.id}`,
        ]);
        const rows = await tx.query(
          `select 1 as one from ${AUDIT_LOG_SOURCE} a
            where a.tenant_id = $1::uuid and a.object_kind = $2 and a.object_id = $3
              and a.action = $4
            limit 1`,
          [tx.tenantId, RUN_OBJECT, run.id, action],
        );
        if (rows.length > 0) throw new AlreadyWritten();
        await check?.(tx);
      },
      apply: async () => null,
      audit: () => detail,
      events: () => [{ topic: action, payload: detail }, ...more],
    });
  try {
    await withTickReach(write);
  } catch (error) {
    if (!(error instanceof AlreadyWritten)) throw error;
  }
}

/** The staff log's row of a run's end; its id is kept in the run row, so it is written once. */
async function finishedRow(
  run: RestoreRun,
  id: string,
  state: RestoreRunState,
  code: string | null,
): Promise<void> {
  const detail: Record<string, Json> = {
    runId: run.id,
    state,
    dryRun: run.dryRun,
    totals: reportTotals(run.report),
  };
  if (code !== null) detail.code = code;
  await staffAudit({
    id,
    staffId: run.requestedBy,
    procedure: FINISHED_ACTION,
    target: run.tenantId,
    input: null,
    requestId: id,
    detail,
  });
}

const requesterOf = (run: RestoreRun): Actor => ({
  userId: null,
  staffId: run.requestedBy,
  requestId: run.id,
});

// ---- requestRun ----

const refuse = (code: string): RestoreError => new RestoreError('VALIDATION', code);

function checkActor(actor: RestoreActor): void {
  if (
    typeof actor?.staffId !== 'string' ||
    !UUID.test(actor.staffId) ||
    typeof actor.requestId !== 'string' ||
    actor.requestId === '' ||
    (actor.via !== 'api' && actor.via !== 'command')
  ) {
    throw new TypeError('restore: the actor is a staff id, a request id and api or command');
  }
}

function timeOf(value: unknown): Date {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) throw refuse('invalid_time');
    return new Date(value.getTime());
  }
  if (typeof value !== 'string' || !ISO_TIME.test(value)) throw refuse('invalid_time');
  const time = Date.parse(value);
  if (!Number.isFinite(time)) throw refuse('invalid_time');
  // `Date.parse` rolls a day the month does not have over (31 February is 3 March): refused.
  const [y, m, d] = value.slice(0, 10).split('-').map(Number) as [number, number, number];
  if (new Date(Date.UTC(y, m - 1, d)).getUTCDate() !== d) throw refuse('invalid_time');
  return new Date(time);
}

interface TenantRow {
  id: string;
  subdomain: string;
  region: string;
  createdAt: Date;
  databaseId: string;
}

async function tenantOf(tenantId: string): Promise<TenantRow | null> {
  const [row] = await platform().query(
    'select id, subdomain, region, created_at, database_id from platform.tenants where id = $1::uuid',
    [tenantId],
  );
  if (!row) return null;
  return {
    id: String(row.id),
    subdomain: String(row.subdomain),
    region: String(row.region),
    createdAt: asDate(row.created_at) as Date,
    databaseId: String(row.database_id).toLowerCase(),
  };
}

const isRealRequest = (input: DryRunRequest | RealRunRequest): input is RealRunRequest =>
  typeof input === 'object' && input !== null && 'previewRunId' in input;

/** Whether a deletion of the tenant, not cancelled, began to remove its data. */
async function deletionBegun(tenantId: string): Promise<boolean> {
  const rows = await platform().query(
    `select 1 as one from platform.tenant_operations o
      where o.tenant_id = $1::uuid and ${removalBegunSql('o')} limit 1`,
    [tenantId],
  );
  return rows.length > 0;
}

/**
 * Requests a dry run (`{ tenantId, at, reason }`) or a real run of a finished dry run
 * (`{ previewRunId, confirmSubdomain, ... }`, which takes `at` and `reason` from it). Refused with a
 * `RestoreError` (design 4.1); answers the new run's id.
 */
export async function requestRun(
  input: DryRunRequest | RealRunRequest,
  actor: RestoreActor,
  opts: RequestRunOptions = {},
): Promise<{ runId: string }> {
  checkActor(actor);
  const now = (opts.now ?? (() => new Date()))();
  let tenant: TenantRow;
  let at: Date;
  let reason: string;
  let previewId: string | null = null;
  let options: JsonObject = {};

  if (isRealRequest(input)) {
    if (typeof input.previewRunId !== 'string' || !UUID.test(input.previewRunId)) {
      throw refuse('invalid_id');
    }
    const preview = await loadRestoreRun(input.previewRunId);
    if (!preview?.dryRun || preview.state !== 'done' || !preview.finishedAt) {
      throw refuse('preview_required');
    }
    if (preview.finishedAt.getTime() < now.getTime() - PREVIEW_VALID_MS) {
      throw refuse('preview_expired');
    }
    tenant = await requestedTenant(preview.tenantId);
    const confirm = typeof input.confirmSubdomain === 'string' ? input.confirmSubdomain : '';
    if (confirm.trim().toLowerCase() !== tenant.subdomain.toLowerCase()) {
      throw refuse('subdomain_mismatch');
    }
    const changed = accessToReview(asObject(preview.report.access));
    if (changed.length > 0 && input.confirmAccessChanges !== true) {
      throw refuse('access_review_required');
    }
    at = preview.at;
    reason = preview.reason;
    previewId = preview.id;
    const choice = deletedChoice(preview.report, input);
    if ('refuse' in choice) throw refuse(choice.refuse);
    options = {
      ...choice.options,
      restoreRemovedAccess: input.restoreRemovedAccess === true,
      confirmAccessChanges: input.confirmAccessChanges === true,
    };
  } else {
    if (typeof input?.tenantId !== 'string' || !UUID.test(input.tenantId)) {
      throw refuse('invalid_id');
    }
    at = timeOf(input.at);
    reason = typeof input.reason === 'string' ? input.reason.trim() : '';
    // Counted in characters, as the run row's check counts them (`length(reason)`): a reason
    // the database would refuse must never reach it, since its error repeats the row.
    const characters = [...reason].length;
    if (characters < 3 || characters > 500) throw refuse('reason_length');
    if (at.getTime() > now.getTime() - MIN_AGE_MS) throw refuse('at_in_future');
    tenant = await requestedTenant(input.tenantId);
  }
  if (at.getTime() < tenant.createdAt.getTime()) throw refuse('at_too_old');

  const source = opts.source ?? restoreSource();
  let window: Date | null;
  try {
    window = await source.window();
  } catch (error) {
    if (error instanceof RestoreSourceError) throw refuse('source_unavailable');
    throw error;
  }
  if (window === null) throw refuse('source_unavailable');
  if (at.getTime() < window.getTime()) throw refuse('at_too_old');

  const runId = newId();
  const dryRun = previewId === null;
  const due = opts.entry === 'due';
  if (due && opts.events !== undefined) {
    throw new TypeError('requestRun: an entry that is due goes with the event of the job alone');
  }
  const mark: EntryDue = { job: true, requestId: actor.requestId };
  await opts.ready?.(tenant.databaseId);
  try {
    await authDb('admin').transaction(async (tx) => {
      // The tenant's row first (../tenant-lock.ts): a deletion of the tenant that is under way ends
      // before this run exists, and one that comes now finds the run.
      if (!(await lockTenant(tx, tenant.id))) {
        throw new RestoreError('NOT_FOUND', 'tenant_not_found');
      }
      if (previewId !== null) {
        // A restore made from the preview has undone what it counted; all work since is in no
        // preview. One whose run changed nothing can be started again.
        // Any restore of the tenant counts: one made from another preview undid the same work.
        const used = await tx.query(
          `select 1 as one
             from platform.tenant_restore_runs p
             join platform.tenant_restore_runs r on r.tenant_id = p.tenant_id
            where p.id = $1::uuid and r.swapped_at > p.created_at limit 1`,
          [previewId],
        );
        if (used.length > 0) throw refuse('preview_used');
        // An export that reads, or a deletion, does not end up around the swap (F12-19). Those
        // that begin later take the same lock and find the run.
        const open = await lifecycleOperationGuard({ tenantId: tenant.id, livePlatform: tx });
        if (open !== null) throw new RestoreError('CONFLICT', open);
      }
      await tx.query(
        `insert into platform.tenant_restore_runs
         (id, tenant_id, at, dry_run, preview_id, reason, options, requested_by, via, phase_cursor)
       values ($1::uuid, $2::uuid, $3::timestamptz, $4, $5::uuid, $6, $7::text::jsonb, $8::uuid, $9,
               $10::text::jsonb)`,
        [
          runId,
          tenant.id,
          at.toISOString(),
          dryRun,
          previewId,
          reason,
          JSON.stringify(options),
          actor.staffId,
          actor.via,
          JSON.stringify(due ? { entryDue: mark } : {}),
        ],
      );
    });
  } catch (error) {
    if ((error as { code?: unknown }).code === '23505') {
      throw new RestoreError('CONFLICT', 'run_open');
    }
    throw error;
  }

  if (due) return { runId };
  const detail: JsonObject = { runId, at: at.toISOString(), dryRun };
  const more = typeof opts.events === 'function' ? opts.events(runId) : (opts.events ?? []);
  try {
    await tenantEntry(
      { id: runId, tenantId: tenant.id },
      REQUESTED_ACTION,
      detail,
      { userId: null, staffId: actor.staffId, requestId: actor.requestId },
      more,
      previewId === null ? undefined : await appliedCheck(previewId),
    );
  } catch (caught) {
    const { error, code } = await entryFailure(caught, tenant.id);
    // No run is left open without its entry.
    const [ended] = await platform().query(
      `update platform.tenant_restore_runs
          set state = 'failed', error_code = $3, finished_at = $2::timestamptz
        where id = $1::uuid and state = 'requested'
        returning ${COLUMNS}`,
      [runId, now.toISOString(), code],
    );
    // A run that ends here still leaves its end in both logs (design 4.4), as every failed run
    // does: the tenant's `tenant.restore.failed` entry when its database takes it (the request's
    // own entry is what failed), and the staff row `tenantRestore.finished`. Neither hides the
    // error the request answers with.
    if (ended) {
      const run = runOf(ended);
      const failed = tenantEntry(run, 'tenant.restore.failed', { runId, code }, requesterOf(run));
      await failed.catch(() => {});
      await finishedRow(run, newId(), 'failed', code).catch(() => {});
    }
    throw error;
  }
  return { runId };
}

/** What a request's entry that could not be written means for the request, and the code its run ends with. */
async function entryFailure(
  caught: unknown,
  tenantId: string,
): Promise<{ error: unknown; code: string }> {
  // The database takes no write any more because a deletion began to remove the tenant's data:
  // said as such, for "being moved, try again" would never come true.
  const error =
    caught instanceof TenantMovingError && (await deletionBegun(tenantId).catch(() => false))
      ? new RestoreError('CONFLICT', 'deletion_begun')
      : caught;
  return { error, code: error instanceof RestoreError ? error.code : 'internal' };
}

/**
 * Refuses a start (`preview_used`) when the tenant's own log holds the swap of a restore made from the
 * preview, or of any since the preview was made. The log is written with the swap, so it also
 * tells of one whose run row does not say so (one a version before ended `failed` while its swap was
 * open). Asked inside the change that writes the request into the same log.
 */
async function appliedCheck(previewId: string): Promise<(tx: TenantReadTx) => Promise<void>> {
  const [row] = await platform().query(
    `select p.created_at, array(
              select r.id::text from platform.tenant_restore_runs r where r.preview_id = p.id) as runs
       from platform.tenant_restore_runs p where p.id = $1::uuid`,
    [previewId],
  );
  const made = asDate(row?.created_at);
  if (made === null) throw refuse('preview_required');
  return async (tx) => {
    const found = await tx.query(
      `select 1 as one from ${AUDIT_LOG_SOURCE} a
        where a.tenant_id = $1::uuid and a.object_kind = $2 and a.action = $3
          and (a.at > $4::timestamptz or a.object_id = any($5::text[]))
        limit 1`,
      [tx.tenantId, RUN_OBJECT, APPLIED_ACTION, made.toISOString(), row?.runs as string[]],
    );
    if (found.length > 0) throw refuse('preview_used');
  };
}

/**
 * The tenant of a request, or its refusal. One another region than the control plane's serves is
 * refused, as its export and its deletion are (finding TS7B-F4): its files are in that region's
 * object store, so a preview would count every one of them as missing.
 */
async function requestedTenant(tenantId: string): Promise<TenantRow> {
  const tenant = await tenantOf(tenantId);
  if (!tenant) throw new RestoreError('NOT_FOUND', 'tenant_not_found');
  if (servedElsewhere(tenant.region)) throw new RestoreError('CONFLICT', OTHER_REGION);
  return tenant;
}

// ---- the phase table ----

/** What a phase may read and do. */
export interface PhaseContext {
  /** The run as the engine holds it; a phase may change `report` (saved with the next save). */
  readonly run: RestoreRun;
  /** The tenant's database id (lower case). */
  readonly databaseId: string;
  readonly source: RestoreSource;
  /** The manifest of the run (`TENANT_TABLES` unless a test gives another). */
  readonly manifest: Readonly<Record<string, TenantTableInfo>>;
  /** Table to replay hook (`REPLAY_REQUIRED` unless given). */
  readonly replayRequired: Readonly<Record<string, string>> | undefined;
  /** The bookkeeping schema (`meta` unless given). */
  readonly metaSchema: string | undefined;
  /** The code an unapplied swap is refused with (`AdvanceOptions.refuseSwap`). */
  refuseSwap?: string;
  /** Keys per page of the counting phase (`COUNT_PAGE_KEYS` unless given). */
  readonly countPageKeys: number;
  /** The object store the counting phase checks files in; null when none is configured. */
  objectStore(): ObjectStore | null;
  now(): Date;
  /** The snapshot's overrides: opened the first time, reopened from the run's ref after a stop. */
  snapshot(): Promise<Record<string, SnapshotOverride>>;
  snapshotTenant(): Promise<TenantDb>;
  snapshotPlatform(): Promise<SqlRunner>;
  /** Closes the snapshot (safe twice). */
  closeSnapshot(): Promise<void>;
  /** Saves the phase's position (and the report) and renews the lease. */
  saveCursor(cursor: JsonObject): Promise<void>;
  /** Renews the lease. */
  renew(): Promise<void>;
  /** Renews the lease and nothing else; throws when the run is not this worker's any more. */
  keepLease(): Promise<void>;
  /** Whether the call's budget is spent: a phase that pages stops and answers `again`. */
  outOfTime(): boolean;
}

export type PhaseResult =
  | {
      next: RestoreRunState;
      patch?: Partial<Pick<RestoreRun, 'startedAt' | 'swappedAt' | 'finishedAt'>>;
    }
  | { again: true };

export type RestorePhase = (ctx: PhaseContext) => Promise<PhaseResult>;

const requestedPhase: RestorePhase = async () => ({ next: 'snapshot' });

const snapshotPhase: RestorePhase = async (ctx) => {
  await ctx.snapshot();
  return { next: 'checking' };
};

const checkingPhase: RestorePhase = async (ctx) => {
  const live = getTenantDb(ctx.run.tenantId);
  const refusals = await checkRestoreGuards(
    {
      runId: ctx.run.id,
      tenantId: ctx.run.tenantId,
      at: ctx.run.at,
      dryRun: ctx.run.dryRun,
      databaseId: ctx.databaseId,
      live,
      livePlatform: platform(),
      snapshot: await ctx.snapshotTenant(),
      snapshotPlatform: await ctx.snapshotPlatform(),
      manifest: ctx.manifest,
    },
    { replayRequired: ctx.replayRequired, metaSchema: ctx.metaSchema },
  );
  // no_owner_after: the sign-in plan leaves the tenant without an owner. Not asked when the
  // tenant did not exist at the point (no plan can be made without its organization then).
  if (!refusals.includes('tenant_absent_at')) {
    const code = await noOwnerAfter(ctx);
    if (code !== null && !refusals.includes(code)) refusals.push(code);
  }
  if (refusals.length > 0) {
    ctx.run.report = { ...ctx.run.report, refusals };
    throw new RestoreRefusal(refusals[0] as string);
  }
  return { next: 'counting' };
};

const finishingPhase: RestorePhase = async (ctx) => {
  const run = ctx.run;
  let staffRowId = run.phaseCursor.staffAuditId;
  if (typeof staffRowId !== 'string') {
    staffRowId = newId();
    await ctx.saveCursor({ ...run.phaseCursor, staffAuditId: staffRowId });
  }
  if (!run.dryRun && run.phaseCursor.pointers !== true) {
    // The queue is rebuilt from the outbox for this tenant (design 2.6): pointers of the events
    // still pending, the tenant's and the staff jobs'. Repeatable: a pointer written twice is
    // harmless.
    for (const topics of ['tenant', 'staff'] as const) {
      await rebuildPointers({
        tenantId: run.tenantId,
        role: 'admin',
        tenantRole: 'reach',
        topics,
      });
    }
    await ctx.saveCursor({ ...run.phaseCursor, pointers: true });
    if (ctx.outOfTime()) return { again: true };
  }
  if (run.dryRun) {
    await ctx.closeSnapshot();
  } else {
    // The rows are swapped and the access is applied: a copy that cannot be removed (or is gone)
    // must not keep the run open, which would hold off the tenant's deletion and every later
    // restore. `sweep` and the copy's own end remove it.
    try {
      await ctx.closeSnapshot();
    } catch (error) {
      run.report = { ...run.report, snapshotLeft: true, ...refusedMark(error) };
    }
    const { accessPoint: _used, ...ref } = run.sourceRef;
    run.sourceRef = ref;
  }
  // The swap deleted the run's pages; a stage left by a stop is cleared all the same.
  if (!run.dryRun) await restoreStageClear(run.tenantId, run.id);
  if (run.dryRun) {
    await tenantEntry(
      run,
      'tenant.restore.previewed',
      { runId: run.id, totals: reportTotals(run.report, { forTenant: true }) },
      requesterOf(run),
    );
  }
  await finishedRow(run, staffRowId, 'done', null);
  return { next: 'done', patch: { finishedAt: ctx.now() } };
};

/**
 * The phase of each state. A state without a phase stops the run with `phase_unavailable`.
 * `needs_command` resumes the swap; `auth` (TRST1S07) follows it.
 */
export const RESTORE_PHASES: Partial<Record<RestoreRunState, RestorePhase>> = {
  requested: requestedPhase,
  snapshot: snapshotPhase,
  checking: checkingPhase,
  counting: countingPhase,
  staging: stagingPhase,
  swapping: swappingPhase,
  needs_command: swappingPhase,
  auth: authPhase,
  finishing: finishingPhase,
};

// ---- advanceRun ----

export interface EngineOptions {
  /** The clock; also the time the lease is compared with. The database's `now()` when absent. */
  now?: () => Date;
  /** The restore source; `restoreSource()` when absent. */
  source?: RestoreSource;
  /** The restore manifest; `TENANT_TABLES` when absent (tests mark a table `guard`). */
  manifest?: Readonly<Record<string, TenantTableInfo>>;
  /** Table to replay hook; `REPLAY_REQUIRED` when absent. */
  replayRequired?: Readonly<Record<string, string>>;
  /** The bookkeeping schema the online steps are read from; `meta` when absent. */
  metaSchema?: string;
  /** The object store the counting phase checks; `objectStore()` of `@erp/server/adapters` when absent. */
  objectStore?: ObjectStore | null;
  /** Keys per page of the counting phase; `COUNT_PAGE_KEYS` (500) when absent. */
  countPageKeys?: number;
  /** How often the lease is renewed from the swap on; `RENEW_EVERY_MS` when absent (tests shorten it). */
  renewEveryMs?: number;
}

export interface AdvanceOptions extends EngineOptions {
  /** Who works on the run (a UUID): the job's or the command's id for this run. */
  leaseOwner: string;
  /** How long this call works at most; at least one step is done. */
  budgetMs?: number;
  /**
   * The code the swap is refused with unless it was applied already (the tenant's feature is off).
   * The swap asks it in its own transaction, so of a swap under way and this refusal only one holds.
   */
  refuseSwap?: string;
  /** Stops the call after its current step, as the budget does (the staff job's `ctx.signal`). */
  signal?: AbortSignal;
}

/** What the report keeps of a copy whose stored reference was refused (the alert's rule reads it). */
const refusedMark = (error: unknown): JsonObject =>
  failureCode(error) === 'source_refused' ? { sourceRefused: true } : {};

/** The run's reference, which must be the run's own, for the calls that read or delete by it. */
function ownRef(run: RestoreRun): RestoreSourceRef {
  if (run.sourceRef.runId !== run.id) {
    throw new RestoreSourceError('source_refused', 'the reference is of another run');
  }
  return run.sourceRef as unknown as RestoreSourceRef;
}

class Worker {
  run: RestoreRun;
  readonly owner: string;
  /** This call's claim of the lease (`CLAIM`): a later claim, also of the same owner, ends it. */
  readonly claim: string;
  readonly source: RestoreSource;
  readonly databaseId: string;
  readonly opts: EngineOptions;
  readonly deadline: number;
  readonly signal: AbortSignal | undefined;
  readonly refuseSwap: string | undefined;
  private overrides: Record<string, SnapshotOverride> | null = null;
  /** A ref this call opened: closed again when the run ends under it before the ref was kept. */
  private opened: RestoreSourceRef | null = null;

  constructor(run: RestoreRun, claim: string, databaseId: string, opts: AdvanceOptions) {
    this.run = run;
    this.claim = claim;
    this.owner = opts.leaseOwner;
    this.source = opts.source ?? restoreSource();
    this.databaseId = databaseId;
    this.opts = opts;
    this.deadline = Date.now() + Math.max(0, opts.budgetMs ?? DEFAULT_BUDGET_MS);
    this.signal = opts.signal;
    this.refuseSwap = opts.refuseSwap;
  }

  /** The budget is spent or the caller asked to stop. */
  outOfTime(): boolean {
    return Date.now() >= this.deadline || this.signal?.aborted === true;
  }

  clock(): Date {
    return this.opts.now ? this.opts.now() : new Date();
  }

  /** The time the lease is compared with: the injected clock, else the database's. */
  private leaseNow(): string | null {
    return this.opts.now ? this.opts.now().toISOString() : null;
  }

  /** Writes the run as held, in state `from` (the row's state), and renews or ends the lease. */
  async save(release = false, from: RestoreRunState = this.run.state): Promise<void> {
    const r = this.run;
    const [row] = await platform().query(
      `update platform.tenant_restore_runs
          set state = $3, phase_cursor = $4::text::jsonb, report = $5::text::jsonb,
              source_kind = $6, source_ref = $7::text::jsonb, error_code = $8,
              started_at = $9::timestamptz, swapped_at = $10::timestamptz,
              finished_at = $11::timestamptz,
              lease_owner = case when $12::boolean then null else lease_owner end,
              lease_until = case when $12::boolean then null
                else coalesce($13::timestamptz, now()) + make_interval(secs => ${LEASE_SECONDS}) end
        where id = $1::uuid and lease_owner = $2::uuid and state = $14
          and options ->> '${CLAIM}' = $15
        returning ${COLUMNS}`,
      [
        r.id,
        this.owner,
        r.state,
        JSON.stringify(r.phaseCursor),
        JSON.stringify(r.report),
        r.sourceKind,
        JSON.stringify(r.sourceRef),
        r.errorCode,
        r.startedAt?.toISOString() ?? null,
        r.swappedAt?.toISOString() ?? null,
        r.finishedAt?.toISOString() ?? null,
        release,
        this.leaseNow(),
        from,
        this.claim,
      ],
    );
    if (!row) throw new LeaseLost();
    // In place: a phase holding `ctx.run` sees the saved row.
    Object.assign(this.run, runOf(row));
  }

  /**
   * Renews the lease and nothing else. Throws `LeaseLost` when the run is not in this state any
   * more, is ending `failed`, or was claimed again since.
   */
  async keepLease(): Promise<void> {
    const rows = await platform().query(
      `update platform.tenant_restore_runs
          set lease_until = coalesce($4::timestamptz, now()) + make_interval(secs => ${LEASE_SECONDS})
        where id = $1::uuid and lease_owner = $2::uuid and state = $3
          and options ->> '${CLAIM}' = $5 and not (phase_cursor ? 'failing')
        returning id`,
      [this.run.id, this.owner, this.run.state, this.leaseNow(), this.claim],
    );
    if (rows.length === 0) throw new LeaseLost();
  }

  /** Runs a phase; from the swap on, where a step can outlast the lease, the lease is renewed. */
  async work(phase: RestorePhase, ctx: PhaseContext): Promise<PhaseResult> {
    if (this.run.dryRun || BEFORE_SWAP.includes(this.run.state)) return phase(ctx);
    const timer = setInterval(() => {
      // One that fails is tried again; a lease really lost is met by the phase's own writes.
      this.keepLease().catch(() => {});
    }, this.opts.renewEveryMs ?? RENEW_EVERY_MS);
    try {
      return await phase(ctx);
    } finally {
      clearInterval(timer);
    }
  }

  async snapshot(): Promise<Record<string, SnapshotOverride>> {
    if (this.overrides) return this.overrides;
    const r = this.run;
    if (typeof r.sourceRef.kind === 'string') {
      if (r.sourceKind !== this.source.kind) throw new RestoreRefusal('source_unavailable');
      this.overrides = await this.source.reopen(ownRef(r));
      return this.overrides;
    }
    const opened = await this.source.open({
      runId: r.id,
      at: r.at,
      databaseIds: [this.databaseId],
    });
    this.opened = opened.ref;
    this.overrides = opened.overrides;
    r.sourceKind = this.source.kind;
    r.sourceRef = opened.ref as unknown as JsonObject;
    r.startedAt = r.startedAt ?? this.clock();
    await this.save();
    this.opened = null;
    return this.overrides;
  }

  private override(id: string, o: Record<string, SnapshotOverride>): SnapshotOverride {
    const override = o[id];
    if (!override) throw new RestoreRefusal('source_failed');
    return override;
  }

  async closeSnapshot(): Promise<void> {
    for (const o of Object.values(this.overrides ?? {})) await closeSnapshot(o);
    this.overrides = null;
    if (typeof this.run.sourceRef.kind === 'string') {
      await this.source.close(ownRef(this.run));
    }
    if (this.opened) {
      await this.source.close(this.opened);
      this.opened = null;
    }
  }

  context(): PhaseContext {
    const self = this;
    return {
      get run() {
        return self.run;
      },
      databaseId: this.databaseId,
      source: this.source,
      manifest: this.opts.manifest ?? TENANT_TABLES,
      replayRequired: this.opts.replayRequired,
      metaSchema: this.opts.metaSchema,
      refuseSwap: this.refuseSwap,
      countPageKeys:
        Number.isSafeInteger(this.opts.countPageKeys) && (this.opts.countPageKeys as number) > 0
          ? (this.opts.countPageKeys as number)
          : COUNT_PAGE_KEYS,
      objectStore: () =>
        this.opts.objectStore === undefined ? objectStore() : this.opts.objectStore,
      now: () => this.clock(),
      snapshot: () => this.snapshot(),
      snapshotTenant: async () =>
        snapshotTenantDb(this.run.tenantId, this.override(this.databaseId, await this.snapshot())),
      snapshotPlatform: async () =>
        snapshotPlatformDb(this.override(PLATFORM_DATABASE, await this.snapshot())),
      closeSnapshot: () => this.closeSnapshot(),
      saveCursor: async (cursor) => {
        this.run.phaseCursor = cursor;
        await this.save();
      },
      renew: () => this.save(),
      keepLease: () => this.keepLease(),
      outOfTime: () => this.outOfTime(),
    };
  }

  /** Adds the time a step took to the report's `durations` (milliseconds per phase). */
  addDuration(state: RestoreRunState, ms: number): void {
    const durations = { ...asObject(this.run.report.durations) };
    durations[state] = Math.round((Number(durations[state]) || 0) + ms);
    this.run.report = { ...this.run.report, durations };
  }

  /**
   * Runs `write`, which ends the run or stops it, and answers true; in the states of the swap only
   * when the swap is known not to have been applied, with the run's lock held. False when it was
   * applied: nothing is written, and the swap's phase goes on from its entry. Throws
   * `SwapUnsettled` when nobody can tell now: the run stays and is resumed.
   */
  async unlessApplied(write: () => Promise<void>): Promise<boolean> {
    if (this.run.dryRun || !SWAP_STATES.includes(this.run.state)) {
      await write();
      return true;
    }
    return (await decideSwap(this.run, write)) === null;
  }

  /** Starts ending the run `failed`: the code and the staff row's id are kept first. */
  async fail(code: string): Promise<void> {
    const r = this.run;
    const failing = await this.unlessApplied(async () => {
      r.errorCode = code;
      r.phaseCursor = { failing: code, staffAuditId: newId() };
      await this.save();
    });
    if (failing) await this.endFailed();
    else await this.goOn();
  }

  /** The rest of a failure begun before; a run whose swap was applied after all goes on instead. */
  async finishFailure(): Promise<void> {
    if (await this.unlessApplied(async () => {})) await this.endFailed();
    else await this.goOn();
  }

  /** The swap was applied: nothing of a failure stays in the run, and its phases go on. */
  private async goOn(): Promise<void> {
    const r = this.run;
    const { notConfirmed: _none, ...report } = r.report;
    r.report = report;
    r.errorCode = null;
    r.phaseCursor = {};
    await this.save();
  }

  /** The end `failed`, repeatable: snapshot closed, stage cleared, audit rows, `failed`. */
  private async endFailed(): Promise<void> {
    const r = this.run;
    const code = String(r.phaseCursor.failing);
    // Neither stops the end: `sweep` removes a snapshot left behind, the tenant's next run its
    // stage.
    await this.closeSnapshot().catch((error) => {
      r.report = { ...r.report, ...refusedMark(error) };
    });
    await restoreStageClear(r.tenantId, r.id).catch(() => {});
    await tenantEntry(r, 'tenant.restore.failed', { runId: r.id, code }, requesterOf(r));
    await finishedRow(r, String(r.phaseCursor.staffAuditId), 'failed', code);
    const from = r.state;
    r.state = 'failed';
    r.errorCode = code;
    r.finishedAt = this.clock();
    r.phaseCursor = {};
    await this.save(true, from);
  }

  /**
   * Writes the entry a request left to this run, before anything else of it, and takes the mark away
   * (`release`: and ends the lease). Both are writes of this claim: one that was taken over, or whose run was
   * cancelled, throws `LeaseLost` and writes neither. Null when the run goes on, else why it ended `failed`.
   */
  async enter(release = false): Promise<{ error: unknown } | null> {
    const r = this.run;
    const due = entryDueOf(r);
    if (!due) return null;
    let error: unknown = null;
    // A holder before this one may have begun to end the run.
    if (typeof r.phaseCursor.failing !== 'string') {
      const event = { topic: `job.${TENANT_RESTORE_JOB}`, payload: { runId: r.id } };
      try {
        const applied = r.previewId === null ? undefined : await appliedCheck(r.previewId);
        await tenantEntry(
          r,
          REQUESTED_ACTION,
          { runId: r.id, at: r.at.toISOString(), dryRun: r.dryRun },
          { userId: null, staffId: r.requestedBy, requestId: due.requestId },
          due.job ? [event] : [],
          async (tx) => {
            await this.keepLease();
            await applied?.(tx);
          },
        );
      } catch (caught) {
        if (caught instanceof LeaseLost || caught instanceof TenantReachOffError) throw caught;
        const failure = await entryFailure(caught, r.tenantId);
        error = failure.error;
        r.phaseCursor = {
          ...r.phaseCursor,
          failing: failure.code,
          staffAuditId: newId(),
          ...(error instanceof TenantMovingError ? { moving: true } : {}),
        };
        await this.save();
      }
      if (error === null) {
        const { entryDue: _written, ...cursor } = r.phaseCursor;
        r.phaseCursor = cursor;
        await this.save(release);
        return null;
      }
    }
    const { failing, staffAuditId, moving } = r.phaseCursor;
    const code = String(failing);
    // As every failed run its end stands in both logs; the tenant's takes it when its database does.
    try {
      await tenantEntry(r, 'tenant.restore.failed', { runId: r.id, code }, requesterOf(r));
    } catch (caught) {
      if (caught instanceof TenantReachOffError) throw caught;
    }
    await finishedRow(r, String(staffAuditId), 'failed', code);
    const from = r.state;
    r.state = 'failed';
    r.errorCode = code;
    r.finishedAt = this.clock();
    r.phaseCursor = { refused: { code, ...(moving === true ? { moving } : {}) } };
    await this.save(true, from);
    return { error };
  }

  /** The lease ends without a change (a stop the engine cannot decide on its own). */
  async release(): Promise<void> {
    await platform().query(
      `update platform.tenant_restore_runs set lease_owner = null, lease_until = null
        where id = $1::uuid and lease_owner = $2::uuid and options ->> '${CLAIM}' = $3`,
      [this.run.id, this.owner, this.claim],
    );
  }

  /** After the row changed under the worker: closes what this call opened if the run ended. */
  async lost(): Promise<{ state: RestoreRunState; done: boolean }> {
    const now = await loadRestoreRun(this.run.id);
    const state = now?.state ?? this.run.state;
    if (TERMINAL.has(state)) {
      for (const o of Object.values(this.overrides ?? {})) await closeSnapshot(o).catch(() => {});
      if (this.opened) await this.source.close(this.opened).catch(() => {});
    }
    return { state, done: TERMINAL.has(state) };
  }
}

/**
 * Claims an open run's lease for `opts.leaseOwner`: the run and the claim's id, or null when it is
 * ended or held. A worker that claimed it before, of the same owner too, loses it at its next write.
 * A run of a database this process does not reach is not claimed: a `TenantReachOffError`, which the
 * runner of the staff job answers by queueing it again, no attempt used.
 */
async function claimRun(
  runId: string,
  opts: AdvanceOptions,
): Promise<{ run: RestoreRun; claim: string } | null> {
  const open = await loadRestoreRun(runId);
  const tenant = open && !TERMINAL.has(open.state) ? await tenantOf(open.tenantId) : null;
  if (tenant) {
    const { role, why } = await tenantReach(tenant.databaseId);
    if (role === 'off') throw new TenantReachOffError(tenant.databaseId, why ?? 'missing');
  }
  const claim = newId();
  const leaseNow = opts.now ? opts.now().toISOString() : null;
  const [row] = await platform().query(
    `update platform.tenant_restore_runs
        set lease_owner = $2::uuid, options = options || jsonb_build_object('${CLAIM}', $4::text),
            lease_until = coalesce($3::timestamptz, now()) + make_interval(secs => ${LEASE_SECONDS})
      where id = $1::uuid and state not in ('done', 'failed', 'cancelled')
        and (lease_until is null or lease_until < coalesce($3::timestamptz, now())
             or lease_owner = $2::uuid)
      returning ${COLUMNS}`,
    [runId, opts.leaseOwner, leaseNow, claim],
  );
  return row ? { run: runOf(row), claim } : null;
}

/**
 * Claims the run's lease and moves it through its phases until it ends or the budget is spent
 * (at least one step). Another owner's live lease: nothing is done. Answers the run's state and
 * whether it has ended. Throws a `RestoreRefusal` (a code) only when a run past its swap stops,
 * which the engine does not end on its own, and a `TenantReachOffError` when this process does not
 * reach the tenant's database: the run then stays as it is, for a host that does.
 *
 * It opens the tenant by the reach of its database, whoever calls: the staff job (whose worker has set
 * the scope already) or the command `pnpm tenant:restore`.
 */
export function advanceRun(
  runId: string,
  opts: AdvanceOptions,
): Promise<{ state: RestoreRunState; done: boolean }> {
  return withTickReach(() => advance(runId, opts));
}

async function advance(
  runId: string,
  opts: AdvanceOptions,
): Promise<{ state: RestoreRunState; done: boolean }> {
  if (typeof runId !== 'string' || !UUID.test(runId)) throw refuse('invalid_id');
  if (typeof opts?.leaseOwner !== 'string' || !UUID.test(opts.leaseOwner)) {
    throw new TypeError('advanceRun: the lease owner must be a UUID');
  }
  const claimed = await claimRun(runId, opts);
  if (!claimed) {
    const run = await loadRestoreRun(runId);
    if (!run) throw new RestoreError('NOT_FOUND', 'run_not_found');
    return { state: run.state, done: TERMINAL.has(run.state) };
  }
  const { run, claim } = claimed;
  const tenant = await tenantOf(run.tenantId);
  const worker = new Worker(run, claim, tenant?.databaseId ?? 'main', opts);
  const ctx = worker.context();
  // Before the swap a failure ends the run `failed`; in the swap only one known to have changed
  // nothing (the swap phase stops with `SwapUnsettled` otherwise); after it never.
  const failable = (error: unknown) =>
    worker.run.dryRun ||
    BEFORE_SWAP.includes(worker.run.state) ||
    (SWAP_STATES.includes(worker.run.state) && !(error instanceof SwapUnsettled));

  try {
    const refused = await worker.enter();
    if (refused) {
      const { code } = entryRefusal(worker.run) ?? { code: 'internal' };
      console.error(`tenant_restore.entry_refused ${JSON.stringify({ runId, code })}`);
    }
    while (!TERMINAL.has(worker.run.state)) {
      if (typeof worker.run.phaseCursor.failing === 'string') {
        await worker.finishFailure();
        continue;
      }
      const state = worker.run.state;
      const phase = RESTORE_PHASES[state];
      const started = performance.now();
      let result: PhaseResult;
      try {
        if (!tenant) throw new RestoreRefusal('tenant_absent');
        if (!phase) throw new RestoreRefusal('phase_unavailable');
        result = await worker.work(phase, ctx);
      } catch (error) {
        // Not reached any more: nothing of the opening ran, and the run goes on where it is reached.
        if (error instanceof LeaseLost || error instanceof TenantReachOffError) throw error;
        if (!failable(error)) {
          throw error instanceof RestoreRefusal ? error : new RestoreRefusal(failureCode(error));
        }
        worker.addDuration(state, performance.now() - started);
        if (error instanceof RestoreRefusal && error.changed.length > 0) {
          // For the staff: which users, roles and units the preview did not show (ids and prints).
          const notConfirmed = error.changed.slice(0, NOT_CONFIRMED_MAX);
          worker.run.report = { ...worker.run.report, notConfirmed };
        }
        await worker.fail(failureCode(error));
        continue;
      }
      worker.addDuration(state, performance.now() - started);
      if ('next' in result) {
        const r = worker.run;
        r.state = result.next;
        r.phaseCursor = {};
        if (result.patch?.startedAt !== undefined) r.startedAt = result.patch.startedAt;
        if (result.patch?.swappedAt !== undefined) r.swappedAt = result.patch.swappedAt;
        if (result.patch?.finishedAt !== undefined) r.finishedAt = result.patch.finishedAt;
        // A run that needs the command stops here: its lease ends, the command resumes it. Its phase
        // found the swap not applied after this claim, and no other claim came since (`save`).
        const stop = result.next === 'needs_command';
        await worker.save(TERMINAL.has(result.next) || stop, state);
        if (stop) break;
      } else {
        await worker.save();
      }
      // The sign-in rows follow the swap in the same call: the budget stops a run only outside
      // `auth`, so a restored tenant's removed members and sessions do not wait for the next call.
      if (worker.outOfTime() && worker.run.state !== 'auth') break;
    }
  } catch (error) {
    if (error instanceof LeaseLost) return worker.lost();
    // A stop the engine does not decide on: the lease ends, the caller gets a code only.
    await worker.release().catch(() => {});
    if (error instanceof RestoreRefusal || error instanceof TenantReachOffError) throw error;
    throw new RestoreRefusal(failureCode(error));
  }
  return { state: worker.run.state, done: TERMINAL.has(worker.run.state) };
}

// ---- enterRun ----

/** How `enterRun` left the run: its entry is written, it ended at it (`error`: why), or it is not ours. */
export type EnteredRun = 'entered' | 'held' | { error: unknown };

/**
 * Writes the entry that a request left to the run, under the lease of a claim of its own, and gives the
 * lease back: the job, whose event goes with the entry, does the rest. `held`: nothing is due any more, or
 * another holds the run. Throws a `TenantReachOffError` when this process does not reach the tenant's
 * database; the mark then stays for a host that does.
 */
export function enterRun(runId: string, opts: AdvanceOptions): Promise<EnteredRun> {
  return withTickReach(() => enter(runId, opts));
}

async function enter(runId: string, opts: AdvanceOptions): Promise<EnteredRun> {
  const claimed = await claimRun(runId, opts);
  if (!claimed) return 'held';
  const { run, claim } = claimed;
  const worker = new Worker(run, claim, '', opts);
  const due = entryDueOf(run) !== null;
  try {
    if (!due) {
      await worker.release();
      return 'held';
    }
    return (await worker.enter(true)) ?? 'entered';
  } catch (error) {
    if (error instanceof LeaseLost) return 'held';
    await worker.release().catch(() => {});
    throw error;
  }
}

// ---- failRun ----

/**
 * Ends a run `failed` with `code` from outside its phases (the staff job when the tenant's feature
 * `tenant_restore` is off): it claims the lease as `advanceRun` does and ends the run as a phase's
 * failure would (snapshot closed, stage cleared, the tenant's and the staff log's rows). Only a
 * run that has changed nothing live is ended: a dry run, or a real run before its swap or waiting
 * in `needs_command` whose swap was not applied; one whose swap was applied after all is brought on
 * towards its end instead (`advanceRun`). A run past its swap, an ended run and one another
 * owner's live lease holds are left as they are; answers the run's state. It opens the tenant as
 * `advanceRun` does.
 */
export function failRun(
  runId: string,
  code: string,
  opts: AdvanceOptions,
): Promise<{ state: RestoreRunState; done: boolean }> {
  return withTickReach(() => endFailed(runId, code, opts));
}

async function endFailed(
  runId: string,
  code: string,
  opts: AdvanceOptions,
): Promise<{ state: RestoreRunState; done: boolean }> {
  if (typeof runId !== 'string' || !UUID.test(runId)) throw refuse('invalid_id');
  if (typeof opts?.leaseOwner !== 'string' || !UUID.test(opts.leaseOwner)) {
    throw new TypeError('failRun: the lease owner must be a UUID');
  }
  if (!REFUSAL_CODE.test(code)) throw new TypeError('failRun: the code is not a refusal code');
  const claimed = await claimRun(runId, opts);
  if (!claimed) {
    const run = await loadRestoreRun(runId);
    if (!run) throw new RestoreError('NOT_FOUND', 'run_not_found');
    return { state: run.state, done: TERMINAL.has(run.state) };
  }
  const { run, claim } = claimed;
  const tenant = await tenantOf(run.tenantId);
  const worker = new Worker(run, claim, tenant?.databaseId ?? 'main', opts);
  try {
    if (await worker.enter()) {
      // It ended at its entry.
    } else if (typeof run.phaseCursor.failing === 'string') {
      await worker.finishFailure();
    } else if (run.dryRun || BEFORE_SWAP.includes(run.state) || run.state === 'needs_command') {
      await worker.fail(code);
    } else {
      await worker.release();
      return { state: run.state, done: false };
    }
  } catch (error) {
    if (error instanceof LeaseLost) return worker.lost();
    await worker.release().catch(() => {});
    throw error;
  }
  if (!TERMINAL.has(worker.run.state)) return advanceRun(runId, { ...opts, refuseSwap: code });
  return { state: worker.run.state, done: TERMINAL.has(worker.run.state) };
}

// ---- stages left behind ----

/**
 * Clears the staged copies of record data of runs that have ended (docs/DECISIONS.md F12-12): a
 * worker that wrote a page just as its run was cancelled, or a clear that failed, leaves them until
 * the tenant's next real restore. `sweep` calls it; answers how many pages it removed.
 */
export async function clearEndedStages(since: Date): Promise<number> {
  const rows = await platform().query(
    `select r.id::text as id, r.tenant_id::text as tenant_id
       from platform.tenant_restore_runs r join platform.tenants t on t.id = r.tenant_id
      where not r.dry_run and r.state in ('done', 'failed', 'cancelled')
        and r.finished_at > $1::timestamptz
        and r.finished_at < now() - make_interval(secs => 2 * ${LEASE_SECONDS})
      order by r.finished_at`,
    [since.toISOString()],
  );
  let cleared = 0;
  for (const row of rows) cleared += await restoreStageClear(String(row.tenant_id), String(row.id));
  return cleared;
}

// ---- cancelRun ----

/** The rest of a cancel, repeatable: snapshot closed, stage cleared, audit rows. */
async function finishCancel(run: RestoreRun, source: RestoreSource): Promise<void> {
  if (typeof run.sourceRef.kind === 'string' && run.sourceKind === source.kind) {
    try {
      await source.close(ownRef(run));
    } catch (error) {
      if (failureCode(error) === 'source_refused') {
        await platform().query(
          `update platform.tenant_restore_runs
              set report = report || '{"sourceRefused": true}'::jsonb where id = $1::uuid`,
          [run.id],
        );
      }
    }
  }
  await restoreStageClear(run.tenantId, run.id).catch(() => {});
  const c = run.phaseCursor;
  await tenantEntry(
    run,
    'tenant.restore.cancelled',
    { runId: run.id, code: 'cancelled' },
    {
      userId: null,
      staffId: typeof c.cancelledBy === 'string' ? c.cancelledBy : run.requestedBy,
      requestId: typeof c.cancelRequestId === 'string' ? c.cancelRequestId : run.id,
    },
  );
  await cancelledRow(run);
}

/** The staff log's row of a cancelled run. */
async function cancelledRow(run: RestoreRun): Promise<void> {
  const { staffAuditId } = run.phaseCursor;
  const rowId = typeof staffAuditId === 'string' ? staffAuditId : newId();
  await finishedRow(run, rowId, 'cancelled', 'cancelled');
}

/**
 * Cancels a run before its swap: it ends `cancelled` at once (a worker holding its lease stops at
 * its next save), then its snapshot is closed, its stage cleared and its audit rows written.
 * From `swapping` on, and for an ended run, `not_cancellable`. Cancelling a cancelled run again
 * finishes what a stop may have left undone. `entry: 'due'`: the run ends here, and the rest is left
 * to `endCancel`; the tenant is not opened. `ready` as in `RequestRunOptions`.
 */
export async function cancelRun(
  runId: string,
  actor: RestoreActor,
  opts: Pick<EngineOptions, 'source' | 'now'> & Pick<RequestRunOptions, 'entry' | 'ready'> = {},
): Promise<{ state: RestoreRunState }> {
  checkActor(actor);
  if (typeof runId !== 'string' || !UUID.test(runId)) throw refuse('invalid_id');
  const source = opts.source ?? restoreSource();
  const now = (opts.now ?? (() => new Date()))();
  const before = await loadRestoreRun(runId);
  if (!before) throw new RestoreError('NOT_FOUND', 'run_not_found');
  const due = opts.entry === 'due';
  const ready = async () => {
    const tenant = opts.ready ? await tenantOf(before.tenantId) : null;
    if (tenant) await opts.ready?.(tenant.databaseId);
  };
  const finish = async (run: RestoreRun): Promise<{ state: RestoreRunState }> => {
    if (!due) await finishCancel(run, source);
    else if (run.phaseCursor.cancelDue !== true) {
      await platform().query(
        `update platform.tenant_restore_runs
            set phase_cursor = phase_cursor || '{"cancelDue": true}'::jsonb
          where id = $1::uuid and state = 'cancelled'`,
        [runId],
      );
    }
    return { state: 'cancelled' };
  };
  if (before.state === 'cancelled') {
    await ready();
    return finish(before);
  }
  // A run already ending `failed` (its code kept in the cursor) is not cancelled: it would get
  // both ends' audit rows. The next `advanceRun` finishes its failure.
  const failing = (run: RestoreRun) => typeof run.phaseCursor.failing === 'string';
  if (!BEFORE_SWAP.includes(before.state) || failing(before)) throw refuse('not_cancellable');
  await ready();
  // It takes the place of a mark `entryDue`: the cancel's own entry is the one that is due then.
  const cursor: JsonObject = {
    staffAuditId: newId(),
    cancelledBy: actor.staffId,
    cancelRequestId: actor.requestId,
    ...(due ? { cancelDue: true } : {}),
  };
  const [row] = await platform().query(
    `update platform.tenant_restore_runs
        set state = 'cancelled', error_code = 'cancelled', finished_at = $2::timestamptz,
            phase_cursor = $3::text::jsonb, lease_owner = null, lease_until = null
      where id = $1::uuid and state = any($4::text[]) and not (phase_cursor ? 'failing')
      returning ${COLUMNS}`,
    [runId, now.toISOString(), JSON.stringify(cursor), [...BEFORE_SWAP]],
  );
  if (!row) {
    const after = await loadRestoreRun(runId);
    if (after?.state !== 'cancelled') throw refuse('not_cancellable');
    return finish(after);
  }
  return finish(runOf(row));
}

/** In SQL: the entry of run `r` is due, and nobody holds the run. */
export const ENTRY_DUE_SQL = `(r.state = 'requested' and r.phase_cursor ? 'entryDue'
  and (r.lease_until is null or r.lease_until < now()))`;

/** In SQL: the rest of the cancel of run `r` is due, and nobody took it in the last minute. */
export const CANCEL_DUE_SQL = `(r.state = 'cancelled' and r.phase_cursor->'cancelDue' = 'true'::jsonb
  and coalesce((r.phase_cursor->'cancelTaken'->>'at')::timestamptz
               < now() - make_interval(secs => ${LEASE_SECONDS}), true))`;

/**
 * The rest of a cancel that was left over (`cancelRun` with `entry: 'due'`), taken by one guarded update of
 * the mark, which then goes. False when another has it or nothing is due. What fails is thrown: the mark stays,
 * and the next one may take it a minute later, at once when this process does not reach the database.
 */
export async function endCancel(runId: string, source: RestoreSource): Promise<boolean> {
  const by = newId();
  const [row] = await platform().query(
    `update platform.tenant_restore_runs r
        set phase_cursor = phase_cursor
              || jsonb_build_object('cancelTaken', jsonb_build_object('by', $2::text, 'at', now()))
      where r.id = $1::uuid and ${CANCEL_DUE_SQL}
      returning ${COLUMNS}`,
    [runId, by],
  );
  if (!row) return false;
  /** Takes these parts of the mark away, while it is ours. */
  const without = (...keys: string[]) =>
    platform().query(
      `update platform.tenant_restore_runs set phase_cursor = phase_cursor - $3::text[]
        where id = $1::uuid and phase_cursor->'cancelTaken'->>'by' = $2`,
      [runId, by, keys],
    );
  const run = runOf(row);
  try {
    await finishCancel(run, source);
  } catch (error) {
    if (error instanceof TenantReachOffError) await without('cancelTaken');
    // A deletion closed the log for good: only the staff side can say that the run ended.
    const closed = error instanceof TenantMovingError && (await deletionBegun(run.tenantId));
    if (!closed) throw error;
    await cancelledRow(run);
  }
  await without('cancelTaken', 'cancelDue');
  return true;
}
