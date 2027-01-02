// The alert rules of the fleet tick: five of track T11D (docs/design/part-11.md section 2.21, Q11.44,
// autobuild/steps/T11D-contract.md section 6), `database_last_open` of track TS6C
// (autobuild/archive/TS6C/SPEC.md Q30.43), one of step TUI08S14 (`signup_plan_unavailable`), those of
// `finder-canary.ts`, `billing-events.ts` and `ads-rules.ts`, and the `rules` part of the fleet tick.
//
//   tenant_bad        warning, tenant     900 s   an active tenant's snapshot is `bad`
//   worker_down       critical, database   60 s   a worker kind seen in 24 hours, not in 5 minutes
//   jobs_failing      warning, platform   300 s   20 or more open job failures over all databases
//   isolation_defect  critical, database  300 s   the newest isolation check names a defect
//   credits_pending   info, platform     3600 s   a computed month not applied 6 days after its end
//   database_last_open warning, database  300 s   the last shared database of a region that takes
//                                                 new tenants is 90 % full
//   signup_plan_unavailable  critical, platform  300 s   the plan of a signup that names none is not sold
//
// `finder_canary_missing` of track TLFC (`finder-canary.ts`, warning, platform, 3600 s),
// `billing_event_open` of chain F repairs 14 (`billing-events.ts`, warning, platform, 3600 s),
// `signin_rule_unmet` of J-3 (`signin-rules.ts`, warning, platform, 3600 s),
// `staff_not_enrolled` of keeper repairs 16 (`staff-enrolment.ts`, warning, platform, 3600 s),
// `ads_wrong_account` of track TADH (`ads-rules.ts`, critical, tenant, 300 s), `ads_funds_alarm` and
// `ads_funds_stranger` of track TADY (`funds-rules.ts`, critical, 300 s), `sites_main_domain` of track
// TWS12 (`../sites/alert-rules.ts`, critical, tenant, 300 s) with `sites_flagged_live` (critical),
// `sites_flagged`, `sites_look_failed` (warning), `sites_reported` (critical) and, for all websites
// together, `sites_failing`, `sites_refusing` and `sites_entries_failing` (warning, platform) of the same
// file, and one of track TAB2 (`../experiments/figures.ts`):
//
//   experiment_figures_missing  warning, platform  3600 s  over 2 % of a test's results never came
//
// and seven of track TAB3 about the brake of the test engine (`../experiments/alerts.ts`, platform):
//
//   experiment_waits, experiment_applied, experiment_returned, experiment_worse,
//   experiment_undo_blocked   warning  300 s
//   experiment_none_allowed, experiment_watch_silent   critical  60 s
//
// The rules of this file read platform tables only (`tenant_health` joined to the active tenants,
// `isolation_checks`, `uptime_months`, `plans`) and, through the staff process's reader of the queues
// (by the reach of each database, `@erp/db/queue-figures`), the heartbeats (`liveWorker`) and the grouped count of open
// failures (`failures.openCounts`) of each tenant database. The databases are the registry's shared
// and dedicated ones in service (TS6CS10); one that cannot be asked counts as `worker_down`, and so
// does one that a living worker does not serve (`unservedBy`, TS6BS14c). One whose migrations are
// behind, or that this process does not reach (T12H), is not known: it opens nothing, and nothing open
// ends for it; one not reached is named, and its interval stays due for a host that reaches it. A sleeping database is not
// queried: its note on the platform speaks for it. No record and no tenant row is read, and every
// param is a number, a code of a closed list, an id, a month or a time. Without a restriction the
// rule on the isolation check looks at the databases in use only (`servedDatabaseIds`).
//
// The `rules` part evaluates each rule whose interval is due, one rule per unit: the claim of
// `<prefix>.rule.<code>` moves its cursor to the start of the rule's current interval (one
// statement), so of two ticks at once only one evaluates the rule in that interval. A rule that needs a
// tenant database (`AlertRule.databases`) has a cursor per database, `<prefix>.rule.<code>:<id>`, and
// is evaluated for one at a time, by a process that reaches it: the alerts of the others stay as
// they are.
import {
  authDb,
  CONTROL_PLANE_REGION,
  type DatabaseEntry,
  listDatabases,
  platformApi,
  servingRegion,
  TenantReachOffError,
} from '@erp/db';
import { queueMayRunOn, type WorkerKind } from '@erp/db/queue';
import { QueueFiguresMissingError, type QueueReader } from '@erp/db/queue-figures';
import {
  answersWithin,
  isAsleep,
  parseServesNote,
  readSleepNote,
  type ServesNote,
  type ServingKind,
  type SleepNote,
  servesCursor,
  servesNoteFresh,
} from '@erp/jobs';
import { PLAN_KEY } from '@erp/server';
import { scrubError } from '@erp/server/adapters';
import { deployMode } from '@erp/server/domain';
import { pendingCreditMonths } from '../credits/run.ts';
import {
  fullness,
  isLastOpen,
  type SharedDatabaseState,
  takesNewTenants,
  tenantsPerDatabase,
} from '../databases/capacity.ts';
import {
  experimentAppliedRule,
  experimentNoneAllowedRule,
  experimentReturnedRule,
  experimentUndoBlockedRule,
  experimentWaitsRule,
  experimentWatchSilentRule,
  experimentWorseRule,
} from '../experiments/alerts.ts';
import { figuresMissingRule } from '../experiments/figures.ts';
import { jobsQueueOf } from '../procedures/jobs.ts';
import {
  SITES_ENTRIES_FAILING_RULE,
  SITES_FAILING_RULE,
  SITES_FLAGGED_LIVE_RULE,
  SITES_FLAGGED_RULE,
  SITES_LOOK_FAILED_RULE,
  SITES_MAIN_DOMAIN_RULE,
  SITES_REFUSING_RULE,
  SITES_REPORTED_RULE,
} from '../sites/alert-rules.ts';
import { ADS_WRONG_ACCOUNT_RULE } from './ads-rules.ts';
import {
  type AlertCondition,
  type AlertDeps,
  type AlertRule,
  type AlertRuleContext,
  defineAlertRule,
  evaluateRules,
  fitsParamKind,
  mailWrittenAlerts,
} from './alerts.ts';
import { BILLING_EVENT_OPEN_RULE } from './billing-events.ts';
import { claimSlot, databaseCursor, giveBackSlot } from './cursors.ts';
import { servedDatabaseIds } from './databases.ts';
import { FINDER_CANARY_RULE } from './finder-canary.ts';
import { ADS_FUNDS_ALARM_RULE, ADS_FUNDS_STRANGER_RULE } from './funds-rules.ts';
import { mapLimit } from './health.ts';
import {
  OAUTH_CLIENT_REFUSED_RULE,
  OAUTH_REFUSAL_UNLISTED_RULE,
  OAUTH_VENDOR_AWAY_RULE,
} from './oauth-rules.ts';
import { HEALTH_RULES, type HealthReason, type HealthReasonCode } from './rules.ts';
import { SIGNIN_RULE_UNMET_RULE } from './signin-rules.ts';
import { STAFF_NOT_ENROLLED_RULE } from './staff-enrolment.ts';
import {
  FLEET_STOP_MARGIN_MS,
  type FleetContext,
  type FleetPart,
  type FleetPartReport,
  STOPPED_FOR_BUDGET,
} from './tick.ts';
import { databasesDue, type LeftOut, type ReachOf } from './unreached.ts';

/** The reason codes a health snapshot can carry: the closed list of `tenant_bad`'s `reason`. */
export const HEALTH_REASON_CODES: readonly HealthReasonCode[] = [
  'errors_high',
  'jobs_failing',
  'near_limit',
  'inactive',
  'unreadable',
];
/** The worker kinds `worker_down` watches. */
export const WATCHED_WORKER_KINDS: readonly WorkerKind[] = ['worker', 'staff'];
/** A worker kind counts only when one was seen within this window (24 hours). */
export const WORKER_SEEN_SECONDS = 86_400;
/** A worker kind is down when none was seen within this window (5 minutes). */
export const WORKER_DOWN_SECONDS = 300;
/**
 * How many databases a rule asks at once, and how long it waits for each: one that hangs counts as
 * one that cannot be opened. Without the limit the rule never ended and reported nothing at all.
 */
const DATABASES_AT_ONCE = 8;
export const DATABASE_WAIT_MS = 5_000;
/** `jobs_failing` opens from this many open failures over all tenant databases. */
export const JOBS_FAILING_OPEN = 20;
/** `credits_pending`: days after a month's end before a computed, unapplied month alerts. */
export const CREDITS_PENDING_DAYS = 6;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_MS = 86_400_000;

/** The queues a rule reads: the seam, else the staff process's one reader. */
const queuesOf = (ctx: AlertRuleContext): ((databaseId: string) => Promise<QueueReader>) =>
  ctx.queueOf ?? jobsQueueOf;

/** A database a database-wide rule looks at. */
interface Watched {
  id: string;
  /** Its row of the registry; undefined for an id of the restriction the list does not hold. */
  entry: DatabaseEntry | undefined;
}

/**
 * The databases a queue rule looks at: the restriction, else the registry's shared and dedicated
 * ones in service, of every region. Rejects when the platform cannot be read.
 */
async function databasesOf(ctx: AlertRuleContext): Promise<Watched[]> {
  const listed = await listDatabases({ maxAgeMs: 0 });
  const entries = new Map(listed.filter(queueMayRunOn).map((entry) => [entry.id, entry]));
  return (ctx.databaseIds ?? [...entries.keys()]).map((id) => ({ id, entry: entries.get(id) }));
}

/** `read`, once per key. */
function once<T>(read: (key: string) => Promise<T>): (key: string) => Promise<T> {
  const kept = new Map<string, Promise<T>>();
  return (key) => {
    const known = kept.get(key) ?? read(key);
    kept.set(key, known);
    return known;
  };
}

/**
 * Whether a worker of a kind is alive that should serve a database and says that it does not: the
 * fresh note of the region that serves the database (`servesCursor`; the staff worker is the same
 * for all) leaves it out. This alone proves nothing: there is one note per kind and region, which
 * an old and a new worker write in turn during a release, so the caller asks the database for
 * heartbeats first. A row changed within `WORKER_DOWN_SECONDS` (registered, taken into service) is
 * given that time, because the workers read their list once a minute. One look at each note and at
 * the times of the rows per evaluation. Rejects when the platform cannot be read.
 */
function unservedBy(ctx: AlertRuleContext) {
  const note = once(async (cursor: string): Promise<ServesNote | null> => {
    const read = parseServesNote(await platformApi('admin').job_cursor_get(cursor));
    const ours = read && (ctx.workerIds === undefined || ctx.workerIds.includes(read.worker));
    return ours && servesNoteFresh(read, ctx.now.getTime()) ? read : null;
  });
  const changes = once(async () => {
    const rows = await authDb('admin').query<{ id: string; updated_at: Date | string }>(
      'select id, updated_at from platform.databases',
    );
    return new Map(rows.map((row) => [row.id, new Date(row.updated_at).getTime()]));
  });
  return async (kind: ServingKind, { id, entry }: Watched): Promise<boolean> => {
    if (!entry) return false;
    const region = kind === 'staff' ? CONTROL_PLANE_REGION : servingRegion(entry.region);
    const worker = await note(servesCursor(kind, region));
    if (!worker || worker.serves.includes(id)) return false;
    const changedAt = (await changes('')).get(id);
    return changedAt !== undefined && ctx.now.getTime() - changedAt >= WORKER_DOWN_SECONDS * 1000;
  };
}

/** The note of the worker of `kind` about a dedicated database; null for any other. */
async function noteOf(kind: ServingKind, { id, entry }: Watched): Promise<SleepNote | null> {
  return entry?.kind === 'dedicated' ? readSleepNote(kind, id) : null;
}

const touchOf = (entry: DatabaseEntry): number | null => entry.touchedAt?.getTime() ?? null;

/**
 * The first touch this process saw that differs from a note's, by worker kind and database. The
 * registry holds the last touch only, and a database in use is touched every minute: judged by the
 * last one, a worker that died asleep would stay unreported for as long as people work.
 */
const firstTouches = new Map<string, { note: string; at: number }>();

function firstTouchSince(key: string, note: SleepNote, touchedAt: number): number {
  const of = `${note.worker}:${note.since}:${note.touchedAt}`;
  const seen = firstTouches.get(key);
  const at = seen?.note === of ? Math.min(seen.at, touchedAt) : touchedAt;
  firstTouches.set(key, { note: of, at });
  return at;
}

/**
 * Whether a note still keeps `worker_down` from asking: the database sleeps by it, or its end or
 * the first touch newer than the one it noted is less than `WORKER_DOWN_SECONDS` ago, so that a
 * woken worker may not have beaten yet.
 */
function noteStillCounts(
  kind: ServingKind,
  note: SleepNote,
  entry: DatabaseEntry,
  now: number,
): boolean {
  const grace = WORKER_DOWN_SECONDS * 1000;
  const touchedAt = touchOf(entry);
  // Whether the note is one the rule of sleep accepts, judged within its own time.
  const sound = isAsleep(note, {
    kind: entry.kind,
    touchedAt: note.touchedAt,
    now: Math.min(now, note.until - 1),
  });
  if (!sound || now >= note.until + grace) return false;
  if (touchedAt === note.touchedAt) return true;
  if (touchedAt === null) return false;
  return now - firstTouchSince(`${kind}:${entry.id}`, note, touchedAt) < grace;
}

/**
 * A database that could not be asked. True when its figures are not known because its migrations
 * are behind, which the reader has logged once; else false, with one line.
 */
function isBehind(rule: string, databaseId: string, error: unknown): boolean {
  if (error instanceof QueueFiguresMissingError) return true;
  const code = (error as { code?: unknown } | null)?.code;
  const fields = { rule, databaseId, code: typeof code === 'string' ? code : 'internal' };
  console.warn(`alerts.database_unavailable ${JSON.stringify(fields)}`);
  return false;
}

/** Whether a database was not asked because this process does not reach it (T12H); `ctx` is told. */
function isOff(ctx: AlertRuleContext, databaseId: string, error: unknown): boolean {
  if (!(error instanceof TenantReachOffError)) return false;
  ctx.leftOut?.(databaseId);
  return true;
}

const fitsDatabaseId = (id: string): boolean => fitsParamKind('databaseId', id);

/** The first reason of a `bad` snapshot that makes it bad (only these two codes can). */
function firstBadReason(reasons: readonly HealthReason[]): HealthReasonCode | null {
  const bad = reasons.find(
    (r) =>
      (r.code === 'errors_high' && (r.value ?? 0) >= HEALTH_RULES.errorsBad.errors) ||
      (r.code === 'jobs_failing' && (r.value ?? 0) >= HEALTH_RULES.jobsBad),
  );
  const code = bad?.code ?? reasons[0]?.code ?? null;
  return code !== null && HEALTH_REASON_CODES.includes(code) ? code : null;
}

export const TENANT_BAD_RULE: AlertRule = defineAlertRule({
  code: 'tenant_bad',
  severity: 'warning',
  subjectKind: 'tenant',
  everySeconds: 900,
  params: { tenantId: 'uuid', reason: HEALTH_REASON_CODES, refreshedAt: 'time' },
  async evaluate(ctx) {
    const only = ctx.tenantIds ? ctx.tenantIds.filter((id) => UUID.test(id)) : null;
    if (only !== null && only.length === 0) return [];
    // Active tenants' snapshots only: a closed tenant's last snapshot never counts.
    const rows = await authDb('admin').query<{
      tenant_id: string;
      reasons: HealthReason[] | string;
      refreshed_at: Date | string;
    }>(
      `select h.tenant_id::text as tenant_id, h.reasons, h.refreshed_at
         from platform.tenant_health h
         join platform.tenants t on t.id = h.tenant_id
        where h.state = 'bad' and t.status = 'active'
          and ($1::uuid[] is null or h.tenant_id = any($1::uuid[]))
        order by h.tenant_id`,
      [only],
    );
    return rows.map((row): AlertCondition => {
      const reasons = (
        typeof row.reasons === 'string' ? JSON.parse(row.reasons) : row.reasons
      ) as HealthReason[];
      const reason = firstBadReason(Array.isArray(reasons) ? reasons : []);
      return {
        key: `tenant_bad:${row.tenant_id}`,
        subjectId: row.tenant_id,
        params: {
          tenantId: row.tenant_id,
          ...(reason ? { reason } : {}),
          refreshedAt: new Date(row.refreshed_at).toISOString(),
        },
      };
    });
  },
});

export const WORKER_DOWN_RULE: AlertRule = defineAlertRule({
  code: 'worker_down',
  severity: 'critical',
  subjectKind: 'database',
  everySeconds: 60,
  params: { databaseId: 'databaseId', kind: WATCHED_WORKER_KINDS },
  async evaluate(ctx) {
    const queueOf = queuesOf(ctx);
    const unserved = unservedBy(ctx);
    const live = {
      now: ctx.now,
      ...(ctx.workerIds !== undefined ? { ids: ctx.workerIds } : {}),
    };
    /** What one database adds. */
    const look = async (database: Watched): Promise<AlertCondition[]> => {
      const databaseId = database.id;
      if (!fitsDatabaseId(databaseId)) return [];
      const down = (kind: WorkerKind): AlertCondition => ({
        key: `worker_down:${databaseId}:${kind}`,
        subjectId: databaseId,
        params: { databaseId, kind },
      });
      // The kinds to ask the database about: not the one whose note says that it sleeps.
      const asked: WorkerKind[] = [];
      for (const kind of WATCHED_WORKER_KINDS) {
        const serving = kind as ServingKind;
        const note = await noteOf(serving, database);
        const { entry } = database;
        if (note && entry && noteStillCounts(serving, note, entry, ctx.now.getTime())) continue;
        asked.push(kind);
      }
      if (asked.length === 0) return [];
      // Before the database is asked, so that a platform that fails is not taken for its fault.
      const leftOut = new Set<WorkerKind>();
      for (const kind of asked) {
        if (await unserved(kind as ServingKind, database)) leftOut.add(kind);
      }
      const ask = async (): Promise<AlertCondition[]> => {
        const queue = await queueOf(databaseId);
        const found: AlertCondition[] = [];
        for (const kind of asked) {
          if (!(await queue.liveWorker(kind, WORKER_SEEN_SECONDS, live))) {
            // Not seen in 24 hours: watched only while a worker that lives elsewhere leaves this
            // database out and no drain pass stands in for it here.
            const unwatched =
              !leftOut.has(kind) || (await queue.liveWorker('drain', WORKER_DOWN_SECONDS, live));
            if (!unwatched) found.push(down(kind));
            continue;
          }
          if (await queue.liveWorker(kind, WORKER_DOWN_SECONDS, live)) continue;
          found.push(down(kind));
        }
        return found;
      };
      try {
        return await answersWithin(DATABASE_WAIT_MS, ask());
      } catch (error) {
        // Nothing is known of the staff worker: an open alert about it stays.
        ctx.notReached?.(databaseId);
        // Nobody looked: that says nothing about its workers, and another host may look.
        if (isOff(ctx, databaseId, error)) return [];
        return isBehind('worker_down', databaseId, error) ? [] : [down('worker')];
      }
    };
    return (await mapLimit(await databasesOf(ctx), DATABASES_AT_ONCE, look)).flat();
  },
});

export const JOBS_FAILING_RULE: AlertRule = defineAlertRule({
  code: 'jobs_failing',
  severity: 'warning',
  subjectKind: 'platform',
  everySeconds: 300,
  params: { open: 'count' },
  async evaluate(ctx) {
    const queueOf = queuesOf(ctx);
    let all = true;
    /** The open failures of one database. */
    const count = async (database: Watched): Promise<number> => {
      const { id, entry } = database;
      const note = await noteOf('worker', database);
      const now = ctx.now.getTime();
      if (note && entry && isAsleep(note, { kind: entry.kind, touchedAt: touchOf(entry), now })) {
        return note.openFailures;
      }
      const ask = async () => (await queueOf(id)).failures.openCounts(ctx.tenantIds);
      try {
        return (await answersWithin(DATABASE_WAIT_MS, ask())).total;
      } catch (error) {
        if (!isOff(ctx, id, error)) isBehind('jobs_failing', id, error);
        ctx.notReached?.(id);
        all = false;
        return 0;
      }
    };
    const counts = await mapLimit(await databasesOf(ctx), DATABASES_AT_ONCE, count);
    const open = counts.reduce((sum, n) => sum + n, 0);
    if (open >= JOBS_FAILING_OPEN) {
      return [{ key: 'jobs_failing', subjectId: null, params: { open } }];
    }
    // Too few in a part of the databases do not say that there are too few in all: no open alert ends.
    if (!all) throw new Error('jobs_failing: not every database could be asked');
    return [];
  },
});

/** One database's entry of an `isolation_checks` row, as `runIsolationCheck` writes it. */
interface CheckEntry {
  id?: unknown;
  defects?: unknown;
  error?: unknown;
}

export const ISOLATION_DEFECT_RULE: AlertRule = defineAlertRule({
  code: 'isolation_defect',
  severity: 'critical',
  subjectKind: 'database',
  everySeconds: 300,
  params: { databaseId: 'databaseId', defects: 'count', checkId: 'uuid' },
  async evaluate(ctx) {
    // Without a restriction, the databases in use: the last check of a retired one counts no more.
    const only = ctx.databaseIds ? [...ctx.databaseIds] : await servedDatabaseIds();
    if (only.length === 0) return [];
    // For each database, the newest check that names it.
    const rows = await authDb('admin').query<{
      database_id: string;
      check_id: string;
      entry: CheckEntry | string;
    }>(
      `select distinct on (d.value->>'id') d.value->>'id' as database_id, c.id::text as check_id,
              d.value as entry
         from platform.isolation_checks c
        cross join lateral jsonb_array_elements(
          case when jsonb_typeof(c.databases) = 'array' then c.databases else '[]'::jsonb end) d
        where d.value->>'id' = any($1::text[])
        order by d.value->>'id', c.checked_at desc, c.id desc`,
      [only],
    );
    const out: AlertCondition[] = [];
    for (const row of rows) {
      const entry = (
        typeof row.entry === 'string' ? JSON.parse(row.entry) : row.entry
      ) as CheckEntry | null;
      const defects = Array.isArray(entry?.defects) ? entry.defects.length : 0;
      const failed = typeof entry?.error === 'string';
      if (defects === 0 && !failed) continue;
      if (!fitsDatabaseId(row.database_id)) {
        console.error('fleet: isolation_defect.bad_database_id left out');
        continue;
      }
      out.push({
        key: `isolation_defect:${row.database_id}`,
        subjectId: row.database_id,
        // A database the probe could not check counts as one defect.
        params: {
          databaseId: row.database_id,
          defects: defects + (failed ? 1 : 0),
          checkId: row.check_id,
        },
      });
    }
    return out;
  },
});

export const CREDITS_PENDING_RULE: AlertRule = defineAlertRule({
  code: 'credits_pending',
  severity: 'info',
  subjectKind: 'platform',
  everySeconds: 3600,
  params: { month: 'month' },
  async evaluate(ctx) {
    // Only the window of `pendingCreditMonths`: the last three complete months not applied.
    const months = await pendingCreditMonths(ctx.now);
    if (months.length === 0) return [];
    const rows = await authDb('admin').query<{ month: string; ends: Date | string }>(
      `select to_char(month, 'YYYY-MM') as month, (month + interval '1 month') as ends
         from platform.uptime_months
        where month = any($1::date[]) and computed_at is not null and applied_at is null
        order by month`,
      [months.map((m) => `${m}-01`)],
    );
    return rows
      .filter(
        (r) =>
          ctx.now.getTime() >= new Date(r.ends).getTime() + CREDITS_PENDING_DAYS * DAY_MS &&
          fitsParamKind('month', r.month),
      )
      .map((r) => ({
        key: `credits_pending:${r.month}`,
        subjectId: null,
        params: { month: r.month },
      }));
  },
});

export const DATABASE_LAST_OPEN_RULE: AlertRule = defineAlertRule({
  code: 'database_last_open',
  severity: 'warning',
  subjectKind: 'database',
  everySeconds: 300,
  params: { databaseId: 'databaseId', reason: ['tenants', 'bytes'], percent: 'count' },
  async evaluate(ctx) {
    const db = authDb('admin');
    const shared = await db.query<
      SharedDatabaseState & {
        region: string;
        max_tenants: number;
        max_bytes: number | string;
        size_bytes: number | string | null;
      }
    >(
      `select id, region, state, accepts_new, max_tenants, max_bytes, size_bytes
         from platform.databases where kind = 'shared' order by id`,
    );
    const tenants = await tenantsPerDatabase(db);
    const out: AlertCondition[] = [];
    for (const row of shared) {
      if (ctx.databaseIds !== undefined && !ctx.databaseIds.includes(row.id)) continue;
      const region = shared.filter((other) => other.region === row.region);
      if (!takesNewTenants(row) || !isLastOpen(region, row.id)) continue;
      const full = fullness({
        tenants: tenants.get(row.id) ?? 0,
        maxTenants: Number(row.max_tenants),
        bytes: row.size_bytes === null ? null : Number(row.size_bytes),
        maxBytes: Number(row.max_bytes),
      });
      if (!full || !fitsDatabaseId(row.id)) continue;
      out.push({
        key: `database_last_open:${row.id}`,
        subjectId: row.id,
        params: {
          databaseId: row.id,
          reason: full.reason,
          percent: Math.floor((full.value * 100) / full.limit),
        },
      });
    }
    return out;
  },
});

/**
 * The plan of a signup that names none (`PLAN_KEY`) is not sold: missing, retired or not public. Every
 * such signup is then refused (`standard_unavailable` of `signup.start`), so staff hear of it, once per
 * state; it ends when the plan is active and public again. Quiet where self-signup is off.
 */
export function signupPlanRule(planKey: string = PLAN_KEY): AlertRule {
  return defineAlertRule({
    code: 'signup_plan_unavailable',
    severity: 'critical',
    subjectKind: 'platform',
    everySeconds: 300,
    params: { state: ['missing', 'retired', 'not_public'] },
    async evaluate() {
      if (deployMode() !== '') return [];
      const [plan] = await authDb('admin').query<{ status: string; public: boolean }>(
        'select status, public from platform.plans where key = $1',
        [planKey],
      );
      if (plan?.status === 'active' && plan.public) return [];
      const state = !plan ? 'missing' : plan.status === 'active' ? 'not_public' : 'retired';
      return [{ key: `signup_plan_unavailable:${state}`, subjectId: null, params: { state } }];
    },
  });
}
export const SIGNUP_PLAN_RULE: AlertRule = signupPlanRule();

/** The rules, in the order the part evaluates them. */
export const FLEET_RULES: readonly AlertRule[] = Object.freeze([
  TENANT_BAD_RULE,
  WORKER_DOWN_RULE,
  JOBS_FAILING_RULE,
  ISOLATION_DEFECT_RULE,
  CREDITS_PENDING_RULE,
  DATABASE_LAST_OPEN_RULE,
  SIGNUP_PLAN_RULE,
  FINDER_CANARY_RULE,
  BILLING_EVENT_OPEN_RULE,
  OAUTH_CLIENT_REFUSED_RULE,
  OAUTH_REFUSAL_UNLISTED_RULE,
  OAUTH_VENDOR_AWAY_RULE,
  SIGNIN_RULE_UNMET_RULE,
  STAFF_NOT_ENROLLED_RULE,
  figuresMissingRule,
  experimentWaitsRule,
  experimentAppliedRule,
  experimentReturnedRule,
  experimentWorseRule,
  experimentUndoBlockedRule,
  experimentNoneAllowedRule,
  experimentWatchSilentRule,
  ADS_FUNDS_ALARM_RULE,
  ADS_FUNDS_STRANGER_RULE,
  SITES_MAIN_DOMAIN_RULE,
  SITES_FLAGGED_LIVE_RULE,
  SITES_FLAGGED_RULE,
  SITES_LOOK_FAILED_RULE,
  SITES_REPORTED_RULE,
  SITES_FAILING_RULE,
  SITES_REFUSING_RULE,
  SITES_ENTRIES_FAILING_RULE,
  ADS_WRONG_ACCOUNT_RULE,
]);

/** Seams of the `rules` part (contract section 3); the product passes none. */
export interface RulesPartDeps {
  queueOf?: (databaseId: string) => Promise<QueueReader>;
  databaseIds?: readonly string[];
  workerIds?: readonly string[];
  includePlatform?: boolean;
  /** As which role this process opens a tenant database; default `tenantReach`. */
  reachOf?: ReachOf;
  alert?: AlertDeps;
}

/** The start of the interval of `everySeconds` that holds `now`, as an ISO time (the slot). */
export function ruleSlot(now: Date, everySeconds: number): string {
  const ms = everySeconds * 1000;
  return new Date(Math.floor(now.getTime() / ms) * ms).toISOString();
}

/** How often the alerts that no rule writes are looked through for the mail. */
const WRITTEN_EVERY_SECONDS = 60;

/**
 * The databases for which `rule` (one with `databases`) is due at `slot` and that are reached from
 * here. Under the part's restriction as the engine reads it (`scopeOf`): a rule it would not run is
 * not claimed either. A list that cannot be read is a rule that failed; it stays due.
 */
async function ruleDatabasesDue(
  rule: AlertRule,
  name: string,
  slot: string,
  ctx: FleetContext,
  deps: RulesPartDeps,
): Promise<string[]> {
  const restricted = [ctx.tenantIds, deps.databaseIds, deps.workerIds].some((x) => x !== undefined);
  const only = rule.subjectKind === 'database' ? deps.databaseIds : undefined;
  if (restricted && !(rule.subjectKind === 'database' ? only : deps.includePlatform)) return [];
  try {
    const ids =
      (await rule.databases?.({
        now: ctx.now,
        ...(only ? { databaseIds: only } : {}),
      })) ?? [];
    return await databasesDue(name, slot, only ? ids.filter((id) => only.includes(id)) : ids, {
      reachOf: deps.reachOf,
      leftOut: ctx.leftOut,
    });
  } catch (error) {
    console.error(`fleet: alert.rule_failed rule ${rule.code} ${scrubError(error)}`);
    return [];
  }
}

/**
 * The `rules` part of the fleet tick: each rule whose interval is due is claimed
 * (`<prefix>.rule.<code>`, one statement) and evaluated, one rule per unit, while at least
 * `FLEET_STOP_MARGIN_MS` is left; a rule with `databases` once for each database, on the claim of that
 * one. The tick's `tenantIds` pass through as the restriction. After the rules, so that a mail that
 * hangs keeps none of them from being evaluated, a tick without that restriction mails the alerts the
 * server of the clients wrote (`mailWrittenAlerts`): once a minute, claimed like a rule
 * (`<prefix>.written_alerts`), so of two ticks at once only one sends them.
 */
export function rulesPart(
  rules: readonly AlertRule[] = FLEET_RULES,
  deps: RulesPartDeps = {},
): FleetPart {
  return {
    name: 'rules',
    async run(ctx): Promise<FleetPartReport> {
      const totals = { evaluated: 0, opened: 0, updated: 0, resolved: 0, emailed: 0 };
      const stopped = (): FleetPartReport => ({
        ran: totals.evaluated > 0,
        units: totals.evaluated,
        detail: { ...totals, stopped: STOPPED_FOR_BUDGET },
      });
      const evaluate = async (
        rule: AlertRule,
        within: { databaseIds?: readonly string[] | undefined; includePlatform?: boolean },
        leftOut: LeftOut | undefined,
      ): Promise<void> => {
        const { databaseIds, includePlatform = deps.includePlatform } = within;
        const result = await evaluateRules({
          rules: [rule],
          now: ctx.now,
          ...(ctx.tenantIds !== undefined ? { tenantIds: ctx.tenantIds } : {}),
          ...(databaseIds !== undefined ? { databaseIds } : {}),
          ...(deps.workerIds !== undefined ? { workerIds: deps.workerIds } : {}),
          ...(includePlatform !== undefined ? { includePlatform } : {}),
          ...(deps.queueOf ? { queueOf: deps.queueOf } : {}),
          ...(leftOut ? { leftOut } : {}),
          ...(deps.alert ? { deps: deps.alert } : {}),
        });
        totals.evaluated++;
        totals.opened += result.opened;
        totals.updated += result.updated;
        totals.resolved += result.resolved;
        totals.emailed += result.emailed;
      };
      for (const rule of rules) {
        if (ctx.left() < FLEET_STOP_MARGIN_MS) return stopped();
        const slot = ruleSlot(ctx.now, rule.everySeconds);
        const name = `${ctx.cursorPrefix}.rule.${rule.code}`;
        if (!rule.databases) {
          if (!(await claimSlot(name, slot))) continue;
          let off = false;
          await evaluate(rule, { databaseIds: deps.databaseIds }, (id) => {
            off = true;
            ctx.leftOut?.(id);
          });
          // A rule of the queues that could not look everywhere: a host that reaches more may do it
          // in this interval still.
          if (off) await giveBackSlot(name, slot);
          continue;
        }
        for (const databaseId of await ruleDatabasesDue(rule, name, slot, ctx, deps)) {
          if (ctx.left() < FLEET_STOP_MARGIN_MS) return stopped();
          const cursor = databaseCursor(name, databaseId);
          if (!(await claimSlot(cursor, slot))) continue;
          let off = false;
          await evaluate(rule, { databaseIds: [databaseId], includePlatform: true }, (id) => {
            off = true;
            ctx.leftOut?.(id);
          });
          // Not reached any more since the question: the rule said nothing, and another host may.
          if (off) await giveBackSlot(cursor, slot);
        }
      }
      if (ctx.tenantIds === undefined && ctx.left() >= FLEET_STOP_MARGIN_MS) {
        try {
          const slot = ruleSlot(ctx.now, WRITTEN_EVERY_SECONDS);
          if (await claimSlot(`${ctx.cursorPrefix}.written_alerts`, slot)) {
            totals.emailed += await mailWrittenAlerts({
              now: ctx.now,
              forMs: ctx.left(),
              ...(deps.alert ? { deps: deps.alert } : {}),
            });
          }
        } catch (error) {
          // The next claim looks again.
          console.error(`fleet: alert.written_failed ${scrubError(error)}`);
        }
      }
      return totals.evaluated + totals.emailed > 0
        ? { ran: true, units: totals.evaluated, detail: { ...totals } }
        : { ran: false, units: 0 };
    },
  };
}
