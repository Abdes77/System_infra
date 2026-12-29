// The hourly isolation check (track T11D, docs/design/part-11.md section 2.22, Q11.46,
// autobuild/steps/T11D-contract.md section 6): `probeIsolation` of `@erp/db` (T11B), as the role each
// database is reached by (T12H), over every database of `platform.databases`, one row of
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
// error: '<code>' }` (a code, never the error's message) and the others are still checked.
import { authDb, type IsolationReport, probeIsolation, type ReachWhy } from '@erp/db';
import { newId } from '@erp/db/id';
import { ISOLATION_DEFECT_RULE } from './alert-rules.ts';
import { type AlertDeps, evaluateRules } from './alerts.ts';
import { claimSlot, readCursor, releaseLease, takeLease } from './cursors.ts';
import {
  type FleetPart,
  type FleetPartReport,
  fleetErrorCode,
  STOPPED_FOR_BUDGET,
} from './tick.ts';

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
  /** Default: every id of `platform.databases`. */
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

/**
 * Runs the isolation check once: takes the lease (or throws `IsolationRunningError`), probes each
 * database by its reach, writes one `isolation_checks` row (checked at `now`), evaluates
 * `isolation_defect` for those databases, and releases the lease.
 */
export async function runIsolationCheck(opts: RunIsolationCheckOptions): Promise<IsolationCheck> {
  const probe = opts.probe ?? seam?.probe ?? probeIsolation;
  const prefix = opts.cursorPrefix ?? seam?.cursorPrefix ?? 'fleet';
  const deps = opts.deps ?? seam?.deps;
  const lease = `${prefix}.isolation.running`;
  const holder = newId();
  if (!(await takeLease(lease, holder, { now: opts.now, seconds: ISOLATION_LEASE_SECONDS }))) {
    throw new IsolationRunningError();
  }
  try {
    const db = authDb('admin');
    const ids =
      opts.databaseIds ??
      seam?.databaseIds ??
      (await db.query<{ id: string }>('select id from platform.databases order by id')).map(
        (r) => r.id,
      );
    const started = Date.now();
    const databases: IsolationCheckDatabase[] = [];
    for (const id of ids) databases.push(await probeOne(probe, id));
    const check: IsolationCheck = {
      id: newId(),
      checkedAt: opts.now.toISOString(),
      ok: databases.every((d) => d.defects.length === 0 && d.error === undefined),
      durationMs: Math.max(0, Date.now() - started),
      databases,
    };
    await db.query(
      `insert into platform.isolation_checks (id, checked_at, ok, duration_ms, databases)
       values ($1::uuid, $2::timestamptz, $3, $4, $5::text::jsonb)`,
      [check.id, check.checkedAt, check.ok, check.durationMs, JSON.stringify(databases)],
    );
    await evaluateRules({
      rules: [ISOLATION_DEFECT_RULE],
      now: opts.now,
      databaseIds: ids,
      ...(deps ? { deps } : {}),
    });
    return check;
  } finally {
    await releaseLease(lease, holder);
  }
}

/** Seams of the isolation part (contract section 3); the product passes none. */
export interface IsolationPartDeps {
  probe?: typeof probeIsolation;
  databaseIds?: string[];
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
 * The hourly `isolation` part: when the hour's check is not done, it checks that
 * `ISOLATION_MIN_LEFT_MS` are left BEFORE it claims the hour (`<prefix>.isolation`, one statement),
 * then runs the whole check as one unit. An hour is not claimed while another check holds the lease.
 */
export function isolationPart(deps: IsolationPartDeps = {}): FleetPart {
  return {
    name: 'isolation',
    async run(ctx): Promise<FleetPartReport> {
      const name = `${ctx.cursorPrefix}.isolation`;
      const hour = hourOf(ctx.now);
      const done = await readCursor(name);
      if (typeof done?.slot === 'string' && done.slot >= hour) return { ran: false, units: 0 };
      if (ctx.left() < ISOLATION_MIN_LEFT_MS) {
        return { ran: false, units: 0, detail: { stopped: STOPPED_FOR_BUDGET } };
      }
      // A check running now (a staff run): this hour is left for the next tick.
      const running = await readCursor(`${name}.running`);
      const until = typeof running?.until === 'string' ? Date.parse(running.until) : Number.NaN;
      if (
        typeof running?.holder === 'string' &&
        Number.isFinite(until) &&
        until > ctx.now.getTime()
      ) {
        return { ran: false, units: 0, detail: { skipped: 'isolation_running' } };
      }
      if (!(await claimSlot(name, hour))) return { ran: false, units: 0 };
      try {
        const check = await runIsolationCheck({
          now: ctx.now,
          cursorPrefix: ctx.cursorPrefix,
          ...(deps.probe ? { probe: deps.probe } : {}),
          ...(deps.databaseIds ? { databaseIds: deps.databaseIds } : {}),
          ...(deps.alert ? { deps: deps.alert } : {}),
        });
        for (const d of check.databases) {
          if (d.error !== undefined && UNREACHED.has(d.error)) ctx.leftOut?.(d.id);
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
      } catch (error) {
        // Another check took the lease between the look and the claim: it covers this hour.
        if (error instanceof IsolationRunningError) {
          return { ran: false, units: 0, detail: { skipped: 'isolation_running' } };
        }
        throw error;
      }
    },
  };
}
