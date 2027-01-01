// The mirror of a type move in `platform.record_type_moves` (design docs/design/part-33.md 2.13):
// staff read it, and the generated-migrations phase (apply.ts) takes its work from `ddl_pending`.
// Three write it: the tenant's jobs (`reportPlacements`), the phase, and an operator with the
// migrator's URLs alone (`mirrorAsMigrator`). Each reads the placement and writes the platform row
// under one advisory lock of the tenant database, taken before the reading and held until the
// platform row is written. So whoever writes last has read everything committed before, and an old
// state never overwrites a newer one.
//
// The order is always the mirror lock, then the platform row, and a holder of the mirror lock
// waits for nothing else of the tenant: the reading takes no row lock. So no two wait in a circle.
//
// A report whose transaction ended by its time limit has lost the lock while its platform call may
// still wait for the row, and may be written late. It then holds an older truth of the type, as a
// report lost on the way does; the watch job sends every open placement again and repairs both.
import type postgres from 'postgres';
import {
  RECORD_TYPE_MOVE_STATES,
  type RecordTypeMoveReport,
  type RecordTypeMoveState,
  type SqlRunner,
  type TenantDb,
} from '../contract.ts';
import { type Env, loadDbEnv, tenantUrl } from '../env.ts';
import { connect } from '../migrate.ts';
import { migrationTarget, registryEnv } from '../migrate-targets.ts';
import { platformApi } from '../platform-api.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ERROR_CODE = /^[a-z][a-z_]{0,39}$/;
/** The largest `window_ms` (`int`). */
const MAX_INT = 2_147_483_647;
/** `lock_timeout` of `mirrorAsMigrator`, in milliseconds. */
const LOCK_TIMEOUT_MS = 5_000;

/** A transaction of the driver as the reader and the writer of the mirror take one. */
export function runnerOf(tx: postgres.TransactionSql): SqlRunner {
  return {
    async query<R>(text: string, params: readonly unknown[] = []) {
      return (await tx.unsafe(text, params as never[])) as unknown as R[];
    },
  };
}

/**
 * Takes the lock of one type's mirror until the transaction ends (allowed in a read-only one). The
 * tenant is the transaction's own (`app.tenant_id`). Read the placement in a later statement: one
 * that waits for the lock has its snapshot from before the wait.
 */
export async function mirrorLock(tx: SqlRunner, typeId: string): Promise<void> {
  await tx.query(
    `select pg_advisory_xact_lock(hashtextextended('erp.typemove:'
       || current_setting('app.tenant_id')::uuid::text || ':' || $1::uuid::text, 0))`,
    [typeId],
  );
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * A placement's `last_error` as the platform row may hold it: `{ code, recordId?, fieldId? }`, the
 * shape `platform_api.record_type_move_report` takes; null for anything else. The app roles write
 * that column with any json: a value the platform table refuses would stop the phase for every
 * tenant after this one, and free text would reach the staff page.
 */
function mirroredError(value: unknown): RecordTypeMoveReport['lastError'] {
  if (!isObject(value)) return null;
  const out: Record<string, string> = {};
  for (const [key, v] of Object.entries(value)) {
    const pattern = key === 'code' ? ERROR_CODE : UUID;
    if (!['code', 'recordId', 'fieldId'].includes(key)) return null;
    if (typeof v !== 'string' || !pattern.test(v)) return null;
    out[key] = v;
  }
  const { code, ...ids } = out;
  return code === undefined ? null : { code, ...ids };
}

/** A count of `progress` as a whole number the platform row takes; null when it is none. */
const whole = (v: unknown, max: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(Math.trunc(v), max) : null;

/** A time as the report can send it (`infinity` is none). */
const time = (v: unknown): Date | null =>
  v instanceof Date && !Number.isNaN(v.getTime()) ? v : null;

/**
 * The code of a move that was withdrawn (`progress.withdrawn`, `{ code, at }`), null inside when it
 * has none; undefined when it was not withdrawn. An entry without a time counts as none, as for
 * the jobs (`progressOf` of @erp/records, which this package cannot import).
 */
function withdrawnOf(progress: Json): { code: unknown } | undefined {
  const v = progress.withdrawn;
  if (!isObject(v) || typeof v.at !== 'string' || Number.isNaN(Date.parse(v.at))) return undefined;
  return { code: v.code };
}

/** One placement as it is now. */
export interface PlacementNow {
  /** Everything of the mirror the placement knows; the caller of a report adds the rest. */
  report: RecordTypeMoveReport & { ddlPending: boolean };
  /** The placement's own state (`report.state` is `cancelled` for a withdrawn one). */
  state: string;
  /** `last_error` as it is stored: any json. */
  lastError: unknown;
  /** The fields whose index was given up (`index_state` `failed`), by id. */
  failedIndexes: string[];
}

interface PlacementRow {
  [column: string]: unknown;
  type_id: string;
  state: string;
  has_table: boolean;
  progress: unknown;
  last_error: unknown;
  moved_at: unknown;
  cleaned_at: unknown;
  columns: { field: string; state: string; index: string }[];
}

/** One statement, so the placement and its column rows are of one moment. */
const PLACEMENT_NOW = `select p.type_id::text as type_id, p.state, p.table_name is not null as has_table,
         p.progress, p.last_error, p.moved_at, p.cleaned_at,
         coalesce((select jsonb_agg(jsonb_build_object('field', c.field_id, 'state', c.state,
                            'index', c.index_state) order by c.field_id)
                     from tenant.record_type_columns c
                    where c.tenant_id = p.tenant_id and c.type_id = p.type_id), '[]') as columns
    from tenant.record_type_placements p
   where p.tenant_id = current_setting('app.tenant_id')::uuid and p.type_id = $1::uuid`;

/**
 * Whether the phase has something to make: the table (`planned`), or on a table a column that is
 * `requested` or an index `requested` on a column (one still to be made is pending itself). The one
 * definition of `ddl_pending`.
 */
const ddlPending = (row: PlacementRow): boolean =>
  row.state === 'planned' ||
  (row.has_table && row.columns.some((c) => c.state === 'requested' || c.index === 'requested'));

/**
 * The placement of a type with its column rows, and the report it makes; null when there is none.
 * What is to be mirrored is read behind `mirrorLock`.
 */
export async function readPlacementNow(
  tx: SqlRunner,
  typeId: string,
): Promise<PlacementNow | null> {
  const [row] = await tx.query<PlacementRow>(PLACEMENT_NOW, [typeId]);
  if (!row) return null;
  if (!(RECORD_TYPE_MOVE_STATES as readonly string[]).includes(row.state)) {
    throw new Error(`the placement of record type ${row.type_id} has an unknown state`);
  }
  const progress = isObject(row.progress) ? row.progress : {};
  const withdrawn = row.state === 'flagged' ? withdrawnOf(progress) : undefined;
  return {
    report: {
      typeId: row.type_id,
      state: withdrawn ? 'cancelled' : (row.state as RecordTypeMoveState),
      ddlPending: ddlPending(row),
      copied: whole(progress.copied, Number.MAX_SAFE_INTEGER) ?? 0,
      total: whole(progress.total, Number.MAX_SAFE_INTEGER) ?? 0,
      lastError: mirroredError(withdrawn ? { code: withdrawn.code } : row.last_error),
      windowMs: whole(progress.windowMs, MAX_INT),
      movedAt: time(row.moved_at),
      cleanedAt: time(row.cleaned_at),
    },
    state: row.state,
    lastError: row.last_error,
    failedIndexes: row.columns.filter((c) => c.index === 'failed').map((c) => c.field),
  };
}

/**
 * Writes what the placement knows on its platform row, as the migrator (which may not call the
 * report function). The staff requests, and what only a job knows (type key, live count), are not
 * named. Answers whether there is such a row.
 */
export async function writeMirror(
  platform: SqlRunner,
  tenantId: string,
  report: PlacementNow['report'],
): Promise<boolean> {
  const rows = await platform.query(
    `update platform.record_type_moves
        set state = $3, ddl_pending = $4, copied = $5, total = $6, last_error = $7::jsonb,
            window_ms = $8, moved_at = $9, cleaned_at = $10, updated_at = now()
      where tenant_id = $1 and type_id = $2
      returning 1 as written`,
    [
      tenantId,
      report.typeId,
      report.state,
      report.ddlPending,
      report.copied,
      report.total,
      // An object or null: the connection encodes a jsonb parameter once (json-types.ts).
      report.lastError,
      report.windowMs,
      report.movedAt,
      report.cleanedAt,
    ],
  );
  return rows.length > 0;
}

/** A type to report, with what its placement does not hold. */
export interface KnownPlacement {
  typeId: string;
  /** The type's short key, never a label; null for a type the tenant does not have. */
  typeKey: string | null;
  liveCount: number | null;
  countedAt: Date | null;
}

export interface ReportedPlacements {
  /** The ids of the types whose platform row now shows their placement. */
  reported: string[];
  /** The ids of the types without a placement: nothing was sent for them. */
  withoutPlacement: string[];
}

/**
 * Sends the whole mirror of each type, one after the other: in one read transaction the lock, the
 * reading and the platform call. One type a transaction, so no two locks are ever held together. A
 * failure is thrown and ends the round; sending a report again does no harm.
 */
export async function reportPlacements(
  db: TenantDb,
  known: readonly KnownPlacement[],
): Promise<ReportedPlacements> {
  // The copy is older than the database, and a lock taken there holds nobody up.
  if (db.copy) throw new TypeError('reportPlacements: not on the reporting copy');
  const result: ReportedPlacements = { reported: [], withoutPlacement: [] };
  for (const { typeId, typeKey, liveCount, countedAt } of known) {
    const found = await db.read(async (tx) => {
      await mirrorLock(tx, typeId);
      const now = await readPlacementNow(tx, typeId);
      if (!now) return false;
      await platformApi().record_type_move_report(db.tenantId, [
        { ...now.report, typeKey, liveCount, countedAt },
      ]);
      return true;
    });
    (found ? result.reported : result.withoutPlacement).push(typeId);
  }
  return result;
}

/**
 * Mirrors one placement with the migrator's two connections, for an operator who holds those URLs
 * alone (`env`, default the process environment; a database only the registry knows is reached with
 * its sealed URL and DATABASE_SECRET_KEYS). Answers whether a platform row was written: not
 * without a placement, nor for a type that was never reported.
 */
export async function mirrorAsMigrator(options: {
  tenantId: string;
  typeId: string;
  env?: Env;
}): Promise<boolean> {
  const { tenantId, typeId } = options;
  if (!UUID.test(tenantId) || !UUID.test(typeId)) {
    throw new TypeError('mirrorAsMigrator: the tenant and type ids must be lower-case uuids');
  }
  const env = registryEnv(undefined, options.env);
  const { platformUrl, tenantUrls } = loadDbEnv('migrator', env);
  const limit = `set local lock_timeout = ${LOCK_TIMEOUT_MS}`;
  const platform = connect(platformUrl);
  try {
    const [home] = await platform.unsafe(
      'select database_id from platform.tenants where id = $1::uuid',
      [tenantId],
    );
    if (!home) throw new Error(`mirrorAsMigrator: no tenant ${tenantId}`);
    const databaseId = String(home.database_id);
    const url = tenantUrl(tenantUrls, databaseId) ?? (await migrationTarget(databaseId, env))?.url;
    if (!url) {
      throw new Error(`mirrorAsMigrator: no migrator URL for database ${databaseId}`);
    }
    const tenant = connect(url);
    try {
      return (await tenant.begin('read only', async (tx) => {
        await tx.unsafe(limit);
        await tx.unsafe("select set_config('app.tenant_id', $1, true)", [tenantId]);
        await mirrorLock(runnerOf(tx), typeId);
        const now = await readPlacementNow(runnerOf(tx), typeId);
        if (!now) return false;
        return platform.begin(async (row) => {
          await row.unsafe(limit);
          return writeMirror(runnerOf(row), tenantId, now.report);
        });
      })) as boolean;
    } finally {
      await tenant.end({ timeout: 5 });
    }
  } finally {
    await platform.end({ timeout: 5 });
  }
}
