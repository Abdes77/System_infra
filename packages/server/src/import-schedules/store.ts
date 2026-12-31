// The schedules of a tenant's imports (docs/design/part-09.md 2.43, 4.6): the list, and each change
// as one `commitChange`.
//
// A schedule writes as its owner, so whoever decides what it writes is made the owner: `create`,
// `update` and `resume` judge the definition with the caller's own rights of the moment
// (`definitionIssues`) and store the caller. A support session acts with a member's user id for an
// hour and would leave a schedule that writes as that member for ever, so it may do none of these,
// nor `runNow`. What was judged is what is stored: in the commit the row must be of the version that
// was judged and the connection must still have the pin that was judged; the pin is stored, and a
// firing asks for it again.
import {
  IMPORT_RUNS_LISTED,
  type ImportScheduleItem,
  type ImportScheduleState,
} from '@erp/api-contract';
import { fairUseOf } from '@erp/config';
import {
  type Actor,
  commitChange,
  ForbiddenError,
  type OutboxEvent,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { jobEvent } from '@erp/jobs';
import { NotFoundError } from '@erp/records';
import { connectionPin, readConnection } from '../connectors/index.ts';
import { lockConnection } from '../connectors/store.ts';
import { clockNow } from '../workflows/clock.ts';
import { armSchedule, IMPORT_SCHEDULES_FIRE_JOB, lockSchedule } from './arm.ts';
import { type DefinitionAccess, definitionIssues } from './definition.ts';
import {
  type ImportScheduleRow,
  lockScheduleRow,
  readSchedule,
  SCHEDULE_COLUMNS,
  type ScheduledDefinition,
  type ScheduleSqlRow,
  toSchedule,
} from './row.ts';

/** The most firings `runNow` starts of one schedule in an hour. */
export const MAX_RUNS_PER_HOUR = 6;
const HOUR_MS = 3_600_000;

/** What a change needs of its request: the person, their rights now and the tenant's limits. */
export interface ScheduleCaller extends DefinitionAccess {
  db: TenantDb;
  actor: Actor;
  user: { id: string };
  limits: Readonly<Record<string, number>>;
}

/**
 * The id is used already (`id_taken`), the schedule was changed (`version`), or the connection was
 * changed or removed after it was judged (`connection`).
 */
export class ImportScheduleConflictError extends Error {
  constructor(readonly reason: 'id_taken' | 'version' | 'connection') {
    super(`import schedule conflict: ${reason}`);
    this.name = 'ImportScheduleConflictError';
  }
}

const refuse = (code: string): never => {
  throw new ValidationError([{ path: 'id', code }]);
};

// ---------- reads ----------

type RunJson = {
  importId: string;
  status: ImportScheduleItem['runs'][number]['status'];
  rows: number;
  created: number;
  updated: number;
  failed: number;
  createdAt: string;
  finishedAt: string | null;
};

const iso = (at: Date | string): string => new Date(at).toISOString();
const isoOrNull = (at: Date | string | null): string | null => (at === null ? null : iso(at));

/**
 * The tenant's schedules, the oldest first, each with its newest imports (`imports_schedule_idx`).
 * Never an import's `errors`: they quote cells and are for the importer (`records.importStatus`).
 */
export async function listSchedules(db: TenantDb): Promise<ImportScheduleItem[]> {
  const rows = await db.read((tx) =>
    tx.query<ScheduleSqlRow & { runs: RunJson[] }>(
      `select ${SCHEDULE_COLUMNS}, r.runs
         from tenant.import_schedules s
        cross join lateral (
          select coalesce(jsonb_agg(jsonb_build_object(
                   'importId', i.id, 'status', i.status, 'rows', i.rows, 'created', i.created,
                   'updated', i.updated, 'failed', i.failed, 'createdAt', i.created_at,
                   'finishedAt', i.finished_at) order by i.created_at desc, i.id desc), '[]') as runs
            from (select * from tenant.imports
                   where tenant_id = s.tenant_id and schedule_id = s.id
                   order by created_at desc, id desc limit $2::int) i) r
        where s.tenant_id = $1::uuid
        order by s.created_at, s.id`,
      [tx.tenantId, IMPORT_RUNS_LISTED],
    ),
  );
  return rows.map((r) => {
    const s = toSchedule(r);
    return {
      ...definitionOf(s),
      id: s.id,
      version: s.version,
      status: s.status,
      ownerUserId: s.ownerUserId,
      nextAt: isoOrNull(s.nextAt),
      lastFiredAt: isoOrNull(s.lastFiredAt),
      lastCode: s.lastCode,
      runs: r.runs.map((run) => ({
        ...run,
        createdAt: iso(run.createdAt),
        finishedAt: isoOrNull(run.finishedAt),
      })),
    };
  });
}

/** The part of a row a person writes. */
const definitionOf = (s: ScheduledDefinition): ScheduledDefinition => ({
  name: s.name,
  connectionId: s.connectionId,
  operation: s.operation,
  input: s.input,
  rows: s.rows,
  mapping: s.mapping,
  typeId: s.typeId,
  ...(s.matchFieldId === undefined ? {} : { matchFieldId: s.matchFieldId }),
  schedule: s.schedule,
});

// ---------- what every change shares ----------

/** Refuses a support session, which would act for ever in the name of the member it looks at. */
function refuseSupport(c: ScheduleCaller): void {
  if (c.actor.staffId) throw new ForbiddenError('a support session starts no import');
}

/** Judges a definition with the caller's rights now; answers the pin of the connection judged. */
async function judge(c: ScheduleCaller, d: ScheduledDefinition): Promise<string> {
  const connection = await readConnection(c.db, d.connectionId);
  const issues = definitionIssues(c, connection, d);
  if (issues.length > 0 || connection === null) throw new ValidationError(issues);
  return connectionPin(connection);
}

/** Holds the connection until the commit; refuses when it is no longer the one judged. */
async function holdConnection(tx: TenantWriteTx, id: string, pin: string): Promise<void> {
  const connection = await lockConnection(tx, id, 'key share');
  if (connection === null || connectionPin(connection) !== pin) {
    throw new ImportScheduleConflictError('connection');
  }
}

type Verb = 'create' | 'update' | 'pause' | 'resume' | 'remove' | 'run_now';

/** One change of a schedule. The audit row holds ids, the version and the owner, no definition. */
function change(
  c: ScheduleCaller,
  verb: Verb,
  id: string,
  apply: (tx: TenantWriteTx) => Promise<ImportScheduleRow>,
  event: OutboxEvent = { topic: `import_schedule.${verb}`, payload: { scheduleId: id } },
): Promise<ImportScheduleRow> {
  return commitChange(c.db, {
    actor: c.actor,
    action: `import_schedule.${verb}`,
    object: { kind: 'import_schedule', id },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: (row) => ({
      version: row.version,
      ownerUserId: row.ownerUserId,
      connectionId: row.connectionId,
      typeId: row.typeId,
    }),
    events: () => [event],
  });
}

const stateOf = (row: ImportScheduleRow): ImportScheduleState => ({
  id: row.id,
  version: row.version,
  status: row.status,
  nextAt: isoOrNull(row.nextAt),
});

/** The one row a statement `returning` gave. */
function only(rows: ScheduleSqlRow[]): ImportScheduleRow {
  const [row] = rows;
  if (!row) throw new NotFoundError();
  return toSchedule(row);
}

/** The columns a definition, its owner and the pin fill, as the parameters $3 to $13. */
const WRITTEN = `name, connection_id, connection_pin, operation, input, rows, mapping, type_id,
  match_field_id, schedule, owner_user_id`;
const VALUES = `$3, $4::uuid, $5, $6, $7::jsonb, $8::jsonb, $9::jsonb, $10::uuid, $11::uuid,
  $12::jsonb, $13::uuid`;
const written = (d: ScheduledDefinition, pin: string, ownerUserId: string) => [
  d.name,
  d.connectionId,
  pin,
  d.operation,
  JSON.stringify(d.input),
  JSON.stringify(d.rows),
  JSON.stringify(d.mapping),
  d.typeId,
  d.matchFieldId ?? null,
  JSON.stringify(d.schedule),
  ownerUserId,
];

// ---------- the changes ----------

/** Adds an active schedule of the caller and queues its first firing. */
export async function createSchedule(
  c: ScheduleCaller,
  { id, ...d }: ScheduledDefinition & { id: string },
): Promise<ImportScheduleState> {
  refuseSupport(c);
  const pin = await judge(c, d);
  const row = await change(c, 'create', id, async (tx) => {
    // One create of a tenant at a time: the count below holds what the one before it committed.
    await tx.query(
      `select pg_advisory_xact_lock(hashtextextended('tenant.import_schedules:' || $1, 0))`,
      [tx.tenantId],
    );
    const [found] = await tx.query<{ n: number; taken: boolean }>(
      `select count(*)::int as n, coalesce(bool_or(id = $2::uuid), false) as taken
         from tenant.import_schedules where tenant_id = $1::uuid`,
      [tx.tenantId, id],
    );
    if (found?.taken) throw new ImportScheduleConflictError('id_taken');
    if (Number(found?.n) >= fairUseOf(c.limits).importSchedules) refuse('limit_reached');
    await holdConnection(tx, d.connectionId, pin);
    const added = only(
      await tx.query<ScheduleSqlRow>(
        `insert into tenant.import_schedules as s (tenant_id, id, ${WRITTEN})
         values ($1::uuid, $2::uuid, ${VALUES}) returning ${SCHEDULE_COLUMNS}`,
        [tx.tenantId, id, ...written(d, pin, c.user.id)],
      ),
    );
    return { ...added, ...(await armSchedule(tx, added, clockNow())) };
  });
  return stateOf(row);
}

/**
 * Writes a definition the caller answers for: judged with their rights, stored with them as the
 * owner and the pin that was judged, and armed anew when the schedule is active then.
 */
async function takeOver(
  c: ScheduleCaller,
  verb: 'update' | 'resume',
  { id, expectedVersion }: { id: string; expectedVersion: number },
  next: (row: ImportScheduleRow) => ScheduledDefinition,
): Promise<ImportScheduleState> {
  refuseSupport(c);
  const seen = await readSchedule(c.db, id);
  if (!seen) throw new NotFoundError();
  if (seen.version !== expectedVersion) throw new ImportScheduleConflictError('version');
  const d = next(seen);
  const pin = await judge(c, d);
  const row = await change(c, verb, id, async (tx) => {
    const now = await lockSchedule(tx, id);
    if (!now) throw new NotFoundError();
    // Of the version judged, so a definition taken from `seen` is the one the row holds.
    if (now.version !== expectedVersion) throw new ImportScheduleConflictError('version');
    await holdConnection(tx, d.connectionId, pin);
    const stored = only(
      await tx.query<ScheduleSqlRow>(
        `update tenant.import_schedules s
            set (${WRITTEN}) = (${VALUES}), status = $14, last_code = null,
                version = version + 1, updated_at = now()
          where s.tenant_id = $1::uuid and s.id = $2::uuid returning ${SCHEDULE_COLUMNS}`,
        [tx.tenantId, id, ...written(d, pin, c.user.id), verb === 'resume' ? 'active' : now.status],
      ),
    );
    if (stored.status === 'paused') return stored;
    return { ...stored, ...(await armSchedule(tx, stored, clockNow())) };
  });
  return stateOf(row);
}

/** Replaces the definition; the caller becomes the owner, a paused schedule stays paused. */
export const updateSchedule = (
  c: ScheduleCaller,
  { id, expectedVersion, ...d }: ScheduledDefinition & { id: string; expectedVersion: number },
): Promise<ImportScheduleState> => takeOver(c, 'update', { id, expectedVersion }, () => d);

/** Starts the firings again with the stored definition; the caller becomes the owner. */
export const resumeSchedule = (
  c: ScheduleCaller,
  input: { id: string; expectedVersion: number },
): Promise<ImportScheduleState> => takeOver(c, 'resume', input, definitionOf);

/** Takes the queued firing away until `resumeSchedule`; anybody who manages schedules may. */
export async function pauseSchedule(c: ScheduleCaller, id: string): Promise<ImportScheduleState> {
  const seen = await readSchedule(c.db, id);
  if (!seen) throw new NotFoundError();
  if (seen.status === 'paused') return stateOf(seen);
  const row = await change(c, 'pause', id, async (tx) => {
    const now = await lockSchedule(tx, id);
    if (!now) throw new NotFoundError();
    if (now.status === 'paused') return now;
    return only(
      await tx.query<ScheduleSqlRow>(
        `update tenant.import_schedules s
            set status = 'paused', next_at = null, outbox_id = null, version = version + 1,
                updated_at = now()
          where s.tenant_id = $1::uuid and s.id = $2::uuid returning ${SCHEDULE_COLUMNS}`,
        [tx.tenantId, id],
      ),
    );
  });
  return stateOf(row);
}

/** Deletes the schedule and its queued firing; its imports stay. */
export async function removeSchedule(c: ScheduleCaller, id: string): Promise<void> {
  await change(c, 'remove', id, async (tx) => {
    const now = await lockSchedule(tx, id);
    if (!now) throw new NotFoundError();
    await tx.query(
      'delete from tenant.import_schedules where tenant_id = $1::uuid and id = $2::uuid',
      [tx.tenantId, id],
    );
    return now;
  });
}

/**
 * Queues one firing for now, beside the next one, which stays. It runs as the owner, whoever asks:
 * the owner's rights are judged when it fires.
 */
export async function runScheduleNow(c: ScheduleCaller, id: string): Promise<void> {
  refuseSupport(c);
  const now = clockNow();
  const event = jobEvent(IMPORT_SCHEDULES_FIRE_JOB, {
    scheduleId: id,
    at: now.toISOString(),
    manual: true,
  });
  await change(
    c,
    'run_now',
    id,
    async (tx) => {
      const row = await lockScheduleRow(tx, id);
      if (!row) throw new NotFoundError();
      if (row.status === 'paused') refuse('paused');
      const from = row.manualFrom;
      const running = from !== null && now.getTime() - from.getTime() < HOUR_MS;
      if (running && row.manualCount >= MAX_RUNS_PER_HOUR) refuse('rate_limited');
      await tx.query(
        `update tenant.import_schedules set manual_from = $3::timestamptz, manual_count = $4::int
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, id, (running ? from : now).toISOString(), running ? row.manualCount + 1 : 1],
      );
      return row;
    },
    event,
  );
}
