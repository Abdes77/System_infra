// The look at every tenant database (track T12H, T12HS04b): what this process says of its own reach,
// and the evidence it leaves for the command that revokes the rights of `erp_admin`.
//
// Each pass (the loop of the staff worker, the cron route, a runner of staff tasks) looks at each id
// of `staffDatabaseIds` that the registry has not put out of service, at most once a minute per process, whether there is work or not. A look asks
// `tenantReach` and, unless the answer is `off`, calls `platform_api.staff_reach_seen` on the platform
// connection of the role it would open the database with: the row in `platform.staff_reach_use` is
// that of the login itself, so nobody without the login of `erp_ops` can claim one. The looks of a
// pass run at once and each is given up after 5 s; none ever rejects.
//
// A database that sleeps is not opened. Its evidence counts for longer (`evidenceFresh`).
//
// Each pass also keeps what this host found in the cursor `reach.host.<name>`, for the operator's eye.
// The client role can write any cursor, so nothing is decided by these rows alone. No line, row or
// answer of this file holds an address or the message of an error: ids, roles, reasons and codes only.
import { hostname } from 'node:os';
import {
  authDb,
  configuredDatabaseIds,
  listDatabases,
  platformApi,
  type ReachWhy,
  servingRegion,
  staffDatabaseIds,
  type TenantReach,
  tenantReach,
} from '@erp/db';
import {
  answersWithin,
  DRAIN_LIVE_SECONDS,
  databaseAsleep,
  parseDrainWatch,
  parseServesNote,
  type ServingKind,
  servesCursor,
  sleepCursor,
} from '@erp/jobs';
import { fleetErrorCode } from '../fleet/budget.ts';
import { readCursor } from '../fleet/cursors.ts';
import { withoutUnserved } from '../fleet/databases.ts';

/** A process looks at one database at most once in this time. */
export const LOOK_EVERY_MS = 60_000;
/** A look that has not ended after this long is given up. */
export const LOOK_WAIT_MS = 5_000;
/** While a look that was given up still hangs, no further one is begun for this long. */
const HANGS_MS = 5 * 60_000;
/** What a look found counts for this long: a process may stand still between two passes. */
export const LOOK_COUNTS_MS = 5 * 60_000;
/** How long the evidence of a host counts, and that of a database that sleeps (at most 1 h). */
export const EVIDENCE_MS = 10 * 60_000;
export const EVIDENCE_ASLEEP_MS = 75 * 60_000;
/** A drain pass that watches a database has been there within this time (they run every minute). */
const DRAIN_WATCH_MS = 3 * 60_000;

const HOST_CURSOR = 'reach.host.';

/** Why a look did not find `erp_ops`: the reasons of the reach, or that nothing was asked or answered. */
export type LookWhy = ReachWhy | 'no answer' | 'asleep';

export interface DatabaseLook {
  databaseId: string;
  /** As which role this process opens the database; without an answer `off`. */
  role: TenantReach['role'];
  /** Absent when the role is `ops`. */
  why?: LookWhy;
  /** What the database says of its rights; `unknown` when it did not say. */
  state: 'A' | 'B' | 'unknown';
  /** It sleeps and was not opened; the role is the one last found. */
  asleep: boolean;
  /** When a look of this process last found it asleep, in milliseconds; absent when none did. */
  asleepAt?: number;
  /** Whether the evidence was written. */
  noted: boolean;
  /** When the look began, in milliseconds. */
  at: number;
}

export interface LookOptions {
  /** The name of this host in `reach.host.<name>`; default that of the process (`setLookHost`). */
  host?: string;
  /** The clock; default the wall clock. */
  now?: () => number;
}

/** What a host found about one database, as its row holds it. */
interface Finding {
  role: TenantReach['role'];
  why?: LookWhy;
  state: DatabaseLook['state'];
  /** ISO time of the look. */
  at: string;
  /** It sleeps since: the rest is what the last look before found. */
  asleep?: true;
}

interface Entry {
  askedAt: number;
  /** The look begun at `askedAt`; it never rejects. */
  given: Promise<DatabaseLook>;
  /** The last look that ended. */
  last?: DatabaseLook;
  /** The question itself, until the database has answered, and when it was asked. */
  open?: { since: number };
  /** What the last answer said. */
  found?: Finding;
  /** When a look last found it asleep. */
  asleepAt?: number;
  /** The last log line. */
  logged?: string;
}

const entries = new Map<string, Entry>();
/** The databases of the last pass; null before the first. */
let listed: string[] | null = null;
/** When each host name last wrote its row. */
const written = new Map<string, number>();
let processHost = 'api';

/** Forgets every look (tests). */
export function forgetLooks(): void {
  entries.clear();
  listed = null;
  written.clear();
}

/** The name under which the passes of this process keep what they found; `api` until it is set. */
export function setLookHost(name: string): void {
  processHost = name;
}

/** The name of a worker: that of its machine, never one of the two of the staff API. */
export function workerHostName(name: string = hostname()): string {
  const clean = name.replace(/[^A-Za-z0-9_.-]+/g, '-').slice(0, 100) || 'worker';
  return clean === 'cron' || clean === 'api' ? `worker-${clean}` : clean;
}

/**
 * Whether evidence of `platform.staff_reach_use` last written at `lastAt` still says that a host
 * reaches the database: for 10 minutes, and for 75 while the database sleeps and nobody looks at it.
 * The one place of the two limits.
 */
export function evidenceFresh(
  lastAt: Date | string | null | undefined,
  asleep: boolean,
  now: Date,
): boolean {
  if (lastAt === null || lastAt === undefined) return false;
  const age = now.getTime() - new Date(lastAt).getTime();
  return age < (asleep ? EVIDENCE_ASLEEP_MS : EVIDENCE_MS);
}

/**
 * The cursor in which the worker of `kind` names the databases it has open. The client side of a
 * database is the worker of the region that serves it, which has a cursor of its own; the staff side
 * is one for all regions.
 */
async function servedIn(kind: ServingKind, databaseId: string): Promise<string> {
  if (kind === 'staff') return servesCursor(kind);
  const listed = await listDatabases({ role: 'admin' });
  const entry = listed.find(({ id }) => id.toLowerCase() === databaseId);
  return servesCursor(kind, entry && servingRegion(entry.region));
}

/** Whether the workers of `kind`, or its drain passes, have the database open; doubt means yes. */
async function awakeFor(kind: ServingKind, databaseId: string, now: number): Promise<boolean> {
  try {
    const api = platformApi('admin');
    const serves = parseServesNote(await api.job_cursor_get(await servedIn(kind, databaseId)));
    if (serves && now - Date.parse(serves.at) < DRAIN_LIVE_SECONDS * 1000) {
      if (serves.serves.some((id) => id.toLowerCase() === databaseId)) return true;
    }
    const watch = parseDrainWatch(await api.job_cursor_get(sleepCursor(kind, databaseId)));
    return watch !== null && now - watch.seenAt < DRAIN_WATCH_MS;
  } catch {
    return true;
  }
}

/**
 * Whether a look would wake the database. The client side and the staff side put it to sleep each for
 * itself: it sleeps when one of them says so and the other does not have it open.
 */
export async function databaseSleeps(databaseId: string, now = Date.now()): Promise<boolean> {
  const id = databaseId.toLowerCase();
  const asleep = (kind: ServingKind) => databaseAsleep(kind, id, { role: 'admin', now });
  const [staff, client] = await Promise.all([asleep('staff'), asleep('worker')]);
  if (staff && client) return true;
  if (!staff && !client) return false;
  return !(await awakeFor(staff ? 'worker' : 'staff', id, now));
}

const stateOf = (reach: TenantReach): DatabaseLook['state'] => reach.state ?? 'unknown';

/**
 * The log line of a database: at the first look and whenever something of it changed. That it sleeps
 * is said at the first look only.
 */
function logLook(entry: Entry, look: DatabaseLook, code: string | undefined): void {
  if (look.asleep && entry.logged !== undefined) return;
  const line = JSON.stringify({
    databaseId: look.databaseId,
    role: look.role,
    ...(look.why ? { why: look.why } : {}),
    state: look.state,
    ...(look.role !== 'off' && !look.noted ? { noted: false } : {}),
    ...(code ? { code } : {}),
  });
  if (entry.logged === line) return;
  entry.logged = line;
  console.log(`staff.reach ${line}`);
}

/** One look. Never rejects, and ends after `LOOK_WAIT_MS` whatever the database does. */
async function look(databaseId: string, at: number, entry: Entry): Promise<DatabaseLook> {
  /** What is known so far; `over` once the look was given up: nothing is written after that. */
  const so: { over: boolean; reach?: TenantReach; asleep: boolean; noted: boolean } = {
    over: false,
    asleep: false,
    noted: false,
  };
  let code: string | undefined;
  if (entry.open && at - entry.open.since < HANGS_MS) {
    code = 'TIMEOUT';
  } else {
    const open = { since: at };
    entry.open = open;
    const ask = async (): Promise<void> => {
      try {
        so.asleep = await databaseSleeps(databaseId, at);
        if (so.asleep || so.over) return;
        const reach = await tenantReach(databaseId);
        if (so.over) return;
        so.reach = reach;
        if (reach.role === 'off') return;
        await authDb(reach.role).query('select platform_api.staff_reach_seen($1::text)', [
          databaseId,
        ]);
        so.noted = true;
      } finally {
        if (entry.open === open) delete entry.open;
      }
    };
    try {
      await answersWithin(LOOK_WAIT_MS, ask());
    } catch (error) {
      code = fleetErrorCode(error);
    }
    so.over = true;
  }
  const { reach, asleep, noted } = so;
  const found: Pick<DatabaseLook, 'role' | 'why' | 'state'> = asleep
    ? { role: entry.found?.role ?? 'off', why: 'asleep', state: 'unknown' }
    : reach
      ? { role: reach.role, ...(reach.why ? { why: reach.why } : {}), state: stateOf(reach) }
      : { role: 'off', why: 'no answer', state: 'unknown' };
  if (asleep) entry.asleepAt = at;
  const { asleepAt } = entry;
  const answer: DatabaseLook = {
    databaseId,
    ...found,
    asleep,
    ...(asleepAt === undefined ? {} : { asleepAt }),
    noted,
    at,
  };
  if (reach) entry.found = { ...found, at: new Date(at).toISOString() };
  logLook(entry, answer, code);
  entry.last = answer;
  return answer;
}

/** The look at one database, or the one of the last minute. */
function lookOnce(databaseId: string, at: number): Promise<DatabaseLook> {
  const known = entries.get(databaseId);
  // A clock that was set back counts as due.
  if (known && at >= known.askedAt && at - known.askedAt < LOOK_EVERY_MS) return known.given;
  const entry = known ?? ({} as Entry);
  entries.set(databaseId, entry);
  entry.askedAt = at;
  entry.given = look(databaseId, at, entry);
  return entry.given;
}

/** The ids the environment alone names; none when it names no database at all. */
function environmentIds(): string[] {
  try {
    return configuredDatabaseIds();
  } catch {
    return [];
  }
}

let listFailed = false;
/** The databases to look at. While the list cannot be read, those of the last pass. */
async function databases(): Promise<{ ids: string[]; complete: boolean }> {
  try {
    const ids = await answersWithin(
      LOOK_WAIT_MS,
      staffDatabaseIds().then((named) => withoutUnserved(named)),
    );
    listFailed = false;
    return { ids, complete: true };
  } catch (error) {
    if (!listFailed) console.error(`staff.reach_list_failed ${fleetErrorCode(error)}`);
    listFailed = true;
    return { ids: listed ?? environmentIds(), complete: false };
  }
}

const ROLES: readonly unknown[] = ['ops', 'admin', 'off'];

/** What the row of `host` said of a sleeping database before this process began. */
async function readFindings(host: string): Promise<Record<string, Finding>> {
  const row = (await readCursor(`${HOST_CURSOR}${host}`))?.databases;
  if (typeof row !== 'object' || row === null) return {};
  return Object.fromEntries(
    Object.entries(row as Record<string, Finding>).filter(
      ([, f]) => ROLES.includes(f?.role) && Number.isFinite(Date.parse(f.at)),
    ),
  );
}

/** Writes the row of this host; rows that no host has written for a day go in the same statement. */
async function keepRow(host: string, looks: readonly DatabaseLook[], at: number): Promise<void> {
  const found: Record<string, Finding> = {};
  for (const { databaseId, role, why, state, asleep, at: lookedAt } of looks) {
    const before = entries.get(databaseId)?.found;
    found[databaseId] =
      asleep && before
        ? { ...before, asleep: true }
        : { role, ...(why ? { why } : {}), state, at: new Date(lookedAt).toISOString() };
  }
  const row = {
    build: process.env.BUILD_ID?.trim() || null,
    at: new Date(at).toISOString(),
    databases: found,
  };
  await authDb('admin').query(
    `with gone as (
       delete from platform.job_cursors
        where starts_with(name, $3) and name <> $1 and updated_at < now() - interval '1 day')
     insert into platform.job_cursors as c (name, cursor, updated_at) values ($1, $2, now())
     on conflict (name) do update set cursor = excluded.cursor, updated_at = excluded.updated_at`,
    [`${HOST_CURSOR}${host}`, JSON.stringify(row), HOST_CURSOR],
  );
}

/** The rules whose alerts are about a listed database (`alert-rules.ts` defines them). */
export const REACH_RULE_CODES = [
  'staff_rights_held',
  'staff_rights_held_late',
  'database_unreached',
] as const;

/**
 * Closes the alerts of the databases that left the list. One that another host still lists (its
 * environment may name more than this one's) stays: else the two would close and open it in turn.
 */
async function closeAlertsOfOthers(ids: readonly string[], at: number): Promise<void> {
  await authDb('admin').query(
    `update platform.alerts a set resolved_at = $3::timestamptz
      where a.rule = any($1::text[]) and a.resolved_at is null
        and not (a.subject_id = any($2::text[]))
        and not exists (
          select from platform.job_cursors c
           where starts_with(c.name, $4) and c.updated_at > now() - interval '10 minutes'
             and strpos(c.cursor, '"' || a.subject_id || '":{') > 0)`,
    [[...REACH_RULE_CODES], [...ids], new Date(at).toISOString(), HOST_CURSOR],
  );
}

async function pass(options: LookOptions): Promise<DatabaseLook[]> {
  const now = options.now ?? Date.now;
  const host = options.host ?? processHost;
  const { ids, complete } = await databases();
  const at = now();
  if (complete) for (const id of entries.keys()) if (!ids.includes(id)) entries.delete(id);
  listed = ids;
  const looks = await Promise.all(ids.map((id) => lookOnce(id, at)));

  const last = written.get(host);
  if (last !== undefined && at >= last && at - last < LOOK_EVERY_MS) return looks;
  written.set(host, at);
  try {
    await answersWithin(
      LOOK_WAIT_MS,
      (async () => {
        const unfound = looks.filter((l) => l.asleep && !entries.get(l.databaseId)?.found);
        if (unfound.length > 0) {
          const before = await readFindings(host);
          for (const one of unfound) {
            const entry = entries.get(one.databaseId);
            const found = before[one.databaseId];
            if (!entry || !found || found.why === 'asleep') continue;
            entry.found = found;
            one.role = found.role;
          }
        }
        await keepRow(host, looks, at);
        if (complete) await closeAlertsOfOthers(ids, at);
      })(),
    );
  } catch (error) {
    written.delete(host);
    console.error(`staff.reach_keep_failed ${fleetErrorCode(error)}`);
  }
  return looks;
}

/**
 * One pass: a look at every tenant database that had none in the last minute, and this host's row.
 * Answers what is known of each. Never rejects, and ends in a bounded time.
 */
export async function lookAtDatabases(options: LookOptions = {}): Promise<DatabaseLook[]> {
  try {
    return await pass(options);
  } catch (error) {
    console.error(`staff.reach_failed ${fleetErrorCode(error)}`);
    return [];
  }
}

/** The last look at each listed database that has ended, however long ago it was. */
export const endedLooks = (): DatabaseLook[] =>
  (listed ?? []).flatMap((databaseId) => entries.get(databaseId)?.last ?? []);

/**
 * What is known right now of each listed database, without asking anything: one whose look has not
 * ended yet is `unknown`.
 */
export const looksSoFar = (): DatabaseLook[] =>
  (listed ?? []).map((databaseId) => {
    const entry = entries.get(databaseId);
    const last = entry?.last;
    if (last && last.at === entry?.askedAt) return last;
    return {
      databaseId,
      role: last?.role ?? 'off',
      why: 'no answer',
      state: 'unknown',
      asleep: false,
      noted: false,
      at: entry?.askedAt ?? 0,
    };
  });

/** How many databases the last looks found in each state; all `unknown` before the first. */
export function reachCounts(): { A: number; B: number; unknown: number } {
  const counts = { A: 0, B: 0, unknown: 0 };
  for (const { state } of endedLooks()) counts[state] += 1;
  counts.unknown += (listed ?? environmentIds()).length - (counts.A + counts.B + counts.unknown);
  return counts;
}

/** The part `reach` of the cron answer. */
export const reachAnswer = (
  looks: readonly DatabaseLook[],
): Record<string, Pick<DatabaseLook, 'role' | 'state'>> =>
  Object.fromEntries(looks.map(({ databaseId, role, state }) => [databaseId, { role, state }]));
