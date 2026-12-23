// The hourly look at the room of the tenant databases from the admin cron route (docs/design/
// part-30.md 2.12, autobuild/SPEC.md Q30.43). Once per UTC hour (job cursor `databases.capacity`)
// it measures every active shared and dedicated database (`databaseSizeBytes`, as erp_admin),
// writes `size_bytes` and `size_measured_at` on `platform.databases`, and counts the tenants of
// each from `platform.tenants`. A shared database at 90 % of `max_tenants` or `max_bytes` gets
// `accepts_new = false`, but never the last one of its region that takes new tenants: then every
// sign-up there would fail with NO_DATABASE. Only staff open a database again; nothing here sets
// `accepts_new` to true. A dedicated database is never closed, and one that nothing wrote to since
// its last measure is not connected to, so it can sleep. No tenant row is read and no tenant is set.
import { authDb, databaseSizeBytes, platformApi, type SqlRunner } from '@erp/db';
import { reportableError, throttledReport } from '@erp/jobs';
import { hourOf } from '../lifecycle/parts-tick.ts';

/** The job cursor of the look: the last UTC hour in which every database was tried. */
export const CAPACITY_CURSOR = 'databases.capacity';
/** A shared database is full from this share of its tenants or bytes on. */
export const FULL_PERCENT = 90;
/** How long one size read is waited for, so a database that hangs cannot use up the route's time. */
export const SIZE_READ_LIMIT_MS = 2_000;
/** Databases looked at at once: a process has 4 platform connections. */
const AT_ONCE = 2;
/**
 * How long the look waits for the lock of a registry row while it holds others. Shorter than the 1 s
 * after which PostgreSQL ends one party of a deadlock: a sign-up that found its candidate closed
 * keeps that row and asks for the next one, in no order of ids, and it must never be the one ended.
 */
const LOCK_TIMEOUT = '500ms';
/** A lock wait past LOCK_TIMEOUT and a deadlock: nothing was changed, so the look tries again. */
const RETRIED = new Set<unknown>(['55P03', '40P01']);
const LOCK_ATTEMPTS = 3;

export type FullReason = 'tenants' | 'bytes';

/** Why a database is full: what it holds of `limit`. */
export interface Fullness {
  reason: FullReason;
  value: number;
  limit: number;
}

/** "90 % full": tenants first, then bytes (null: not measured yet); null while below both. */
export function fullness(of: {
  tenants: number;
  maxTenants: number;
  bytes: number | null;
  maxBytes: number;
}): Fullness | null {
  const full = (value: number, limit: number) => value * 100 >= limit * FULL_PERCENT;
  if (full(of.tenants, of.maxTenants)) {
    return { reason: 'tenants', value: of.tenants, limit: of.maxTenants };
  }
  if (of.bytes !== null && full(of.bytes, of.maxBytes)) {
    return { reason: 'bytes', value: of.bytes, limit: of.maxBytes };
  }
  return null;
}

/** A row of a shared database as far as "last open one" asks. */
export type SharedDatabaseState = {
  id: string;
  state: string;
  accepts_new: boolean;
};

/** Whether a shared database takes new tenants. */
export const takesNewTenants = (row: SharedDatabaseState): boolean =>
  row.state === 'active' && row.accepts_new;

/** "Last open one": no other of the region's shared databases takes new tenants. */
export const isLastOpen = (region: readonly SharedDatabaseState[], id: string): boolean =>
  !region.some((row) => row.id !== id && takesNewTenants(row));

/** The tenants, not closed, of each database that has one. */
export async function tenantsPerDatabase(db: SqlRunner): Promise<Map<string, number>> {
  const rows = await db.query<{ database_id: string; tenants: number | string }>(
    `select database_id, count(*) as tenants from platform.tenants
      where status <> 'closed' group by database_id`,
  );
  return new Map(rows.map((r) => [r.database_id, Number(r.tenants)]));
}

/** A database the look may measure. */
export interface CapacityDatabase {
  id: string;
  kind: 'shared' | 'dedicated';
  region: string;
  sizeMeasuredAt: Date | null;
  touchedAt: Date | null;
}

export interface CapacityOptions {
  /** When the route's time is spent (ms since the epoch, on the clock of `now`). */
  deadline: number;
  /** Hands an error to the reporter (as the route's). */
  report: (error: unknown, info: { requestId: string }) => unknown;
  requestId: string;
  /** The clock (the hour, the time left, the time of a read); default: the current time. */
  now?: () => Date;
  /** The environment of the connections; default: the process environment. */
  env?: Record<string, string | undefined>;
  /** The active shared and dedicated databases; default: read as `erp_admin`. */
  list?: () => Promise<readonly CapacityDatabase[]>;
  /** The size read; default: `databaseSizeBytes`. */
  size?: (databaseId: string, timeoutMs: number) => Promise<number>;
  /** The limit of one size read; default SIZE_READ_LIMIT_MS. */
  limitMs?: number;
}

/** What one call did. */
export interface CapacitySummary {
  measured: number;
  failed: number;
  /** Left out for want of an admin credential. */
  skipped: number;
  closed: number;
}

/** What this process tried without a size in the hour it names, by database id. */
const failedIn = new Map<string, string>();
const withoutCredentialIn = new Map<string, string>();

async function listFromPlatform(env: CapacityOptions['env']): Promise<CapacityDatabase[]> {
  const rows = await authDb('admin', env).query<{
    id: string;
    kind: 'shared' | 'dedicated';
    region: string;
    size_measured_at: Date | string | null;
    touched_at: Date | string | null;
  }>(
    `select id, kind, region, size_measured_at, touched_at from platform.databases
      where state = 'active' and kind in ('shared', 'dedicated')
      order by size_measured_at asc nulls first, id`,
  );
  const at = (v: Date | string | null) => (v === null ? null : new Date(v));
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    region: r.region,
    sizeMeasuredAt: at(r.size_measured_at),
    touchedAt: at(r.touched_at),
  }));
}

/** Measured before and not written to since: it may be asleep, and nothing changed. */
const unchanged = (d: CapacityDatabase): boolean =>
  d.kind === 'dedicated' &&
  d.sizeMeasuredAt !== null &&
  (d.touchedAt === null || d.touchedAt.getTime() < d.sizeMeasuredAt.getTime());

/**
 * Closes the shared database `databaseId` to new tenants when it is full, unless it is the last
 * open one of its region. One transaction that first locks the region's shared rows, by id, so two
 * looks can never close the last two. Answers what was found, null when there is nothing to say.
 */
async function closeWhenFull(
  env: CapacityOptions['env'],
  databaseId: string,
  region: string,
  tenants: number,
): Promise<(Fullness & { lastOpen: boolean }) | null> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await closeOnce(env, databaseId, region, tenants);
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code;
      if (attempt >= LOCK_ATTEMPTS || !RETRIED.has(code)) throw error;
    }
  }
}

/** One attempt of `closeWhenFull`. */
async function closeOnce(
  env: CapacityOptions['env'],
  databaseId: string,
  region: string,
  tenants: number,
): Promise<(Fullness & { lastOpen: boolean }) | null> {
  return authDb('admin', env).transaction(async (tx) => {
    await tx.query(`set local lock_timeout = '${LOCK_TIMEOUT}'`);
    const rows = await tx.query<
      SharedDatabaseState & {
        max_tenants: number;
        max_bytes: number | string;
        size_bytes: number | string | null;
      }
    >(
      `select id, state, accepts_new, max_tenants, max_bytes, size_bytes from platform.databases
        where kind = 'shared' and region = $1 order by id for update`,
      [region],
    );
    const row = rows.find((r) => r.id === databaseId);
    if (!row || !takesNewTenants(row)) return null;
    const full = fullness({
      tenants,
      maxTenants: Number(row.max_tenants),
      bytes: row.size_bytes === null ? null : Number(row.size_bytes),
      maxBytes: Number(row.max_bytes),
    });
    if (!full) return null;
    if (isLastOpen(rows, databaseId)) return { ...full, lastOpen: true };
    const closed = await tx.query(
      `update platform.databases set accepts_new = false, updated_at = now()
        where id = $1 and accepts_new returning id`,
      [databaseId],
    );
    return closed.length > 0 ? { ...full, lastOpen: false } : null;
  });
}

/**
 * The hourly look. A call that reaches `deadline` leaves the hour open and the next one goes on:
 * what was measured in the hour is left out, what failed in it comes last. At least one database
 * is tried per call. Never throws: errors are logged and reported.
 */
export async function databaseCapacityTick(options: CapacityOptions): Promise<CapacitySummary> {
  const { env, deadline, requestId, limitMs = SIZE_READ_LIMIT_MS } = options;
  const now = options.now ?? (() => new Date());
  const size =
    options.size ?? ((id: string, timeoutMs: number) => databaseSizeBytes(id, { env, timeoutMs }));
  const summary: CapacitySummary = { measured: 0, failed: 0, skipped: 0, closed: 0 };
  const report = (key: string, error: Error) =>
    throttledReport(
      (e, info) => Promise.resolve(options.report(e, info)).then(() => undefined),
      `admin-cron:capacity:${key}`,
      error,
      { requestId },
    );
  const failure = (key: string, what: string, error: unknown) => {
    console.error(`admin cron: databases.capacity ${what}`);
    report(key, reportableError(error, 'admin cron: databases.capacity failed'));
  };

  const hour = hourOf(now());
  let listed: readonly CapacityDatabase[];
  let tenants: Map<string, number>;
  try {
    const last = await platformApi('admin', env).job_cursor_get(CAPACITY_CURSOR);
    if (last !== null && last !== '' && last >= hour) return summary;
    listed = await (options.list ?? (() => listFromPlatform(env)))();
    tenants = await tenantsPerDatabase(authDb('admin', env));
  } catch (error) {
    failure('list', 'could not list the databases', error);
    return summary;
  }

  const failedNow = (d: CapacityDatabase) => failedIn.get(d.id) === hour;
  const pending = listed
    .filter(
      (d) =>
        !unchanged(d) &&
        withoutCredentialIn.get(d.id) !== hour &&
        !(d.sizeMeasuredAt !== null && hourOf(d.sizeMeasuredAt) >= hour),
    )
    // Oldest measure first (never measured before all); what failed in this hour after all others.
    .sort(
      (a, b) =>
        Number(failedNow(a)) - Number(failedNow(b)) ||
        (a.sizeMeasuredAt?.getTime() ?? 0) - (b.sizeMeasuredAt?.getTime() ?? 0),
    );

  const skipped: string[] = [];
  /** Databases of this call that have their outcome for the hour. */
  let tried = 0;
  let next = 0;
  let started = 0;
  /** Whether this call already said that the key ring does not parse. */
  let keysSaid = false;

  const look = async (d: CapacityDatabase): Promise<void> => {
    try {
      const at = now();
      const bytes = await size(d.id, limitMs);
      await authDb('admin', env).query(
        `update platform.databases set size_bytes = $2::bigint, size_measured_at = $3::timestamptz
          where id = $1`,
        [d.id, bytes, at.toISOString()],
      );
      summary.measured++;
      failedIn.delete(d.id);
      tried++;
    } catch (error) {
      const name = (error as { name?: unknown } | null)?.name;
      if (name === 'UnknownDatabaseError') {
        // No admin credential: left out, nothing to report; it does not count as this call's one.
        withoutCredentialIn.set(d.id, hour);
        skipped.push(d.id);
        summary.skipped++;
        started--;
        tried++;
      } else if (name === 'DbEnvError') {
        // The key ring does not parse: said once, and the database stays due.
        started--;
        if (!keysSaid) failure('keys', 'could not open the credentials of the registry', error);
        keysSaid = true;
      } else {
        const again = failedNow(d);
        failedIn.set(d.id, hour);
        summary.failed++;
        tried++;
        failure(`${d.id}:error`, `failed on database ${d.id}`, error);
        // Its tenants are counted on the platform and its last size stands in its row, so a shared
        // database that does not answer is judged all the same, once in the hour.
        if (!again) await judge(d);
      }
      return;
    }
    await judge(d);
  };

  const judge = async (d: CapacityDatabase): Promise<void> => {
    if (d.kind !== 'shared') return;
    try {
      const found = await closeWhenFull(env, d.id, d.region, tenants.get(d.id) ?? 0);
      if (!found) return;
      const { lastOpen, reason, value, limit } = found;
      const line = `db.capacity_full ${JSON.stringify({
        databaseId: d.id,
        reason,
        value,
        limit,
        ...(lastOpen ? { lastOpen } : {}),
      })}`;
      console.warn(line);
      if (lastOpen) report(`${d.id}:last-open`, new Error(line));
      else summary.closed++;
    } catch (error) {
      failure(`${d.id}:close`, `could not judge database ${d.id}`, error);
    }
  };

  const worker = async (): Promise<void> => {
    while (next < pending.length && (started === 0 || now().getTime() < deadline)) {
      const d = pending[next++] as CapacityDatabase;
      started++;
      await look(d);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));

  if (skipped.length > 0) {
    console.info(`db.capacity_skipped ${JSON.stringify({ ids: skipped.sort() })}`);
  }
  // Every database of the hour was tried: those not reached now failed earlier in it.
  if (tried === next && pending.slice(next).every(failedNow)) {
    try {
      await platformApi('admin', env).job_cursor_set(CAPACITY_CURSOR, hour);
    } catch (error) {
      failure('cursor', 'could not keep the hour', error);
    }
  }
  return summary;
}
