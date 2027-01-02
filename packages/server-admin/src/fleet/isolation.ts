// The hourly isolation check (track T11D, docs/design/part-11.md section 2.22, Q11.46,
// autobuild/steps/T11D-contract.md section 6): `probeIsolation` of `@erp/db` (T11B), as the role each
// database is reached by (T12H), over every database in use (`servedDatabaseIds`), one row of
// `platform.isolation_checks` per run, and `isolation_defect` evaluated for those databases at once, so
// a defect opens its alert in the same run.
//
// The check only reads tenant databases: the probe's transactions are read only and its tenant
// settings are local to their transaction, and nothing here sets a role setting or a tenant on a
// pooled connection. What it writes is platform rows: the check row, the alerts, and the cursors.
//
// One check at a time: the lease `<prefix>.isolation.running` is taken in one statement; a second
// check while it is held throws `IsolationRunningError` and writes nothing. Each database is probed
// on its own, so one that cannot be probed is stored as `{ id, relations: 0, defects: [],
// error: '<code>' }` (a code, never the error's message) and the others are still checked. One that
// this process does not reach is not in the row: nobody looked at it, and another host may.
import { authDb, type IsolationReport, probeIsolation, type ReachWhy } from '@erp/db';
import { newId } from '@erp/db/id';
import { ISOLATION_DEFECT_RULE } from './alert-rules.ts';
import { type AlertDeps, evaluateRules } from './alerts.ts';
import { databaseCursor, giveBackSlot, releaseLease, takeLease } from './cursors.ts';
import { servedDatabaseIds } from './databases.ts';
import {
  type FleetPart,
  type FleetPartReport,
  fleetErrorCode,
  STOPPED_FOR_BUDGET,
} from './tick.ts';
import { claimDatabases, databasesDue, EVERY_REACHED, type ReachOf } from './unreached.ts';

/** The isolation part starts only with this much of the budget left. */
export const ISOLATION_MIN_LEFT_MS = 6_000;
/** How long the lease of a running check lasts when its holder never releases it. */
export const ISOLATION_LEASE_SECONDS = 900;

/** Thrown when another isolation check holds the lease. */
export class IsolationRunningError extends Error {
  readonly code = 'isolation_running';
  constructor() {
    super('fleet: an isolation check is already running');
    this.name = 'IsolationRunningError';
  }
}

/** One database of a check: the probe's result, or the code of the error that stopped it. */
export interface IsolationCheckDatabase {
  id: string;
  relations: number;
  defects: IsolationReport['databases'][number]['defects'];
  error?: string;
}

/** One stored run of the check. */
export interface IsolationCheck {
  id: string;
  checkedAt: string;
  ok: boolean;
  durationMs: number;
  databases: IsolationCheckDatabase[];
}

export interface RunIsolationCheckOptions {
  now: Date;
  /** Default: the databases in use (`servedDatabaseIds`). */
  databaseIds?: string[];
  /** Default `fleet`. */
  cursorPrefix?: string;
  probe?: typeof probeIsolation;
  deps?: AlertDeps;
}

/** The test seam of the staff procedure `isolation.run` (T11DS04): options used when not given. */
export type IsolationCheckSeam = Omit<RunIsolationCheckOptions, 'now'>;

let seam: IsolationCheckSeam | null = null;

/**
 * Sets what `runIsolationCheck` uses when its caller gives no `probe`, `databaseIds`,
 * `cursorPrefix` or `deps` (tests of `isolation.run` never run the real probe); null restores the
 * product.
 */
export function setIsolationCheckForTests(next: IsolationCheckSeam | null): void {
  seam = next ? { ...next } : null;
}

const DATABASE_CODE = /^[A-Za-z][A-Za-z0-9_.-]{0,59}$/;
const codeOf = (code: string): string => (DATABASE_CODE.test(code) ? code : 'error');
/** The code of a reason in words (`no credential`). */
const codeOfReason = (reason: string): string => codeOf(reason.replaceAll(' ', '_'));

/** The probe's entry of `id`, or the code of what went wrong. */
async function probeOne(probe: typeof probeIsolation, id: string): Promise<IsolationCheckDatabase> {
  try {
    // No role: one that is named sees nothing where it holds nothing, and would report no defect.
    const report = await probe({ databaseIds: [id] });
    const entry = report.databases.find((d) => d.id === id);
    if (!entry) {
      // It could not be opened: the code of the error, as for one the probe threw.
      const code = report.unreached?.find((d) => d.id === id)?.reason;
      return {
        id,
        relations: 0,
        defects: [],
        error: codeOfReason(code ?? 'not_probed'),
      };
    }
    return { id, relations: entry.relations, defects: entry.defects };
  } catch (error) {
    return { id, relations: 0, defects: [], error: codeOf(fleetErrorCode(error)) };
  }
}

/** Runs `fn` as the one check of `prefix`, or throws `IsolationRunningError`. */
async function underLease<T>(prefix: string, now: Date, fn: () => Promise<T>): Promise<T> {
  const lease = `${prefix}.isolation.running`;
  const holder = newId();
  if (!(await takeLease(lease, holder, { now, seconds: ISOLATION_LEASE_SECONDS }))) {
    throw new IsolationRunningError();
  }
  try {
    return await fn();
  } finally {
    await releaseLease(lease, holder);
  }
}

/** The databases a check looks at when nobody names others. */
const listedDatabaseIds = async (): Promise<readonly string[]> =>
  seam?.databaseIds ?? (await servedDatabaseIds());
/** Those a check opens, for who asks whether a host reaches them: the probe of a test opens none. */
export const openedDatabaseIds = async (): Promise<readonly string[]> =>
  seam?.probe ? [] : listedDatabaseIds();

const isClean = (d: IsolationCheckDatabase): boolean =>
  d.defects.length === 0 && d.error === undefined;
/** Whether this process does not reach the database: nobody looked at it. */
export const isOff = (d: IsolationCheckDatabase): boolean =>
  d.error !== undefined && UNREACHED.has(d.error);

/**
 * Probes `ids` and writes the row and the alerts. A database that is not reached from here stands in
 * the answer only (`all`): in the row it would be the newest word about it, and `isolation_defect`
 * would open or close by what nobody saw.
 */
async function checkDatabases(
  ids: readonly string[],
  opts: { now: Date; probe: typeof probeIsolation; deps?: AlertDeps | undefined },
): Promise<{ check: IsolationCheck; all: IsolationCheckDatabase[] }> {
  const started = Date.now();
  const all: IsolationCheckDatabase[] = [];
  for (const id of ids) all.push(await probeOne(opts.probe, id));
  const databases = all.filter((d) => !isOff(d));
  const check: IsolationCheck = {
    id: newId(),
    checkedAt: opts.now.toISOString(),
    ok: databases.length > 0 && databases.every(isClean),
    durationMs: Math.max(0, Date.now() - started),
    databases,
  };
  await authDb('admin').query(
    `insert into platform.isolation_checks (id, checked_at, ok, duration_ms, databases)
     values ($1::uuid, $2::timestamptz, $3, $4, $5::text::jsonb)`,
    [check.id, check.checkedAt, check.ok, check.durationMs, JSON.stringify(databases)],
  );
  await evaluateRules({
    rules: [ISOLATION_DEFECT_RULE],
    now: opts.now,
    databaseIds: databases.map((d) => d.id),
    ...(opts.deps ? { deps: opts.deps } : {}),
  });
  return { check, all };
}

/**
 * Runs the isolation check once, whatever the hour: takes the lease (or throws
 * `IsolationRunningError`), probes each database by its reach, writes one `isolation_checks` row
 * (checked at `now`), evaluates `isolation_defect` for the databases of that row, and releases the
 * lease. The answer also names, with the reason, each database that is not reached from here, and is
 * not `ok` then; the row and the alerts leave it out.
 */
export function runIsolationCheck(opts: RunIsolationCheckOptions): Promise<IsolationCheck> {
  const probe = opts.probe ?? seam?.probe ?? probeIsolation;
  const deps = opts.deps ?? seam?.deps;
  return underLease(opts.cursorPrefix ?? seam?.cursorPrefix ?? 'fleet', opts.now, async () => {
    const ids = opts.databaseIds ?? (await listedDatabaseIds());
    const { check, all } = await checkDatabases(ids, { now: opts.now, probe, deps });
    return { ...check, ok: check.ok && !all.some(isOff), databases: all };
  });
}

/** Seams of the isolation part (contract section 3); the product passes none. */
export interface IsolationPartDeps {
  probe?: typeof probeIsolation;
  databaseIds?: string[];
  /** Default `tenantReach`; with both of the above every id is claimed. */
  reachOf?: ReachOf;
  alert?: AlertDeps;
}

/** The codes of a database this process does not reach (`ReachWhy`, as `probeOne` writes them). */
const REASONS: Record<ReachWhy, true> = {
  missing: true,
  unsafe: true,
  incomplete: true,
  'no credential': true,
  'other database': true,
};
const UNREACHED: ReadonlySet<string> = new Set(Object.keys(REASONS).map(codeOfReason));

/** The hour slot of `now`: `2026-12-17T14`. */
export const hourOf = (now: Date): string => now.toISOString().slice(0, 13);

/**
 * The hourly `isolation` part. Each database has an hour of its own (`<prefix>.isolation:<id>`): those
 * that are due and reached from here are checked as one unit, under the one lease of the check. It looks
 * whether `ISOLATION_MIN_LEFT_MS` are left and takes the lease BEFORE it claims an hour, so none goes by
 * unprobed. One that stops being reached after its claim gets its hour back.
 */
export function isolationPart(deps: IsolationPartDeps = {}): FleetPart {
  return {
    name: 'isolation',
    async run(ctx): Promise<FleetPartReport> {
      const own = { ...seam, ...deps };
      const reachOf = deps.reachOf ?? (own.probe && own.databaseIds ? EVERY_REACHED : undefined);
      const name = `${ctx.cursorPrefix}.isolation`;
      const hour = hourOf(ctx.now);
      const ids = own.databaseIds ?? (await servedDatabaseIds());
      const due = await databasesDue(name, hour, ids, { reachOf, leftOut: ctx.leftOut });
      if (due.length === 0) return { ran: false, units: 0 };
      if (ctx.left() < ISOLATION_MIN_LEFT_MS) {
        return { ran: false, units: 0, detail: { stopped: STOPPED_FOR_BUDGET } };
      }
      try {
        return await underLease(ctx.cursorPrefix, ctx.now, async () => {
          const claimed = await claimDatabases(name, hour, due);
          if (claimed.length === 0) return { ran: false, units: 0 };
          const { check, all } = await checkDatabases(claimed, {
            now: ctx.now,
            probe: own.probe ?? probeIsolation,
            deps: deps.alert ?? seam?.deps,
          });
          for (const { id } of all.filter(isOff)) {
            ctx.leftOut?.(id);
            await giveBackSlot(databaseCursor(name, id), hour);
          }
          return {
            ran: true,
            units: 1,
            detail: {
              ok: check.ok ? 1 : 0,
              databases: check.databases.length,
              defects: check.databases.reduce(
                (n, d) => n + d.defects.length + (d.error === undefined ? 0 : 1),
                0,
              ),
            },
          };
        });
      } catch (error) {
        // A check running now, of another host or of staff: the hours stay due for the next tick.
        if (error instanceof IsolationRunningError) {
          return { ran: false, units: 0, detail: { skipped: 'isolation_running' } };
        }
        throw error;
      }
    },
  };
}
