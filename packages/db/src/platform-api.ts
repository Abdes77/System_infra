// platformApi(role?): one typed method per function of schema `platform_api`
// (docs/contracts/tenancy.md §3). This is the only way the client role reaches platform data.
// An error the function raises (`raise exception '<CODE>'`) becomes a PlatformApiError.
import postgres from 'postgres';
import { markInTransaction } from './connection-failure.ts';
import type {
  AdsAlarmCode,
  AdsFundsAlarmCode,
  AdsManager,
  AdsPlatformKey,
  AutomationStateRow,
  BillingAdvance,
  BillingDuplicate,
  BillingEventApplied,
  BillingEventClaim,
  BillingNotice,
  BillingNoticeKind,
  BillingStage,
  BillingState,
  BillingStateName,
  Branding,
  ClosedTenant,
  CustomDomain,
  DatabaseEntry,
  DbRole,
  DueDomain,
  EmailDomain,
  EmailDomainPatch,
  EmailPauseReason,
  EndNext,
  EndToCheck,
  EndWish,
  ExperimentPolicyRow,
  ExperimentRow,
  ExperimentTouchEffect,
  ExperimentUnitRow,
  FunnelEvent,
  FxRateItem,
  FxRateRow,
  Handoff,
  HandoffProof,
  HandoffStaff,
  HandoffTicket,
  IntakeProfileOffer,
  Json,
  JsonObject,
  LeavingHostname,
  ListedDomain,
  MeterClaim,
  MeterDue,
  MeterMetric,
  NextOffer,
  OAuthState,
  OfferChange,
  OfferedPlan,
  PaidPrice,
  PaymentAccountRow,
  PlanPrice,
  PlatformApi,
  PlatformErrorCode,
  PresentOffer,
  PublicPlan,
  RecordTypeMoveReport,
  RecordTypeMoveRequests,
  RevenueEntry,
  RevenueWorkspace,
  Row,
  ScriptConnection,
  ShownOffer,
  SigninSession,
  Signup,
  SignupInput,
  SiteDomain,
  SiteHostRow,
  SiteStateRow,
  SqlRunner,
  StoredCheckout,
  SubscriptionSaved,
  TakenOffer,
  TemplateVersion,
  TenantPriceDue,
  TenantPriceMay,
  TenantPriceRow,
  TenantRef,
  TenantRuntime,
  TenantScript,
  TrialOfferMatch,
  UsageItem,
  WorkspaceEnd,
} from './contract.ts';
import { PlatformApiError, PlatformTimeout } from './contract.ts';
import { noteDatabaseId } from './database-ids.ts';
import { dbLimits, dbLimitsOfNewPool } from './db-limits.ts';
import { assertNotDispatch, currentDbRole } from './db-role.ts';
import { commandEnv, type Env, platformUrlOf } from './env.ts';
import { JSON_TYPES } from './json-types.ts';
import { shareOf } from './platform-share.ts';
import { storedMap } from './stored-map.ts';

const CODES: ReadonlySet<string> = new Set<PlatformErrorCode>([
  'INVALID_SUBDOMAIN',
  'RESERVED_SUBDOMAIN',
  'SUBDOMAIN_TAKEN',
  'UNKNOWN_PLAN',
  'INVALID_SEATS',
  'SIGNUP_NOT_FOUND',
  'SIGNUP_NOT_PAID',
  'INVALID_HOSTNAME',
  'TENANT_NOT_FOUND',
  'INVALID_BRANDING',
  'INVALID_BATCH',
  'UNKNOWN_EVENT',
  'INVALID_LIMIT',
  'INVALID_LEASE',
  'RESERVED_HOSTNAME',
  'HOSTNAME_TAKEN',
  'NOT_THE_OWNER',
  'MORE_THAN_ONE_OWNER',
  'SITE_NOT_FOUND',
  'TOO_MANY_DOMAINS',
  'INVALID_DOMAIN',
  'DOMAIN_TAKEN',
  'DOMAIN_NOT_FOUND',
  'UNKNOWN_PROVIDER',
  'ROUTE_TAKEN',
  'ACCOUNT_TAKEN',
  'SIGNUP_NOT_STARTED',
  'SIGNUP_PROVISIONED',
  'REGION_CLOSED',
  'OFFER_NOT_VALID',
  'OFFER_HOLDS_LIMIT',
  'HAS_SUBSCRIPTION',
  'NOT_OPEN',
  'NO_OFFER',
  'OFFER_CHANGED',
  'OFFER_NEEDS_CARD',
  'ALREADY_USED',
  'NOT_ENDED',
  'HAS_DEBT',
  'DELETION_STARTED',
  'SIGNIN_POLICY_INVALID',
  'OAUTH_STATE_LIMIT',
  'INVALID_METER',
  'NO_DATABASE',
  'DATABASE_IN_USE',
  'DATABASE_NOT_ACTIVE',
  'USER_REQUIRED',
  'INVALID_DRAW',
  'INVALID_UNIT',
  'TEST_TAKEN',
  'INVALID_TOUCH',
  'INVALID_HOUR',
  'INVALID_COUNT',
  'INVALID_RANGE',
  'ADS_PACE_INPUT',
  'ADS_MANAGER_INPUT',
  'TOO_MANY_OFFERS',
  'INVALID_OFFER',
  'SHELF_BUSY',
  'INVALID_TOTALS',
  'PRICE_NOT_FOUND',
  'INVALID_PRICE_REASON',
]);

/**
 * The key of the lock of staff changes: the same bigint as `STAFF_CHANGE_LOCK_KEY` of
 * packages/server-admin/src/auth/managers.ts (every staff change holds it exclusively until it
 * commits). `handoff_staff_allowed` takes it shared before it asks.
 */
const STAFF_CHANGE_LOCK_KEY = '7310028786351826534';

/**
 * The longest a support sign-in waits for a running staff change, in milliseconds: both shared
 * waits on the lock of staff changes (the redeem's question below and `support.start`'s
 * `lockStaffChangesShared`). A change holds the lock for the time of one short transaction; one
 * that does not end must not keep the few connections of the pool, which serves every request.
 */
const STAFF_CHANGE_WAIT_MS = 3000;
let staffChangeWait = STAFF_CHANGE_WAIT_MS;

/** The limit in force for a shared wait on the lock of staff changes, in milliseconds. */
export function staffChangeWaitMs(): number {
  return staffChangeWait;
}

/**
 * Sets (or with `null` restores) that limit and returns the one it replaces; tests only: they hold
 * the lock past the limit, and with a short one the staff changes of other test files go on.
 */
export function setStaffChangeWaitForTests(ms: number | null): number {
  const before = staffChangeWait;
  staffChangeWait = ms ?? STAFF_CHANGE_WAIT_MS;
  return before;
}

/** The code of a statement PostgreSQL ended because its `lock_timeout` ran out. */
const LOCK_NOT_AVAILABLE = '55P03';

type Sql = ReturnType<typeof postgres>;
const pools = new Map<string, Sql>();

/** Connections of the platform's pool unless the process set its own number (`setDbLimits`). */
const POOL_SIZE = 4;

/** One small pool per platform URL; the connections close themselves when idle. */
function poolOf(role: DbRole, env?: Env): Sql {
  assertNotDispatch(role, 'platform database');
  const platformUrl = platformUrlOf(role, commandEnv(undefined, env));
  let sql = pools.get(platformUrl);
  if (!sql) {
    const size = dbLimitsOfNewPool()?.platformConnections;
    const limitMs = platformLimitMs(role);
    sql = postgres(platformUrl, {
      max: size ?? POOL_SIZE,
      idle_timeout: 20,
      onnotice: () => {},
      ...(size === undefined ? {} : ONLY_ITS_CONNECTIONS),
      // Not the driver's 30 s: as long as one that gets no answer waits, nobody else has its place.
      ...(limitMs === undefined ? {} : { connect_timeout: limitMs / 1000 }),
      types: JSON_TYPES,
    });
    pools.set(platformUrl, sql);
  }
  return sql;
}

const doorPools = new WeakMap<Sql, LeasingPool>();

/**
 * `pool` for what strangers cause (the counts of the door, the plans on a website): in a process with
 * `platformConnections` of two or more all of that together has all but one at most, else all.
 */
function doorPool(pool: Sql): LeasingPool {
  const size = dbLimits()?.platformConnections;
  if (size === undefined || size < 2) return pool;
  let share = doorPools.get(pool);
  if (!share) {
    share = shareOf(pool, size - 1);
    doorPools.set(pool, share);
  }
  return share;
}

/**
 * For a pool that may never open one connection more than its `max`: the driver otherwise reads the
 * types it does not know on a further connection of its own, the first time it meets one.
 */
export const ONLY_ITS_CONNECTIONS = { eager_types: true } as const;

/** One statement on the connection of `onOneConnection`. */
export type RunStatement = (
  text: string,
  params?: readonly unknown[],
  options?: { simple: boolean },
) => Promise<postgres.RowList<postgres.Row[]>>;

/** The type `unknown` of PostgreSQL: the server finds the type itself, as for a parameter without one. */
const UNKNOWN_OID = 705;

/**
 * The parameters of a statement with a limit, so that the driver has no type to ask the server for. A
 * statement cancelled while that question is unanswered never settles in the driver (4.2.0), and its
 * connection would be lost to the pool for good. Texts, numbers and nulls go as the text they are;
 * an array or an object is still asked for, for only the type tells how it is written: give it as
 * JSON text. The stand-in of a tenant's pool has no `typed`; it closes such a connection itself
 * (`sharingPool` of tenant-db.ts).
 */
const untold = (conn: Partial<postgres.ReservedSql>, params: readonly unknown[]): never[] =>
  params.map((value) =>
    conn.typed && (value === null || typeof value === 'string' || typeof value === 'number')
      ? conn.typed((value === null ? null : String(value)) as never, UNKNOWN_OID)
      : value,
  ) as never[];

/** What `onOneConnection` needs of a pool. */
export type LeasingPool = Pick<Sql, 'reserve'>;

/**
 * The error of a statement that ran past the process's limit (`setDbLimits`): shaped as a connection
 * that timed out, so `isDbUnavailable` takes it for a database that does not answer.
 */
const noAnswer = (limitMs: number): Error =>
  Object.assign(new Error(`the database did not answer within ${limitMs} ms`), {
    code: 'ETIMEDOUT',
    syscall: 'query',
  });

/**
 * Runs `work` with a connection of `pool` held for it. With `limitMs` each statement has that long,
 * the first one together with the wait for the connection. When a limit passes, the caller gets the
 * error at once, the running statements are cancelled and no later one is sent; the connection goes
 * back only when the server has served the cancel and they have settled, as in `pingDb`, so a late
 * cancel never reaches the next statement on it. One given back inside a transaction is closed by
 * the driver. So each statement with a limit has to settle once it is cancelled, whatever the server
 * does: see `untold`.
 */
export function onOneConnection<T>(
  pool: LeasingPool,
  limitMs: number | undefined,
  work: (run: RunStatement) => Promise<T>,
): Promise<T> {
  let late: Error | undefined;
  let giveUp: (error: Error) => void = () => {};
  const gaveUp = new Promise<never>((_, reject) => {
    giveUp = reject;
  });
  gaveUp.catch(() => {});
  /** After `ms` the limit has passed, unless stopped before. */
  const watch = (ms: number, cancel: () => void): (() => void) => {
    if (limitMs === undefined) return () => {};
    const timer = setTimeout(() => {
      if (!late) {
        late = noAnswer(limitMs);
        giveUp(late);
        cancel();
      }
    }, ms);
    return () => clearTimeout(timer);
  };
  const running = new Set<Promise<unknown> & { cancel(): Promise<void> }>();
  let served: Promise<unknown> = Promise.resolve();
  const cancelAll = (): void => {
    served = Promise.allSettled([...running].flatMap((query) => [query.cancel(), query]));
  };
  const since = performance.now();
  const lease = pool.reserve();
  const held = (async (): Promise<T> => {
    const stop = watch(limitMs ?? 0, () => void lease.cancel().catch(() => {}));
    let conn: postgres.ReservedSql;
    try {
      conn = await lease;
    } catch (error) {
      throw late ?? error;
    } finally {
      stop();
    }
    let first = true;
    const run: RunStatement = async (text, params = [], options) => {
      if (late) throw late;
      const left = (limitMs ?? 0) - (first ? performance.now() - since : 0);
      first = false;
      const sent = limitMs === undefined ? (params as never[]) : untold(conn, params);
      const query = conn.unsafe(text, sent, options);
      running.add(query);
      const stopStatement = watch(Math.max(0, left), cancelAll);
      try {
        return await query;
      } catch (error) {
        throw late ?? error;
      } finally {
        stopStatement();
        running.delete(query);
      }
    };
    try {
      if (late) throw late;
      return await Promise.race([work(run), gaveUp]);
    } finally {
      await served;
      conn.release();
    }
  })();
  held.catch(() => {});
  return Promise.race([held, gaveUp]);
}

/**
 * One transaction on a connection of `onOneConnection`, as the driver's own: a throw of `fn` rolls it
 * back, and a statement that failed fails it, also when `fn` caught the error.
 */
function heldTransaction<T>(
  pool: LeasingPool,
  limitMs: number | undefined,
  mode: string,
  fn: (run: RunStatement) => Promise<T>,
): Promise<T> {
  return onOneConnection(pool, limitMs, async (run) => {
    let failed: { error: unknown } | undefined;
    let ending = false;
    await run(`begin ${mode}`);
    let result: T;
    try {
      result = await fn(async (text, params, options) => {
        if (ending) throw new Error('the transaction has ended');
        try {
          return await run(text, params, options);
        } catch (error) {
          failed ??= { error };
          throw error;
        }
      });
      if (failed) throw failed.error;
    } catch (error) {
      ending = true;
      // On a lost connection there is nothing left to roll back: the first error is the answer.
      await run('rollback').catch(() => {});
      throw failed && (error as { code?: unknown } | null)?.code === '25P02' ? failed.error : error;
    }
    ending = true;
    const done = await run('commit');
    if (done.command !== 'COMMIT') throw new Error('the server rolled the transaction back');
    return result;
  });
}

/** The limit of a platform statement of `role` in this process: none for the migrator. */
const platformLimitMs = (role: DbRole): number | undefined =>
  role === 'migrator' ? undefined : dbLimits()?.statementMs;

const HOST_CHANGES_KEY = Symbol.for('erp.db.hostChanges');

/**
 * How many times this process changed which tenant a hostname belongs to (a tenant provisioned, a
 * custom domain requested, activated, checked or ended, a website's name requested, activated or
 * ended): a cache of hostname to tenant compares it with the count it saw and starts afresh when it moved (`workspaceResolver` of `@erp/server`).
 * On `globalThis`, so a second copy of this package in the process (an online step) counts too.
 */
export function hostChanges(): number {
  return (globalThis as { [HOST_CHANGES_KEY]?: number })[HOST_CHANGES_KEY] ?? 0;
}

/** Counts one change of hostnames (see `hostChanges`); called after the change is written. */
export function noteHostChange(): void {
  const holder = globalThis as { [HOST_CHANGES_KEY]?: number };
  holder[HOST_CHANGES_KEY] = (holder[HOST_CHANGES_KEY] ?? 0) + 1;
}

/** Runs a call that may change a hostname's tenant, and counts the change once it has ended. */
async function changingHosts<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } finally {
    noteHostChange();
  }
}

/** How long `pingDb` waits for an answer, in milliseconds. */
export const PING_LIMIT_MS = 5000;

/** How long `database_touch` waits for an answer, in milliseconds. */
export const TOUCH_LIMIT_MS = 5000;

/**
 * How long a question to the registry (`databases_list`, `database_region`, `database_endpoint`,
 * `dispatch_endpoint`) waits for an answer, in milliseconds. One that is never answered would keep
 * its connection, one of the pool's few; after the limit it is cancelled, and the driver closes a
 * connection on which that brings no answer either. Longer than the callers' own waits (30 s at
 * most), so that theirs end first.
 */
export const REGISTRY_LIMIT_MS = 35_000;

/** How long `assistant_mode` waits for an answer, in milliseconds. */
export const ASSISTANT_MODE_LIMIT_MS = 4000;

/** How long `personal_switch` waits for an answer, in milliseconds. */
export const PERSONAL_SWITCH_LIMIT_MS = 4000;

/**
 * `select 1` on a pooled platform connection of `role`; it reads no table. It rejects when the
 * database does not answer within `ownLimitMs` (5 s, or the shorter limit of a process that called
 * `setDbLimits`), and the query is then cancelled, so a slow
 * database cannot fill the pool with waiting pings (see `withinLimit`).
 */
export async function pingDb(
  role: DbRole = 'client',
  env?: Env,
  ownLimitMs: number = PING_LIMIT_MS,
): Promise<void> {
  const limitMs = Math.min(ownLimitMs, platformLimitMs(role) ?? ownLimitMs);
  await withinLimit(poolOf(role, env), limitMs, (conn) => conn.unsafe('select 1'));
}

/**
 * Runs one query on a connection of the pool; `PlatformTimeout` when it has not answered within
 * `limitMs`, the wait for a connection included, and the query is then cancelled.
 *
 * The query holds its connection as its own (`reserve`). After a timeout the connection goes back
 * to the pool only when the server has served the cancel request and the cancelled query has
 * settled: the cancel travels on a connection of its own and may reach the server after the
 * answer it was meant to stop, and it must not then stop the next query sent on that backend.
 */
async function withinLimit(
  pool: LeasingPool,
  limitMs: number,
  send: (conn: postgres.ReservedSql) => postgres.PendingQuery<postgres.Row[]>,
): Promise<postgres.Row[]> {
  const lease = pool.reserve();
  let timedOut = false;
  let conn: postgres.ReservedSql | undefined;
  let query: postgres.PendingQuery<postgres.Row[]> | undefined;
  const answer = (async (): Promise<postgres.Row[]> => {
    const reserved = await lease;
    if (timedOut) {
      // The limit passed while the query waited for its connection: nothing was sent on it.
      reserved.release();
      return [];
    }
    conn = reserved;
    query = send(reserved);
    return await query;
  })();
  // Whatever happens to the query after the race is settled is not an unhandled rejection.
  answer.catch(() => {});
  let timer: ReturnType<typeof setTimeout> | undefined;
  let noteReleased = (): void => {};
  const released = new Promise<void>((done) => {
    noteReleased = done;
  });
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      // Reject first: cancelling a query that is still queued settles it at once with a cancel
      // error of its own, which would otherwise win the race.
      reject(new PlatformTimeout(limitMs, released));
      if (conn && query) {
        const reserved = conn;
        // The cancel travels on its own connection; whether it fails, now or later, is not the
        // caller's concern (an unhandled rejection of it would crash the process).
        const cancelled = query.cancel().catch(() => {});
        void Promise.allSettled([cancelled, query]).then(() => {
          reserved.release();
          noteReleased();
        });
      } else {
        void lease.cancel().catch(() => {});
        // Settled either way: withdrawn from the queue, or granted this moment and given back.
        answer.then(noteReleased, noteReleased);
      }
    }, limitMs);
  });
  try {
    return await Promise.race([answer, timeout]);
  } finally {
    clearTimeout(timer);
    if (!timedOut) conn?.release();
  }
}

/** The type `text` of PostgreSQL. */
const TEXT_OID = 25;

/**
 * The parameters of a query with a limit, each text, number, boolean and null sent as `text`, which its
 * cast in the SQL reads (`$2::int`). For a parameter without a type the driver first asks the server for it, and
 * a query cancelled while that question is unanswered waits on without an end; with one, the driver
 * closes the connection when the server does not answer the cancel within 5 s (its
 * `cancel_timeout`), and the pool opens another.
 */
const typedTexts = (conn: postgres.ReservedSql, params: readonly unknown[]): never[] =>
  params.map((value) =>
    value === null || ['string', 'number', 'boolean'].includes(typeof value)
      ? conn.typed((value === null ? null : String(value)) as never, TEXT_OID)
      : value,
  ) as never[];

const iso = (d: Date): string => d.toISOString();

function toPlatformError(error: unknown): unknown {
  const e = error as { code?: unknown; message?: unknown };
  if (e && e.code === 'P0001' && typeof e.message === 'string' && CODES.has(e.message)) {
    return new PlatformApiError(e.message as PlatformErrorCode);
  }
  return error;
}

/** A time of a jsonb answer (ISO text with its offset), or null. */
const timeOf = (value: string | null | undefined): Date | null =>
  value === null || value === undefined ? null : new Date(value);

/**
 * A reported type as the SQL function reads it: times as ISO text (UTC); a member the caller
 * left out stays out, so the function stores its default.
 */
function moveReportJson(item: RecordTypeMoveReport): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(item)) {
    if (value === undefined) continue;
    out[key] = value instanceof Date ? iso(value) : value;
  }
  return out;
}

const storedCheckoutOf = (r: Row): StoredCheckout => ({
  sessionId: r.session_id as string | null,
  terms: r.terms as string | null,
  version: r.version as number,
});

const signupOf = (r: Row): Signup => ({
  id: r.id as string,
  email: r.email as string,
  userId: r.user_id as string | null,
  companyName: r.company_name as string,
  subdomain: r.subdomain as string,
  planKey: r.plan_key as string,
  seats: r.seats as number,
  status: r.status as Signup['status'],
  tenantId: r.tenant_id as string | null,
  createdAt: r.created_at as Date,
  ...(r.price_id === null ? {} : { priceId: r.price_id as string }),
});

/** A row of the functions of migration 4220 that answer a price. */
/** What is paid on a subscription, as the arguments `p_amount` to `p_tax` of migration 4246. */
const paidArgs = (paid: PaidPrice | null): unknown[] => [
  paid?.amountMinor ?? null,
  paid?.currency ?? null,
  paid?.interval ?? null,
  paid?.tax ?? null,
];

const planPriceOf = (r: Row): PlanPrice => ({
  id: r.id as string,
  planKey: r.plan_key as string,
  seller: r.seller as string,
  sellerName: r.seller_name as string,
  livemode: r.livemode as boolean,
  currency: r.currency as string,
  // An int8 comes as text; the table's check keeps it an exact number.
  amountMinor: Number(r.amount_minor),
  interval: r.interval as PlanPrice['interval'],
  tax: r.tax as PlanPrice['tax'],
  stripePriceId: r.stripe_price_id as string | null,
  inUse: r.in_use as boolean,
  usedFrom: r.used_from as Date | null,
});

const offeredPlanOf = (r: Row): OfferedPlan => ({
  key: r.key as string,
  seatMin: r.seat_min as number,
  seatMax: r.seat_max as number | null,
});

const domainOf = (r: Row): CustomDomain => ({
  hostname: r.hostname as string,
  status: r.status as CustomDomain['status'],
  verifiedAt: r.verified_at as Date | null,
});

/** A row of `oauth_state_peek` or `oauth_state_take`. */
const oauthStateOf = (r: Row): OAuthState => ({
  tenantId: r.tenant_id as string,
  connectionId: r.connection_id as string,
  codeVerifierBox: r.code_verifier_box as JsonObject,
});

/** A row of `payment_account_get` or `payment_account_put`. */
const paymentAccountOf = (r: Row): PaymentAccountRow => ({
  provider: r.provider as PaymentAccountRow['provider'],
  accountId: r.account_id as string,
  state: r.state as PaymentAccountRow['state'],
  checkedAt: r.checked_at as Date,
  updatedAt: r.updated_at as Date,
});

/** A row of `experiments_open`. An open test has its `intake_until` (a check of the table). */
const experimentOf = (r: Row): ExperimentRow => ({
  id: r.id as string,
  kind: r.kind as string,
  subject: r.subject as string,
  state: r.state as ExperimentRow['state'],
  delivery: r.delivery as ExperimentRow['delivery'],
  watchedBy: r.watched_by as ExperimentRow['watchedBy'],
  versions: r.versions as ExperimentRow['versions'],
  stages: r.stages as ExperimentRow['stages'],
  goals: r.goals as ExperimentRow['goals'],
  winner: r.winner as ExperimentRow['winner'],
  intakeUntil: iso(r.intake_until as Date),
  watchedUntil: r.watched_until === null ? null : iso(r.watched_until as Date),
  limitsRev: r.limits_rev as number | null,
  waived: r.waived as string[],
  rev: r.rev as number,
  returnWanted: r.return_wanted as string | null,
});

const emailDomainOf = (r: Row): EmailDomain => ({
  domain: r.domain as string,
  tenantId: r.tenant_id as string,
  status: r.status as EmailDomain['status'],
  provider: r.provider as string,
  providerId: r.provider_id as string | null,
  records: r.records as EmailDomain['records'],
  dmarc: r.dmarc as EmailDomain['dmarc'],
  createdAt: r.created_at as Date,
  verifiedAt: r.verified_at as Date | null,
  checkedAt: r.checked_at as Date | null,
  nextCheckAt: r.next_check_at as Date,
  failedSince: r.failed_since as Date | null,
});

/** The patch of `email_domain_set` under the column names, times as ISO text (UTC). */
function emailDomainPatch(patch: EmailDomainPatch): Record<string, Json> {
  const time = (d: Date | null): string | null => (d === null ? null : iso(d));
  const out: Record<string, Json> = {};
  if (patch.status !== undefined) out.status = patch.status;
  if (patch.providerId !== undefined) out.provider_id = patch.providerId;
  if (patch.records !== undefined) out.records = patch.records;
  if (patch.dmarc !== undefined) out.dmarc = patch.dmarc;
  if (patch.verifiedAt !== undefined) out.verified_at = time(patch.verifiedAt);
  if (patch.checkedAt !== undefined) out.checked_at = time(patch.checkedAt);
  if (patch.nextCheckAt !== undefined) out.next_check_at = time(patch.nextCheckAt);
  if (patch.failedSince !== undefined) out.failed_since = time(patch.failedSince);
  return out;
}

const dueDomainOf = (r: Row): DueDomain => ({
  hostname: r.hostname as string,
  status: r.status as DueDomain['status'],
  requestedAt: r.requested_at as Date,
  checkedAt: r.checked_at as Date | null,
  failingSince: r.failing_since as Date | null,
});

/** A row of `domain_list`, `portal_domain_request` or `portal_domain_activate`. */
const listedDomainOf = (r: Row): ListedDomain => ({
  ...dueDomainOf(r),
  verifiedAt: r.verified_at as Date | null,
});

/** A row of `site_domain_list`, `site_domain_request` or `site_domain_activate`. */
const siteDomainOf = (r: Row): SiteDomain => ({
  ...listedDomainOf(r),
  siteId: r.site_id as string,
  kind: r.kind as SiteDomain['kind'],
});

/** A row of `site_host`. */
const siteHostOf = (r: Row): SiteHostRow => ({
  tenantId: r.tenant_id as string,
  siteId: r.site_id as string,
  tenantStatus: r.tenant_status as SiteHostRow['tenantStatus'],
  kind: r.kind as SiteHostRow['kind'],
  mainHostname: r.main_hostname as string,
  freeHostname: r.free_hostname as string | null,
});

/** A row of `site_states_of`; the day comes as text. */
const siteStateOf = (r: Row): SiteStateRow => ({
  siteId: r.site_id as string,
  status: r.status as SiteStateRow['status'],
  stoppedCode: r.stopped_code as string | null,
  flagged: r.flagged as boolean,
  liveAt: r.live_at as Date | null,
  changedAt: r.changed_at as Date,
  readAt: r.read_at as Date,
  lookedOn: r.looked_on as string | null,
  lookAfter: r.look_after as string | null,
  lookFailed: r.look_failed as number,
});

/** A row of `resolve_host` or `portal_domain_resolve`. */
const tenantRefOf = (r: Row): TenantRef => ({
  tenantId: r.tenant_id as string,
  status: r.status as TenantRef['status'],
  databaseId: r.database_id as string,
  region: r.region as string,
  name: r.name as string,
  branding: r.branding as Branding,
});

const templateOf = (r: Row): TemplateVersion => ({
  templateId: r.template_id as string,
  key: r.key as string,
  version: r.version as number,
  doc: r.doc as Json,
  publishedAt: r.published_at as Date,
});

const signupArgs = (i: SignupInput): unknown[] => [
  i.id,
  i.email,
  i.userId,
  i.companyName,
  i.subdomain,
  i.planKey,
  i.seats,
];
const SIGNUP_ARGS = '$1::uuid, $2::text, $3::uuid, $4::text, $5::text, $6::text, $7::int';

/**
 * Sends one statement with its parameters and answers its rows; with `limitMs`, `withinLimit`; with
 * `strangers`, from the share of the pool that the counts of the door have (`doorPool`).
 */
type Send = (
  text: string,
  params: unknown[],
  limitMs?: number,
  strangers?: boolean,
) => Promise<readonly Row[]>;
/** Runs `ask` in a read committed transaction of its own. */
type Alone = <T>(ask: (send: Send) => Promise<T>) => Promise<T>;

/**
 * The typed functions of `platform_api`, called as `role` (default: the process role, `client`
 * until `setDbRole` is called). `signup_create_staff` needs `admin`. `env` names the connections
 * explicitly (the online-step runner); the default is the process environment. Without `role`
 * the process role is read at each call, so an object made before `setDbRole` follows it.
 * `limitMs`: the longest one statement takes, its wait for a connection included (`PlatformTimeout`).
 * `strangers`: each comes from the share of the pool that leaves a connection to the others
 * (`doorPool`). Neither is for a function that needs a transaction of its own.
 */
export function platformApi(
  role?: DbRole,
  env?: Env,
  every: { limitMs?: number; strangers?: boolean } = {},
): PlatformApi {
  if (role !== undefined) assertNotDispatch(role, 'platformApi');
  const pool = (as: DbRole) => poolOf(as, env);
  const alone: Alone = async <T>(ask: (send: Send) => Promise<T>) => {
    const as = role ?? currentDbRole();
    const mode = 'isolation level read committed';
    if (dbLimits() === null) {
      return (await pool(as).begin(mode, (tx) =>
        ask((text, params) => tx.unsafe<Row[]>(text, params as never[])),
      )) as T;
    }
    return heldTransaction(pool(as), platformLimitMs(as), mode, (run) =>
      ask((text, params) => run(text, params)),
    );
  };
  return apiOver(
    async (text, params, limitMs = every.limitMs, strangers = false) => {
      const as = role ?? currentDbRole();
      const from = strangers || every.strangers ? doorPool(pool(as)) : pool(as);
      const ownMs = platformLimitMs(as);
      if (limitMs !== undefined) {
        return withinLimit(from, Math.min(limitMs, ownMs ?? limitMs), (conn) =>
          conn.unsafe<Row[]>(text, typedTexts(conn, params)),
        );
      }
      return dbLimits() === null
        ? pool(as).unsafe<Row[]>(text, params as never[])
        : onOneConnection(from, ownMs, (run) => run(text, params));
    },
    alone,
    alone,
    () => platformUrlOf(role ?? currentDbRole(), commandEnv(undefined, env)),
  );
}

/**
 * The same functions over a transaction of the platform that is open already (`authDb`), as its
 * role: they see what it wrote, and take no second connection of the pool of 4, for which a few
 * such transactions at once would wait for ever. As with every statement of a transaction, one that
 * fails ends it. A function that moves a hostname counts the change before the commit, so its
 * caller calls `noteHostChange` once more after it. `handoff_staff_allowed` needs a transaction of
 * its own, whose lock limit and snapshots are not those of `tx`: it is refused here. So is a call
 * with a time limit, before anything is sent, because cancelling it would end `tx`:
 * `databases_list`, `database_region`, `database_endpoint`, `database_touch`, `dispatch_endpoint`,
 * `assistant_mode`, `personal_switch`, and a `door_` call that is given one.
 */
export function platformApiIn(tx: SqlRunner): PlatformApi {
  const send: Send = async (text, params, limitMs) => {
    if (limitMs !== undefined) {
      throw new TypeError('a call with a time limit needs platformApi(): the transaction is open');
    }
    return tx.query(text, params);
  };
  return apiOver(
    send,
    async () => {
      throw new TypeError('handoff_staff_allowed: only platformApi() has a transaction of its own');
    },
    (ask) => ask(send),
  );
}

/**
 * `alone`: what needs a transaction of its own; `joined`: statements that need one, an open one too.
 * `platformUrl`: of the database that is asked; not given for an open transaction (`tenant_runtime`).
 */
function apiOver(send: Send, alone: Alone, joined: Alone, platformUrl?: () => string): PlatformApi {
  /**
   * The rows of one call; with `limitMs` it is cancelled after that time (`PlatformTimeout`).
   * `strangers`: it counts what strangers send, and leaves a connection to the others (`doorPool`).
   */
  async function rows(
    text: string,
    params: unknown[] = [],
    limitMs?: number,
    strangers = false,
  ): Promise<Row[]> {
    try {
      return (await send(text, params, limitMs, strangers)).map((row) => ({ ...row }));
    } catch (error) {
      throw toPlatformError(error);
    }
  }
  const first = async (text: string, params?: unknown[], limitMs?: number): Promise<Row | null> =>
    (await rows(text, params, limitMs))[0] ?? null;
  // A jsonb argument travels as text and is cast in SQL. `$n::jsonb` stores the same since every
  // connection takes `JSON_TYPES` (json-types.ts).
  const jsonText = (value: unknown): string => JSON.stringify(value) ?? 'null';
  // A text[] argument travels as a JSON array (text) and becomes an array in SQL.
  const textArray = (n: number): string =>
    `array(select jsonb_array_elements_text($${n}::text::jsonb))::text[]`;

  return {
    async resolve_host(host) {
      const r = await first('select * from platform_api.resolve_host($1::text)', [host]);
      return r ? tenantRefOf(r) : null;
    },
    async tenant_runtime(tenantId) {
      // Read before the question: another role or environment may be the process's own after it.
      // An open transaction may see what nobody else does yet: its answer is not kept.
      const askedOf = platformUrl?.();
      const askedAt = Date.now();
      const r = await first('select * from platform_api.tenant_runtime($1::uuid)', [tenantId]);
      if (!r) return null;
      if (askedOf !== undefined) {
        noteDatabaseId(askedOf, tenantId, r.database_id as string, askedAt);
      }
      const runtime: TenantRuntime = {
        status: r.status as TenantRuntime['status'],
        databaseId: r.database_id as string,
        planKey: r.plan_key as string,
        features: r.features as string[],
        limits: r.limits as Record<string, number>,
        pastDueSince: r.past_due_since as Date | null,
        graceUntil: r.grace_until as Date | null,
        billingUserId: r.billing_user_id as string | null,
        locked: r.locked as boolean,
      };
      return runtime;
    },
    async billing_stage(tenantId) {
      const r = (await first('select * from platform_api.billing_stage($1::uuid)', [
        tenantId,
      ])) as Row;
      const stage: BillingStage = {
        stage: r.stage as BillingStage['stage'],
        restrictedAt: r.restricted_at as Date | null,
        shutAt: r.shut_at as Date | null,
      };
      return stage;
    },
    async billing_state(tenantId) {
      const r = (await first('select * from platform_api.billing_state($1::uuid)', [
        tenantId,
      ])) as Row;
      const state: BillingState = {
        state: r.state as BillingState['state'],
        stage: r.stage as BillingState['stage'],
        trialEndsAt: r.trial_ends_at as Date | null,
        restrictedAt: r.restricted_at as Date | null,
        shutAt: r.shut_at as Date | null,
        closeAt: r.close_at as Date | null,
        policyKey: r.policy_key as string,
        reminderDays: r.reminder_days as number[],
        readonlyFeatures: r.readonly_features as string[] | null,
        trialFeaturesOff: r.trial_features_off as string[] | null,
        // As stored: a string (packages/db/src/stored-map.ts) is mended by `applyTrial`, which then adds
        // the guards against abuse; mended here, nobody would know that they are missing.
        trialLimits: r.trial_limits as Record<string, number> | null,
      };
      return state;
    },
    async workspace_end(tenantId) {
      const r = (await first('select * from platform_api.workspace_end($1::uuid)', [
        tenantId,
      ])) as Row;
      const end: WorkspaceEnd = {
        endsAt: r.ends_at as Date | null,
        wouldEndAt: r.would_end_at as Date | null,
        endedAt: r.ended_at as Date | null,
        dayUnknown: r.day_unknown as boolean,
        openUntil: r.open_until as Date | null,
        held: r.held as boolean,
        ownUntil: r.own_until as Date | null,
        payOpensDays: r.pay_opens_days as number | null,
        goneAt: r.gone_at as Date | null,
        keepDays: r.keep_days as number,
        keepUntil: r.keep_until as Date | null,
        deleteAt: r.delete_at as Date | null,
        cancelled: r.cancelled as boolean,
      };
      return end;
    },
    async billing_end_hold(tenantId, end) {
      const r = await first(
        'select platform_api.billing_end_hold($1::uuid, $2::timestamptz) as until',
        [tenantId, end ? iso(end) : null],
      );
      return (r as Row).until as Date | null;
    },
    async tenant_set_plan(tenantId, planKey) {
      await rows('select platform_api.tenant_set_plan($1::uuid, $2::text)', [tenantId, planKey]);
    },
    async plans_public() {
      const list = await rows('select * from platform_api.plans_public()', []);
      return list.map(
        (r): PublicPlan => ({
          key: r.key as string,
          name: r.name as string,
          description:
            storedMap<string>(r.description, 'plans.description', r.key as string).map ?? {},
          seatMin: r.seat_min as number,
          seatMax: r.seat_max as number | null,
          sort: r.sort as number,
          features: r.features as string[],
          limits: r.limits as Record<string, number>,
        }),
      );
    },
    async tenant_own_plan(tenantId) {
      const r = await first('select * from platform_api.tenant_own_plan($1::uuid)', [tenantId]);
      if (!r) return null;
      return {
        ...offeredPlanOf(r),
        active: r.active as boolean,
        features: r.features as string[],
      };
    },
    async plan_prices_in_use(planKey, livemode) {
      const list = await rows('select * from platform_api.plan_prices_in_use($1::text, $2::bool)', [
        planKey,
        livemode,
      ]);
      const plan = list[0] as Row;
      return {
        everInUse: plan.ever_in_use as boolean,
        saleCurrency: plan.sale_currency as string | null,
        prices: list.filter((r) => r.id !== null).map(planPriceOf),
      };
    },
    async plan_price_get(id) {
      const r = await first('select * from platform_api.plan_price_get($1::uuid)', [id]);
      return r ? planPriceOf(r) : null;
    },
    async plan_price_by_stripe(stripePriceId) {
      const r = await first('select * from platform_api.plan_price_by_stripe($1::text)', [
        stripePriceId,
      ]);
      return r ? planPriceOf(r) : null;
    },
    async signup_set_price(signupId, priceId) {
      const r = await first('select platform_api.signup_set_price($1::uuid, $2::uuid) as stored', [
        signupId,
        priceId,
      ]);
      return (r as Row).stored as boolean;
    },
    async offer_price(offerId) {
      const r = await first('select * from platform_api.offer_price($1::uuid)', [offerId]);
      return r ? planPriceOf(r) : null;
    },
    async signup_offer_price(signupId) {
      const r = await first(
        `select g.* from platform_api.signup_get($1::uuid) s
          cross join lateral platform_api.offer_price(s.trial_offer_id) g
          where g.id = s.price_id`,
        [signupId],
      );
      return r ? planPriceOf(r) : null;
    },
    async signup_set_offer_price(signupId, offerId, priceId) {
      const r = await first(
        'select platform_api.signup_set_offer_price($1::uuid, $2::uuid, $3::uuid) as stored',
        [signupId, offerId, priceId],
      );
      return (r as Row).stored as boolean;
    },
    async tenant_held_price(tenantId, livemode) {
      const r = await first('select * from platform_api.tenant_held_price($1::uuid, $2::bool)', [
        tenantId,
        livemode,
      ]);
      return r ? planPriceOf(r) : null;
    },
    async tenant_price_next(tenantId, livemode) {
      const [r] = await rows('select * from platform_api.tenant_price_next($1::uuid, $2::bool)', [
        tenantId,
        livemode,
      ]);
      if (!r) return null;
      return {
        amountMinor: Number(r.amount_minor),
        currency: r.currency as string,
        interval: r.interval as PlanPrice['interval'],
        tax: r.tax as PlanPrice['tax'],
        notBefore: r.not_before as Date | null,
      };
    },
    async tenant_price_note(tenantId, priceId) {
      await rows('select platform_api.tenant_price_note($1::uuid, $2::uuid)', [tenantId, priceId]);
    },
    async tenant_prices_due(region, limit) {
      const list = await rows('select * from platform_api.tenant_prices_due($1::text, $2::int)', [
        region,
        limit,
      ]);
      return list.map(
        (r): TenantPriceDue => ({
          tenantId: r.tenant_id as string,
          id: r.id as string,
          todo: r.todo as TenantPriceDue['todo'],
          subscriptionId: r.stripe_subscription_id as string | null,
        }),
      );
    },
    async tenant_price_get(tenantId, id) {
      const [r] = await rows('select * from platform_api.tenant_price_get($1::uuid, $2::uuid)', [
        tenantId,
        id,
      ]);
      if (!r) return null;
      return {
        subscriptionId: r.stripe_subscription_id as string | null,
        runsSubscriptionId: r.runs_subscription_id as string | null,
        priceId: r.price_id as string,
        wasPriceId: r.was_price_id as string | null,
        wasNotHigher: r.was_not_higher as boolean,
        notBefore: r.not_before as Date | null,
        toldAt: r.told_at as Date | null,
        applied: r.applied as boolean,
        endedAt: r.ended_at as Date | null,
        endedWhy: r.ended_why as TenantPriceRow['endedWhy'],
        backDue: r.back_due as boolean,
        replacesToldAt: r.replaces_told_at as Date | null,
        onItsWay: r.on_its_way as boolean,
      };
    },
    async tenant_price_telling(tenantId, id, subscriptionId, paid) {
      const [r] = await rows(
        `select not_before from platform_api.tenant_price_telling(
           $1::uuid, $2::uuid, $3::text, $4::int8, $5::text, $6::text, $7::text)`,
        [tenantId, id, subscriptionId, ...paidArgs(paid)],
      );
      return r ? { notBefore: r.not_before as Date | null } : null;
    },
    async tenant_price_told(tenantId, id, subscriptionId) {
      const r = await first(
        'select platform_api.tenant_price_told($1::uuid, $2::uuid, $3::text) as told',
        [tenantId, id, subscriptionId],
      );
      return (r as Row).told as boolean;
    },
    async tenant_price_back_told(tenantId, id) {
      const r = await first(
        'select platform_api.tenant_price_back_told($1::uuid, $2::uuid) as told',
        [tenantId, id],
      );
      return (r as Row).told as boolean;
    },
    async tenant_price_may_change(tenantId, id, subscriptionId, paid, periodEnd) {
      const r = await first(
        `select platform_api.tenant_price_may_change(
           $1::uuid, $2::uuid, $3::text, $4::int8, $5::text, $6::text, $7::text, $8::timestamptz) as may`,
        [tenantId, id, subscriptionId, ...paidArgs(paid), iso(periodEnd)],
      );
      return (r as Row).may as TenantPriceMay;
    },
    async tenant_price_applied(tenantId, id, subscriptionId) {
      const r = await first(
        'select platform_api.tenant_price_applied($1::uuid, $2::uuid, $3::text) as applied',
        [tenantId, id, subscriptionId],
      );
      return (r as Row).applied as boolean;
    },
    async tenant_price_missed(tenantId, id, code) {
      const r = await first(
        'select platform_api.tenant_price_missed($1::uuid, $2::uuid, $3::text) as told',
        [tenantId, id, code],
      );
      return (r as Row).told as boolean;
    },
    async billing_price_differs(priceId, reason) {
      await rows('select platform_api.billing_price_differs($1::uuid, $2::text)', [
        priceId,
        reason,
      ]);
    },
    async closed_tenants_of(userId) {
      const list = await rows('select * from platform_api.closed_tenants_of($1::uuid)', [userId]);
      return list.map(
        (r): ClosedTenant => ({
          tenantId: r.tenant_id as string,
          name: r.name as string,
          closedAt: r.closed_at as Date | null,
          reason: r.reason as ClosedTenant['reason'],
        }),
      );
    },
    async billing_advance(limit) {
      const list = await rows('select * from platform_api.billing_advance($1::int)', [limit]);
      return list.map(
        (r): BillingAdvance => ({
          tenantId: r.tenant_id as string,
          fromState: r.from_state as BillingStateName,
          toState: r.to_state as BillingStateName,
        }),
      );
    },
    async billing_notices_claim(limit) {
      const list = await rows('select * from platform_api.billing_notices_claim($1::int)', [limit]);
      return list.map(
        (r): BillingNotice => ({
          tenantId: r.tenant_id as string,
          key: r.key as string,
          kind: r.kind as BillingNoticeKind,
        }),
      );
    },
    async billing_notices_claim_region(region, limit) {
      const list = await rows(
        'select * from platform_api.billing_notices_claim_region($1::text, $2::int)',
        [region, limit],
      );
      return list.map(
        (r): BillingNotice => ({
          tenantId: r.tenant_id as string,
          key: r.key as string,
          kind: r.kind as BillingNoticeKind,
        }),
      );
    },
    async billing_notice_sent(tenantId, key) {
      await rows('select platform_api.billing_notice_sent($1::uuid, $2::text)', [tenantId, key]);
    },
    async billing_notice_day(tenantId, key) {
      const r = await first('select platform_api.billing_notice_day($1::uuid, $2::text) as day', [
        tenantId,
        key,
      ]);
      return (r as Row).day as Date | null;
    },
    async billing_end_told(tenantId, until) {
      const r = await first(
        'select platform_api.billing_end_told($1::uuid, $2::timestamptz) as until',
        [tenantId, iso(until)],
      );
      return (r as Row).until as Date | null;
    },
    async billing_ends_to_check(region, limit) {
      const list = await rows(
        'select * from platform_api.billing_ends_to_check($1::text, $2::int)',
        [region, limit],
      );
      return list.map(
        (r): EndToCheck => ({
          tenantId: r.tenant_id as string,
          subscriptionId: r.stripe_subscription_id as string,
          plannedEnd: r.planned_end as Date | null,
          report: r.report as boolean,
        }),
      );
    },
    async billing_end_answered(subscriptionId) {
      await rows('select platform_api.billing_end_answered($1::text)', [subscriptionId]);
    },
    async billing_end_wish(tenantId, subscriptionId, lastDay) {
      const r = await first(
        'select platform_api.billing_end_wish($1::uuid, $2::text, $3::timestamptz) as noted',
        [tenantId, subscriptionId, lastDay],
      );
      return (r as Row).noted as boolean;
    },
    async billing_end_next(subscriptionId) {
      const [r] = await rows('select * from platform_api.billing_end_next($1::text)', [
        subscriptionId,
      ]);
      if (!r) return null;
      return {
        todo: r.todo as EndNext['todo'],
        lastDay: r.last_day as Date,
        ours: r.ours as boolean,
        setFor: r.set_for as Date | null,
      };
    },
    async billing_end_asking(subscriptionId, end) {
      const r = await first(
        'select platform_api.billing_end_asking($1::text, $2::timestamptz) as asking',
        [subscriptionId, end],
      );
      return (r as Row).asking as boolean;
    },
    async billing_end_at_once(tenantId, subscriptionId) {
      const r = await first(
        'select platform_api.billing_end_at_once($1::uuid, $2::text) as noted',
        [tenantId, subscriptionId],
      );
      return (r as Row).noted as boolean;
    },
    async billing_end_pressed(tenantId) {
      await rows('select platform_api.billing_end_pressed($1::uuid)', [tenantId]);
    },
    async billing_end_wish_failed(subscriptionId, reason, code) {
      const r = await first(
        'select platform_api.billing_end_wish_failed($1::text, $2::text, $3::text) as told',
        [subscriptionId, reason, code],
      );
      return (r as Row).told as boolean;
    },
    async billing_end_wish_settled(subscriptionId, hasEnd) {
      const r = await first(
        'select platform_api.billing_end_wish_settled($1::text, $2::boolean) as settled',
        [subscriptionId, hasEnd],
      );
      return (r as Row).settled as boolean;
    },
    async billing_end_wishes_dropped(tenantId) {
      await rows('select platform_api.billing_end_wishes_dropped($1::uuid)', [tenantId]);
    },
    async billing_end_wishes_take(region, limit) {
      const list = await rows(
        'select * from platform_api.billing_end_wishes_take($1::text, $2::int)',
        [region, limit],
      );
      return list.map(
        (r): EndWish => ({
          tenantId: r.tenant_id as string,
          subscriptionId: r.stripe_subscription_id as string,
          lastDay: r.last_day as Date,
          todo: r.todo as EndWish['todo'],
          triedAt: r.tried_at as Date,
        }),
      );
    },
    async meter_open() {
      await rows('select platform_api.meter_open()', []);
    },
    async meter_due(limit, after = null) {
      const list = await rows(
        `select tenant_id, metric, month::text as month, used::text as used,
                allowance::text as allowance, owed::text as owed, reported::text as reported,
                pending::text as pending, plan_key, live, item_known, customer_id, subscription_id
           from platform_api.meter_due($1::int, $2::uuid)`,
        [limit, after],
      );
      return list.map(
        (r): MeterDue => ({
          tenantId: r.tenant_id as string,
          metric: r.metric as MeterMetric,
          month: r.month as string,
          used: Number(r.used),
          allowance: r.allowance === null ? null : Number(r.allowance),
          owed: Number(r.owed),
          reported: Number(r.reported),
          pending: r.pending === null ? null : Number(r.pending),
          planKey: r.plan_key as string,
          live: r.live as boolean,
          itemKnown: r.item_known as boolean,
          customerId: r.customer_id as string,
          subscriptionId: r.subscription_id as string,
        }),
      );
    },
    async meter_subscribed(tenantId) {
      const r = await first('select platform_api.meter_subscribed($1::uuid) as subscribed', [
        tenantId,
      ]);
      return r?.subscribed === true;
    },
    async meter_item_noted(tenantId, metric, month, itemFor) {
      await rows(
        'select platform_api.meter_item_noted($1::uuid, $2::text, $3::text::date, $4::text)',
        [tenantId, metric, month, itemFor],
      );
    },
    async meter_claim(tenantId, metric, month, total, customerId) {
      const r = await first(
        `select reported::text as reported, pending::text as pending, customer_id, stale,
                other_customer
           from platform_api.meter_claim($1::uuid, $2::text, $3::text::date, $4::text::int8, $5::text)`,
        [tenantId, metric, month, total, customerId],
      );
      if (!r) return null;
      const claim: MeterClaim = {
        reported: Number(r.reported),
        pending: r.pending === null ? null : Number(r.pending),
        customerId: r.customer_id as string | null,
        stale: r.stale as boolean,
        otherCustomer: r.other_customer as boolean,
      };
      return claim;
    },
    async meter_reported(tenantId, metric, month, reported) {
      await rows(
        'select platform_api.meter_reported($1::uuid, $2::text, $3::text::date, $4::text::int8)',
        [tenantId, metric, month, reported],
      );
    },
    async template_version(templateId, version) {
      const r = await first('select * from platform_api.template_version($1::uuid, $2::int)', [
        templateId,
        version,
      ]);
      return r ? templateOf(r) : null;
    },
    async latest_template(key) {
      const r = await first('select * from platform_api.latest_template($1::text)', [key]);
      return r ? templateOf(r) : null;
    },
    async signup_create(input) {
      const r = await first(
        `select * from platform_api.signup_create(${SIGNUP_ARGS})`,
        signupArgs(input),
      );
      return signupOf(r as Row);
    },
    async signup_create_staff(input) {
      const r = await first(
        `select * from platform_api.signup_create_staff(${SIGNUP_ARGS})`,
        signupArgs(input),
      );
      return signupOf(r as Row);
    },
    async signup_get(id) {
      const r = await first('select * from platform_api.signup_get($1::uuid)', [id]);
      return r ? signupOf(r) : null;
    },
    async signup_mark_paid(id) {
      const r = await first('select * from platform_api.signup_mark_paid($1::uuid)', [id]);
      return signupOf(r as Row);
    },
    async trial_offer_resolve(planKey, code, email) {
      const r = await first(
        'select * from platform_api.trial_offer_resolve($1::text, $2::text, $3::text)',
        [planKey, code, email],
      );
      if (!r) return null;
      const offer: TrialOfferMatch = {
        id: r.id as string,
        days: r.days as number | null,
        cardRequired: r.card_required as boolean,
      };
      return offer;
    },
    async offer_get(offerId) {
      const r = await first('select platform_api.offer_get($1::uuid) as offer', [offerId]);
      const offer = r?.offer as ShownOffer | null | undefined;
      if (!offer) return null;
      const { map } = storedMap<string>(offer.plan.description, 'plans.description');
      return { ...offer, plan: { ...offer.plan, description: map ?? {} } };
    },
    async plan_by_offer(planKey, code, email) {
      const r = await first(
        'select * from platform_api.plan_by_offer($1::text, $2::text, $3::text)',
        [planKey, code, email],
      );
      return r ? offeredPlanOf(r) : null;
    },
    async signup_plan_by_offer(signupId) {
      const r = await first('select * from platform_api.signup_plan_by_offer($1::uuid)', [
        signupId,
      ]);
      return r ? offeredPlanOf(r) : null;
    },
    async signup_set_offer(signupId, offerId) {
      const r = await first('select * from platform_api.signup_set_offer($1::uuid, $2::uuid)', [
        signupId,
        offerId,
      ]);
      return signupOf(r as Row);
    },
    async signup_take_place(signupId, offerId, ipHash) {
      const r = await first(
        'select * from platform_api.signup_take_place($1::uuid, $2::uuid, $3::text)',
        [signupId, offerId, ipHash],
      );
      return signupOf(r as Row);
    },
    async signup_place_lost(signupId) {
      const r = await first('select platform_api.signup_place_lost($1::uuid) as lost', [signupId]);
      return (r as Row).lost as boolean;
    },
    async signup_offer_undo(signupId) {
      const r = await first('select platform_api.signup_offer_undo($1::uuid) as undone', [
        signupId,
      ]);
      return (r as Row).undone as boolean;
    },
    async signup_offer_close(signupId) {
      const r = await first('select platform_api.signup_offer_close($1::uuid) as closed', [
        signupId,
      ]);
      return (r as Row).closed as boolean;
    },
    async signup_offer_mine(signupId, offerId) {
      const found = await rows(
        'select id from platform_api.signup_offer_mine($1::uuid, $2::uuid) as m (id)',
        [signupId, offerId],
      );
      return found.map((r) => r.id as string);
    },
    async signup_offer_release(signupId) {
      const r = await first('select platform_api.signup_offer_release($1::uuid) as released', [
        signupId,
      ]);
      return (r as Row).released as boolean;
    },
    async regions_open() {
      const result = await rows('select id from platform_api.regions_open()');
      return result.map((r) => r.id as string);
    },
    async signup_set_region(signupId, region) {
      await rows('select platform_api.signup_set_region($1::uuid, $2::text)', [signupId, region]);
    },
    async signup_mark_trial(signupId, ipHash) {
      const r = await first('select platform_api.signup_mark_trial($1::uuid, $2::text) as marked', [
        signupId,
        ipHash,
      ]);
      return (r as Row).marked as boolean;
    },
    async provision_tenant(signupId, tenantId, ownerUserId, hostname) {
      // Two statements of one read committed transaction. `provision_tenant` locks one version of the
      // signup's offer and adds to its uses, which a trigger writes to the other versions: two of them on
      // two versions would wait for each other. So the offer's family is locked before (the order of locks
      // is in the header of migration 4201), and the second statement sees what the one before committed.
      return changingHosts(async () => {
        try {
          return await joined(async (ask) => {
            await ask('select platform_api.offer_family_lock($1::uuid, $2::text)', [
              signupId,
              hostname,
            ]);
            const [r] = await ask(
              'select platform_api.provision_tenant($1::uuid, $2::uuid, $3::uuid, $4::text) as id',
              [signupId, tenantId, ownerUserId, hostname],
            );
            return (r as Row).id as string;
          });
        } catch (error) {
          throw toPlatformError(error);
        }
      });
    },
    async tenant_offer_kinds(tenantId) {
      const r = await first('select platform_api.tenant_offer_kinds($1::uuid) as kinds', [
        tenantId,
      ]);
      return ((r as Row).kinds as string[] | null) ?? null;
    },
    async tenant_take_offer(tenantId, versionId) {
      const r = await first('select platform_api.tenant_take_offer($1::uuid, $2::uuid) as offer', [
        tenantId,
        versionId,
      ]);
      return (r as Row).offer as TakenOffer;
    },
    async tenant_next_offer(tenantId) {
      const r = await first('select platform_api.tenant_next_offer($1::uuid) as offer', [tenantId]);
      return ((r as Row).offer as NextOffer | null) ?? null;
    },
    async tenant_offer_after_end(tenantId) {
      const r = await first('select platform_api.tenant_offer_after_end($1::uuid) as offer', [
        tenantId,
      ]);
      return ((r as Row).offer as NextOffer | null) ?? null;
    },
    async subscription_left_behind(tenantId, stripeSubscriptionId) {
      const r = await first('select platform_api.subscription_left_behind($1::uuid, $2) as is_so', [
        tenantId,
        stripeSubscriptionId,
      ]);
      return (r as Row).is_so === true;
    },
    async tenant_offer_change(tenantId) {
      const r = await first('select platform_api.tenant_offer_change($1::uuid) as change', [
        tenantId,
      ]);
      return ((r as Row).change as OfferChange | null) ?? null;
    },
    async tenant_present_offer(tenantId) {
      const r = await first('select platform_api.tenant_present_offer($1::uuid) as offer', [
        tenantId,
      ]);
      return ((r as Row | null)?.offer as PresentOffer | null) ?? null;
    },
    async billing_set_past_due(tenantId, since) {
      await rows('select platform_api.billing_set_past_due($1::uuid, $2::timestamptz)', [
        tenantId,
        since === null ? null : iso(since),
      ]);
    },
    async billing_event_once(eventId) {
      const r = await first('select platform_api.billing_event_once($1::text) as first', [eventId]);
      return (r as Row).first as boolean;
    },
    async billing_event_begin(eventId, token) {
      const r = await first(
        'select platform_api.billing_event_begin($1::text, $2::uuid) as claim',
        [eventId, token],
      );
      return (r as Row).claim as BillingEventClaim;
    },
    async billing_event_finish(eventId, token) {
      const r = await first('select platform_api.billing_event_finish($1::text, $2::uuid) as ok', [
        eventId,
        token,
      ]);
      return (r as Row).ok as boolean;
    },
    async billing_event_release(eventId, token) {
      const r = await first('select platform_api.billing_event_release($1::text, $2::uuid) as ok', [
        eventId,
        token,
      ]);
      return (r as Row).ok as boolean;
    },
    async billing_event_state(eventId, subscriptionId, eventAt) {
      const r = (await first(
        'select * from platform_api.billing_event_state($1::text, $2::text, $3::timestamptz)',
        [eventId, subscriptionId, iso(eventAt)],
      )) as Row;
      return {
        applied: r.applied as boolean,
        token: r.token as string,
        believed: r.believed as boolean,
        paidInvoiceId: r.paid_invoice_id as string | null,
      };
    },
    async billing_event_done(eventId, token, about) {
      const r = await first(
        `select platform_api.billing_event_done(
           $1::text, $2::uuid, $3::text, $4::timestamptz, $5::text) as ok`,
        [
          eventId,
          token,
          about?.subscriptionId ?? null,
          about?.eventAt ? iso(about.eventAt) : null,
          about?.paidInvoiceId ?? null,
        ],
      );
      return (r as Row).ok as boolean;
    },
    async billing_event_older(eventId, subscriptionId, eventAt) {
      const r = await first(
        'select platform_api.billing_event_older($1::text, $2::text, $3::timestamptz) as older',
        [eventId, subscriptionId, iso(eventAt)],
      );
      return (r as Row).older as boolean;
    },
    async billing_event_applied(eventId, { subscriptionId, eventAt, token, missing }) {
      const r = await first(
        `select platform_api.billing_event_applied(
           $1::text, $2::text, $3::timestamptz, $4::text, $5::text) as applied`,
        [eventId, subscriptionId, iso(eventAt), token, missing ? 'missing' : null],
      );
      return (r as Row).applied as BillingEventApplied;
    },
    async billing_event_failed(eventId, subscriptionId) {
      await rows('select platform_api.billing_event_failed($1::text, $2::text)', [
        eventId,
        subscriptionId,
      ]);
    },
    async billing_subscription_save(row, { planKey, token, asOf, beside }) {
      const r = await first(
        `select platform_api.billing_subscription_save(
           $1::text::jsonb, $2::text, $3::text, $4::timestamptz, $5::boolean) as saved`,
        [jsonText(row), planKey, token, asOf ? iso(asOf) : null, beside],
      );
      return (r as Row).saved as SubscriptionSaved;
    },
    async billing_clock_at(tenantId) {
      const r = await first('select platform_api.billing_clock_at($1::uuid) as at', [tenantId]);
      return (r as Row).at as Date | null;
    },
    async billing_clock_save(tenantId, since, seen, asOf, paid = null) {
      const r = await first(
        `select platform_api.billing_clock_save(
           $1::uuid, $2::timestamptz, $3::timestamptz, $4::timestamptz, $5::text) as saved`,
        [tenantId, since ? iso(since) : null, seen ? iso(seen) : null, iso(asOf), paid],
      );
      return (r as Row).saved as boolean;
    },
    async billing_invoice_paid(tenantId, subscriptionId, until) {
      const r = await first(
        'select platform_api.billing_invoice_paid($1::uuid, $2::text, $3::timestamptz) as noted',
        [tenantId, subscriptionId, iso(until)],
      );
      return (r as Row).noted as boolean;
    },
    async billing_unprovisioned(signupId, failed) {
      const r = await first(
        'select platform_api.billing_unprovisioned($1::uuid, $2::text, $3::text, $4::text) as written',
        [
          signupId,
          failed?.subscriptionId ?? null,
          failed?.invoiceId ?? null,
          failed?.reason ?? null,
        ],
      );
      return (r as Row).written as boolean;
    },
    async billing_unmatched_open({ sessionId, signupId, subscriptionId, invoiceId, reason }) {
      const r = await first(
        `select platform_api.billing_unmatched_open(
           $1::text, $2::uuid, $3::text, $4::text, $5::text) as opened`,
        [sessionId, signupId, subscriptionId, invoiceId, reason],
      );
      return (r as Row).opened as boolean;
    },
    async billing_current_subscriptions(tenantId) {
      const found = await rows(
        'select * from platform_api.billing_current_subscriptions($1::uuid)',
        [tenantId],
      );
      return found.map((r) => ({
        subscriptionId: r.subscription_id as string,
        customerId: (r.customer_id as string | null) ?? null,
      }));
    },
    async signup_checkout_session(signupId) {
      const r = (await first('select * from platform_api.signup_checkout_session($1::uuid)', [
        signupId,
      ])) as Row;
      return storedCheckoutOf(r);
    },
    async signup_checkout_store(signupId, version, sessionId, terms) {
      const r = await first(
        'select platform_api.signup_checkout_store($1::uuid, $2::int, $3::text, $4::text) as stored',
        [signupId, version, sessionId, terms],
      );
      return (r as Row).stored as boolean;
    },
    async billing_checkout_session(tenantId) {
      const r = (await first('select * from platform_api.billing_checkout_session($1::uuid)', [
        tenantId,
      ])) as Row;
      return storedCheckoutOf(r);
    },
    async billing_checkout_store(tenantId, version, sessionId, terms) {
      const r = await first(
        'select platform_api.billing_checkout_store($1::uuid, $2::int, $3::text, $4::text) as stored',
        [tenantId, version, sessionId, terms],
      );
      return (r as Row).stored as boolean;
    },
    async billing_duplicate_open(tenantId, subscriptionId, invoiceId) {
      const r = await first(
        'select * from platform_api.billing_duplicate_open($1::uuid, $2::text, $3::text)',
        [tenantId, subscriptionId, invoiceId],
      );
      return r
        ? {
            keptSubscriptionId: r.kept_subscription_id as string,
            state: r.trace_state as BillingDuplicate['state'],
            kind: r.trace_kind as BillingDuplicate['kind'],
          }
        : null;
    },
    async billing_duplicate_settle(subscriptionId, state) {
      const r = await first(
        'select platform_api.billing_duplicate_settle($1::text, $2::text) as settled',
        [subscriptionId, state],
      );
      return (r as Row).settled as boolean;
    },
    async billing_unattached_open(tenantId, subscriptionId, invoiceId, reason) {
      const r = await first(
        'select platform_api.billing_unattached_open($1::uuid, $2::text, $3::text, $4::text) as opened',
        [tenantId, subscriptionId, invoiceId, reason],
      );
      return (r as Row).opened as boolean;
    },
    async revenue_put(entries) {
      const batch = entries.map((e) => ({
        source: e.source,
        source_id: e.sourceId,
        line: e.line,
        invoice: e.invoice,
        subscription: e.subscription,
        amount_minor: e.amountMinor,
        currency: e.currency,
        paid_at: e.paidAt,
        period_from: e.periodFrom,
        period_to: e.periodTo,
      }));
      const r = (await first('select * from platform_api.revenue_put($1::text::jsonb)', [
        jsonText(batch),
      ])) as Row;
      return { added: r.added as number, unknown: r.unknown as number };
    },
    async revenue_of(userIds, tenantIds) {
      const result = await rows('select * from platform_api.revenue_of($1::uuid[], $2::uuid[])', [
        [...userIds],
        [...tenantIds],
      ]);
      return result.map((r): RevenueEntry => {
        const signedUpAt = r.signed_up_at as Date | null;
        return {
          source: r.source as RevenueEntry['source'],
          tenantId: r.tenant_id as string | null,
          userId: r.user_id as string | null,
          signedUpAt: signedUpAt === null ? null : iso(signedUpAt),
          // A bigint arrives as text; `revenue_put` lets in only what a number holds exactly.
          amountMinor: Number(r.amount_minor),
          currency: r.currency as string,
          paidAt: iso(r.paid_at as Date),
          periodFrom: iso(r.period_from as Date),
          periodTo: iso(r.period_to as Date),
        };
      });
    },
    async revenue_workspaces_of(userIds) {
      const result = await rows('select * from platform_api.revenue_workspaces_of($1::uuid[])', [
        [...userIds],
      ]);
      return result.map(
        (r): RevenueWorkspace => ({
          userId: r.user_id as string,
          signedUpAt: iso(r.signed_up_at as Date),
        }),
      );
    },
    async handoff_create(userId, tenantId) {
      const r = (await first('select * from platform_api.handoff_create($1::uuid, $2::uuid)', [
        userId,
        tenantId,
      ])) as Row;
      const ticket: HandoffTicket = {
        id: r.id as string,
        token: r.token as string,
        expiresAt: r.expires_at as Date,
      };
      return ticket;
    },
    async handoff_redeem(tokenHash) {
      const r = await first('select * from platform_api.handoff_redeem($1::text)', [tokenHash]);
      if (!r) return null;
      const handoff: Handoff = {
        id: r.id as string,
        kind: r.kind as Handoff['kind'],
        userId: r.user_id as string,
        tenantId: r.tenant_id as string,
        staffId: r.staff_id as string | null,
      };
      return handoff;
    },
    async handoff_staff(handoffId) {
      const r = await first('select * from platform_api.handoff_staff($1::uuid)', [handoffId]);
      if (!r) return null;
      const staff: HandoffStaff = {
        staffId: r.staff_id as string,
        staffName: r.staff_name as string | null,
      };
      return staff;
    },
    async handoff_staff_allowed(handoffId) {
      // The question waits for a staff change that is still running: it takes the lock of staff
      // changes in its shared form first, in a read committed transaction, and asks in the next
      // statement, whose snapshot then holds the ban or the role the change committed. Without
      // the wait, a change that deleted the staff member's support sessions just before the
      // redeem made its own would leave that session, as the old row still answers true.
      // Shared holders do not wait for each other. The wait has a limit (`staffChangeWaitMs`); a
      // question that could not be asked in time is answered `false`, so the redeem fails closed.
      // The limit is for the lock alone: the question runs with the connection's own setting.
      try {
        return await alone(async (ask) => {
          await ask(`set local lock_timeout = ${Math.trunc(staffChangeWaitMs())}`, []);
          await ask('select pg_advisory_xact_lock_shared($1::bigint)', [STAFF_CHANGE_LOCK_KEY]);
          await ask('set local lock_timeout to default', []);
          const [r] = await ask('select platform_api.handoff_staff_allowed($1::uuid) as allowed', [
            handoffId,
          ]);
          return r?.allowed === true;
        });
      } catch (error) {
        if ((error as { code?: unknown } | null)?.code === LOCK_NOT_AVAILABLE) return false;
        throw toPlatformError(error);
      }
    },
    async signin_session_touch(token) {
      const r = await first('select platform_api.signin_session_touch($1::text) as expires_at', [
        token,
      ]);
      return ((r as Row).expires_at as Date | null) ?? null;
    },
    async signin_session_add_passkey(token) {
      const r = await first('select platform_api.signin_session_add_passkey($1::text) as added', [
        token,
      ]);
      return (r as Row).added === true;
    },
    async signin_sessions_of_user(userId) {
      const result = await rows('select * from platform_api.signin_sessions_of_user($1::uuid)', [
        userId,
      ]);
      return result.map(
        (r): SigninSession => ({
          id: r.id as string,
          tenantId: r.tenant_id as string | null,
          host: r.host as string | null,
          userAgent: r.user_agent as string | null,
          createdAt: r.created_at as Date,
          authenticatedAt: r.authenticated_at as Date,
          updatedAt: r.updated_at as Date,
          expiresAt: r.expires_at as Date,
          methods: r.methods as string[],
        }),
      );
    },
    async signin_session_end_one(userId, sessionId) {
      const r = await first(
        'select platform_api.signin_session_end_one($1::uuid, $2::uuid) as ended',
        [userId, sessionId],
      );
      return (r as Row).ended === true;
    },
    async signin_sessions_end_others(userId, keepToken) {
      const r = await first(
        'select platform_api.signin_sessions_end_others($1::uuid, $2::text) as ended',
        [userId, keepToken],
      );
      return Number((r as Row).ended);
    },
    async signin_sessions_end_weak(userId, keepToken) {
      const r = await first(
        'select platform_api.signin_sessions_end_weak($1::uuid, $2::text) as ended',
        [userId, keepToken],
      );
      return Number((r as Row).ended);
    },
    async signin_sessions_end_in_tenant(userId, tenantId) {
      const r = await first(
        'select platform_api.signin_sessions_end_in_tenant($1::uuid, $2::uuid) as ended',
        [userId, tenantId],
      );
      return Number((r as Row).ended);
    },
    async signin_sessions_apply_policy(input) {
      const r = await first(
        `select platform_api.signin_sessions_apply_policy($1::uuid, ${textArray(2)}, $3::boolean,
           $4::int, $5::int, $6::int, $7::text, $8::boolean) as deleted`,
        [
          input.tenantId,
          jsonText(input.methods),
          input.secondFactor,
          input.idleSeconds,
          input.rememberIdleSeconds,
          input.absoluteSeconds,
          input.keepToken,
          input.dryRun,
        ],
      );
      return Number((r as Row).deleted);
    },
    async signin_sessions_end_method(tenantId, method) {
      const r = await first(
        'select platform_api.signin_sessions_end_method($1::uuid, $2::text) as ended',
        [tenantId, method],
      );
      return Number((r as Row).ended);
    },
    async signin_sessions_sso_required(input) {
      const r = await first(
        `select platform_api.signin_sessions_sso_required($1::uuid, ${textArray(2)}, $3::uuid,
           ${textArray(4)}, $5::boolean, $6::int, $7::int, $8::int, $9::text, $10::boolean) as ended`,
        [
          input.tenantId,
          jsonText(input.domains),
          input.exemptUserId,
          jsonText(input.methods),
          input.secondFactor,
          input.idleSeconds,
          input.rememberIdleSeconds,
          input.absoluteSeconds,
          input.keepToken,
          input.dryRun,
        ],
      );
      return Number((r as Row).ended);
    },
    async signin_handoff_from(handoffId, token) {
      const r = await first(
        'select platform_api.signin_handoff_from($1::uuid, $2::text) as linked',
        [handoffId, token],
      );
      return (r as Row).linked === true;
    },
    async signin_sign_out(token) {
      const r = await first('select platform_api.signin_sign_out($1::text) as ended', [token]);
      return Number((r as Row).ended);
    },
    async signin_browser_join(token, browserId) {
      const r = await first(
        'select platform_api.signin_browser_join($1::text, $2::uuid) as browser',
        [token, browserId],
      );
      return ((r as Row).browser as string | null) ?? null;
    },
    async signin_handoff_create(userId, tenantId, proof) {
      const r = (await first(
        `select * from platform_api.signin_handoff_create($1::uuid, $2::uuid, ${textArray(3)},
           $4::timestamptz, $5::boolean)`,
        [userId, tenantId, jsonText(proof.methods), iso(proof.authenticatedAt), proof.remember],
      )) as Row;
      const ticket: HandoffTicket = {
        id: r.id as string,
        token: r.token as string,
        expiresAt: r.expires_at as Date,
      };
      return ticket;
    },
    async signin_handoff_proof(handoffId) {
      const r = await first('select * from platform_api.signin_handoff_proof($1::uuid)', [
        handoffId,
      ]);
      if (!r) return null;
      const proof: HandoffProof = {
        methods: r.methods as string[] | null,
        authenticatedAt: r.authenticated_at as Date | null,
        remember: r.remember as boolean | null,
        expiresAt: r.expires_at as Date,
      };
      return proof;
    },
    async signin_invitation_open(tenantId, email) {
      const r = await first(
        'select platform_api.signin_invitation_open($1::uuid, $2::text) as open',
        [tenantId, email],
      );
      return (r as Row).open === true;
    },
    async signin_user_name_first(userId, was, name) {
      const r = await first(
        'select platform_api.signin_user_name_first($1::uuid, $2::text, $3::text) as named',
        [userId, was, name],
      );
      return (r as Row).named === true;
    },
    async branding_set(tenantId, branding) {
      await rows('select platform_api.branding_set($1::uuid, $2::text::jsonb)', [
        tenantId,
        jsonText(branding),
      ]);
    },
    async usage_add(batch: UsageItem[]) {
      await rows('select platform_api.usage_add($1::text::jsonb)', [jsonText(batch)]);
    },
    async usage_now(tenantId) {
      const found = await rows(
        `select metric, latest::text as latest, latest_day::text as latest_day,
                month_sum::text as month_sum
           from platform_api.usage_now($1::uuid)`,
        [tenantId],
      );
      return found.map((r) => ({
        metric: r.metric as string,
        latest: Number(r.latest),
        latestDay: r.latest_day as string,
        monthSum: Number(r.month_sum),
      }));
    },
    async api_key_usage_add(tenantId, keyId, hour, calls, errors, address) {
      await rows(
        `select platform_api.api_key_usage_add($1::uuid, $2::uuid, $3::timestamptz, $4::int,
           $5::int, $6::text)`,
        [tenantId, keyId, iso(hour), calls, errors, address],
      );
    },
    async api_key_usage_of(tenantId, from, to) {
      const found = await rows(
        'select * from platform_api.api_key_usage_of($1::uuid, $2::timestamptz, $3::timestamptz)',
        [tenantId, iso(from), iso(to)],
      );
      return found.map((r) => ({
        keyId: r.key_id as string,
        hour: r.hour as Date,
        calls: Number(r.calls),
        errors: Number(r.errors),
        addresses: r.addresses as string[],
      }));
    },
    async api_key_usage_prune(tenantId) {
      const r = await first('select platform_api.api_key_usage_prune($1::uuid) as deleted', [
        tenantId,
      ]);
      return Number((r as Row).deleted);
    },
    async funnel_track(signupId, tenantId, event: FunnelEvent) {
      const r = await first(
        'select platform_api.funnel_track($1::uuid, $2::uuid, $3::text) as recorded',
        [signupId, tenantId, event],
      );
      return (r as Row).recorded as boolean;
    },
    async sweep_tenants(after, limit) {
      const result = await rows('select * from platform_api.sweep_tenants($1::uuid, $2::int)', [
        after,
        limit,
      ]);
      return result.map((r) => Object.values(r)[0] as string);
    },
    async sweep_region_tenants(region, after, limit) {
      const result = await rows(
        'select * from platform_api.sweep_region_tenants($1::text, $2::uuid, $3::int)',
        [region, after, limit],
      );
      return result.map((r) => Object.values(r)[0] as string);
    },
    async database_tenants(databaseId, after, limit) {
      const result = await rows(
        'select * from platform_api.database_tenants($1::text, $2::uuid, $3::int)',
        [databaseId, after, limit],
      );
      return result.map((r) => Object.values(r)[0] as string);
    },
    async tenant_settles(tenantId) {
      const r = await first('select platform_api.tenant_settles($1::uuid) as settles', [tenantId]);
      return r?.settles === true;
    },
    async settling_tenants(databaseId, after, limit) {
      const result = await rows(
        'select * from platform_api.settling_tenants($1::text, $2::uuid, $3::int)',
        [databaseId, after, limit],
      );
      return result.map((r) => Object.values(r)[0] as string);
    },
    async job_cursor_get(name) {
      const r = await first('select platform_api.job_cursor_get($1::text) as cursor', [name]);
      return ((r as Row).cursor as string | null) ?? null;
    },
    async job_cursor_set(name, cursor) {
      await rows('select platform_api.job_cursor_set($1::text, $2::text)', [name, cursor]);
    },
    async domain_request(tenantId, hostname) {
      return changingHosts(async () => {
        try {
          const r = await first('select * from platform_api.domain_request($1::uuid, $2::text)', [
            tenantId,
            hostname,
          ]);
          return domainOf(r as Row);
        } catch (error) {
          // Two requests for one free name at once: the primary key refuses the second.
          if ((error as { code?: unknown } | null)?.code === '23505') {
            throw new PlatformApiError('HOSTNAME_TAKEN');
          }
          throw error;
        }
      });
    },
    async domain_activate(tenantId, hostname, remove = false) {
      return changingHosts(async () => {
        const result = await rows(
          'select * from platform_api.domain_activate($1::uuid, $2::text, $3::boolean)',
          [tenantId, hostname, remove],
        );
        return result.map(domainOf);
      });
    },
    async email_domain_add(tenantId, domain, provider) {
      try {
        const r = await first(
          'select * from platform_api.email_domain_add($1::uuid, $2::text, $3::text)',
          [tenantId, domain, provider],
        );
        return emailDomainOf(r as Row);
      } catch (error) {
        // Two tenants adding one free domain at once: the primary key refuses the second.
        if ((error as { code?: unknown } | null)?.code === '23505') {
          throw new PlatformApiError('DOMAIN_TAKEN');
        }
        throw error;
      }
    },
    async email_domain_set(tenantId, domain, patch) {
      const r = await first(
        'select * from platform_api.email_domain_set($1::uuid, $2::text, $3::text::jsonb)',
        [tenantId, domain, jsonText(emailDomainPatch(patch))],
      );
      return r ? emailDomainOf(r) : null;
    },
    async email_domain_remove(tenantId, domain) {
      const r = await first(
        'select platform_api.email_domain_remove($1::uuid, $2::text) as removed',
        [tenantId, domain],
      );
      return (r as Row).removed as boolean;
    },
    async email_domains_of(tenantId) {
      const result = await rows('select * from platform_api.email_domains_of($1::uuid)', [
        tenantId,
      ]);
      return result.map(emailDomainOf);
    },
    async email_domains_due(tenantId) {
      const result = await rows('select * from platform_api.email_domains_due($1::uuid)', [
        tenantId,
      ]);
      return result.map(emailDomainOf);
    },
    async email_send_note(tenantId, messageId, providerId) {
      await rows('select platform_api.email_send_note($1::uuid, $2::uuid, $3::text)', [
        tenantId,
        messageId,
        providerId,
      ]);
    },
    async inbox_route_claim(tenantId, kind, externalId, channelId) {
      await rows('select platform_api.inbox_route_claim($1::uuid, $2::text, $3::text, $4::uuid)', [
        tenantId,
        kind,
        externalId,
        channelId,
      ]);
    },
    async inbox_route_release(tenantId, kind, externalId) {
      const r = await first(
        'select platform_api.inbox_route_release($1::uuid, $2::text, $3::text) as released',
        [tenantId, kind, externalId],
      );
      return (r as Row).released as boolean;
    },
    async inbox_route_release_channel(tenantId, kind, externalId, channelId) {
      const r = await first(
        'select platform_api.inbox_route_release_channel($1::uuid, $2::text, $3::text, $4::uuid) as released',
        [tenantId, kind, externalId, channelId],
      );
      return (r as Row).released as boolean;
    },
    async inbox_route_find(kind, externalId) {
      const r = await first('select * from platform_api.inbox_route_find($1::text, $2::text)', [
        kind,
        externalId,
      ]);
      if (!r) return null;
      return { tenantId: r.tenant_id as string, channelId: r.channel_id as string };
    },
    async inbox_routes_of(tenantId) {
      const result = await rows('select * from platform_api.inbox_routes_of($1::uuid)', [tenantId]);
      return result.map((r) => ({
        kind: r.kind as string,
        externalId: r.external_id as string,
        channelId: r.channel_id as string,
        createdAt: r.created_at as Date,
      }));
    },
    async record_type_move_report(tenantId, items) {
      await rows('select platform_api.record_type_move_report($1::uuid, $2::text::jsonb)', [
        tenantId,
        jsonText(items.map(moveReportJson)),
      ]);
    },
    async record_type_moves_for(tenantId) {
      const r = (await first('select platform_api.record_type_moves_for($1::uuid) as moves', [
        tenantId,
      ])) as Row;
      const moves = r.moves as {
        settings: {
          autoSwitch: boolean;
          quietFrom: number;
          quietTo: number;
          maxTablesPerDatabase: number;
        };
        tablesInDatabase: number;
        items: Record<string, string | null>[];
      };
      return {
        settings: { ...moves.settings },
        tablesInDatabase: Number(moves.tablesInDatabase),
        items: moves.items.map(
          (i): RecordTypeMoveRequests => ({
            typeId: i.typeId as string,
            requestedAt: timeOf(i.requestedAt),
            confirmedAt: timeOf(i.confirmedAt),
            cancelRequestedAt: timeOf(i.cancelRequestedAt),
            retryRequestedAt: timeOf(i.retryRequestedAt),
          }),
        ),
      };
    },
    async script_run_target(tenantId, scriptId, key) {
      const r = await first(
        'select * from platform_api.script_run_target($1::uuid, $2::uuid, $3::text)',
        [tenantId, scriptId, key],
      );
      if (!r) return null;
      return {
        scriptId: r.script_id as string,
        key: r.key as string,
        name: r.name as string,
        versionId: (r.version_id as string | null) ?? null,
        number: (r.number as number | null) ?? null,
        deployedAs: (r.deployed_as as string | null) ?? null,
        roleId: (r.role_id as string | null) ?? null,
        roleKey: (r.role_key as string | null) ?? null,
        roleHash: (r.role_hash as string | null) ?? null,
        connections: (r.connections as ScriptConnection[] | null) ?? null,
        limits: (r.limits as JsonObject | null) ?? null,
        killed: r.killed as boolean,
        blocked: r.blocked as boolean,
      };
    },
    async scripts_of_tenant(tenantId) {
      const result = await rows('select * from platform_api.scripts_of_tenant($1::uuid)', [
        tenantId,
      ]);
      return result.map((r) => ({
        key: r.key as string,
        name: r.name as string,
        purpose: r.purpose as string,
        roleKey: (r.role_key as string | null) ?? null,
        hosts: (r.hosts as string[] | null) ?? [],
        number: (r.number as number | null) ?? null,
        approval: (r.approval as TenantScript['approval']) ?? null,
        activatedAt: (r.activated_at as Date | null) ?? null,
        killed: r.killed as boolean,
        blocked: r.blocked as boolean,
      }));
    },
    async oauth_state_put(stateHash, tenantId, connectionId, box) {
      await rows(
        'select platform_api.oauth_state_put($1::text, $2::uuid, $3::uuid, $4::text::jsonb)',
        [stateHash, tenantId, connectionId, jsonText(box)],
      );
    },
    async oauth_state_peek(stateHash) {
      const r = await first('select * from platform_api.oauth_state_peek($1::text)', [stateHash]);
      return r ? oauthStateOf(r) : null;
    },
    async oauth_state_take(stateHash) {
      const r = await first('select * from platform_api.oauth_state_take($1::text)', [stateHash]);
      return r ? oauthStateOf(r) : null;
    },
    async module_setting_presets_of(preset) {
      const result = await rows('select * from platform_api.module_setting_presets_of($1::text)', [
        preset,
      ]);
      return result.map((r) => ({
        module: r.module as string,
        key: r.key as string,
        value: r.value as Json,
      }));
    },
    async module_setting_preset_name(tenantId) {
      const r = await first('select platform_api.module_setting_preset_name($1::uuid) as preset', [
        tenantId,
      ]);
      return ((r as Row).preset as string | null) ?? null;
    },
    async ads_fee_of(planKey) {
      const r = await first('select platform_api.ads_fee_of($1::text) as fee_bp', [planKey]);
      return ((r as Row).fee_bp as number | null) ?? null;
    },
    async knowledge_playbook_published(segment) {
      const r = await first(
        'select version, document from platform_api.knowledge_playbook_published($1::text)',
        [segment],
      );
      return r ? { version: Number(r.version), document: r.document as Json } : null;
    },
    async schedule_route_claim(tenantId, kind, externalId, connectionId) {
      await rows(
        'select platform_api.schedule_route_claim($1::uuid, $2::text, $3::text, $4::uuid)',
        [tenantId, kind, externalId, connectionId],
      );
    },
    async schedule_route_release(tenantId, kind, externalId) {
      const r = await first(
        'select platform_api.schedule_route_release($1::uuid, $2::text, $3::text) as released',
        [tenantId, kind, externalId],
      );
      return (r as Row).released as boolean;
    },
    async schedule_route_find(kind, externalId) {
      const r = await first('select * from platform_api.schedule_route_find($1::text, $2::text)', [
        kind,
        externalId,
      ]);
      if (!r) return null;
      return { tenantId: r.tenant_id as string, connectionId: r.connection_id as string };
    },
    async experiment_policy(kind) {
      const result = await rows('select * from platform_api.experiment_policy($1::text)', [kind]);
      return result.map((r) => ({
        kind: r.kind as string,
        mode: r.mode as ExperimentPolicyRow['mode'],
        limits: r.limits as JsonObject,
        limitsRev: r.limits_rev as number,
        confirmed: r.confirmed as boolean,
        rev: r.rev as number,
      }));
    },
    async experiment_touch_counts(tenantId, testId, since) {
      const result = await rows(
        'select * from platform_api.experiment_touch_counts($1::uuid, $2::uuid, $3::date)',
        [tenantId, testId, since],
      );
      return result.map((r) => ({
        version: r.version as string,
        code: r.code as string,
        refused: Number(r.refused),
      }));
    },
    async experiment_touch(kind, testId, version, code, never, tenantId) {
      const r = await first(
        `select platform_api.experiment_touch(
           $1::text, $2::uuid, $3::text, $4::text, $5::bool, $6::uuid) as effect`,
        [kind, testId, version, code, never, tenantId],
      );
      return (r as Row).effect as ExperimentTouchEffect;
    },
    async payment_account_get(tenantId) {
      const r = await first('select * from platform_api.payment_account_get($1::uuid)', [tenantId]);
      if (!r) return null;
      return {
        ...paymentAccountOf(r),
        accounts: r.accounts as number,
        askedAt: r.asked_at as Date,
      };
    },
    async payment_account_find(accountId) {
      const r = await first('select * from platform_api.payment_account_find($1::text)', [
        accountId,
      ]);
      if (!r) return null;
      return {
        tenantId: r.tenant_id as string,
        state: r.state as PaymentAccountRow['state'],
        updatedAt: r.updated_at as Date,
      };
    },
    async payment_account_put(tenantId, provider, accountId) {
      const r = await first(
        'select * from platform_api.payment_account_put($1::uuid, $2::text, $3::text)',
        [tenantId, provider, accountId],
      );
      return paymentAccountOf(r as Row);
    },
    async payment_account_set(tenantId, accountId, state, askedAt) {
      const r = await first(
        `select platform_api.payment_account_set($1::uuid, $2::text, $3::text, $4::timestamptz)
           as stored`,
        [tenantId, accountId, state, askedAt],
      );
      return (r as Row).stored as boolean;
    },
    async automation_state(key, tenantId) {
      const r = await first('select platform_api.automation_state($1::text, $2::uuid) as state', [
        key,
        tenantId,
      ]);
      return ((r as Row).state as AutomationStateRow | null) ?? null;
    },
    async automation_content(key, number) {
      const r = await first(
        'select format, content, sha256 from platform_api.automation_content($1::text, $2::int)',
        [key, number],
      );
      if (!r) return null;
      return {
        format: r.format as number,
        content: r.content as JsonObject,
        sha256: r.sha256 as string,
      };
    },
    async automation_totals_put(tenantId, key, number, trialId, stage, day, seq, totals) {
      const r = await first(
        `select platform_api.automation_totals_put($1::uuid, $2::text, $3::int, $4::uuid, $5::int,
                                                   $6::text::date, $7::bigint, $8::text::jsonb)
             as written`,
        [tenantId, key, number, trialId, stage, day, seq, jsonText(totals)],
      );
      return (r as Row).written as boolean;
    },
    async databases_list() {
      const result = await rows(
        'select * from platform_api.databases_list()',
        [],
        REGISTRY_LIMIT_MS,
      );
      return result.map((r) => ({
        id: r.id as string,
        kind: r.kind as DatabaseEntry['kind'],
        host: r.host as DatabaseEntry['host'],
        region: r.region as string,
        state: r.state as DatabaseEntry['state'],
        acceptsNew: r.accepts_new as boolean,
        touchedAt: r.touched_at as Date | null,
      }));
    },
    async database_region(databaseId) {
      const r = await first(
        'select platform_api.database_region($1::text) as region',
        [databaseId],
        REGISTRY_LIMIT_MS,
      );
      return (r?.region as string | null | undefined) ?? null;
    },
    async database_endpoint(databaseId) {
      const r = await first(
        'select platform_api.database_endpoint($1::text) as sealed',
        [databaseId],
        REGISTRY_LIMIT_MS,
      );
      return (r?.sealed as string | null | undefined) ?? null;
    },
    async database_touch(databaseId) {
      await rows('select platform_api.database_touch($1::text)', [databaseId], TOUCH_LIMIT_MS);
    },
    async dispatch_endpoint(databaseId) {
      const r = await first(
        'select platform_api.dispatch_endpoint($1::text) as sealed',
        [databaseId],
        REGISTRY_LIMIT_MS,
      );
      return (r?.sealed as string | null | undefined) ?? null;
    },
    async experiments_open() {
      return (await rows('select * from platform_api.experiments_open()')).map(experimentOf);
    },
    async experiment_unit_note(testId, unit, before, version, stage, share, userId) {
      const r = await first(
        `select * from platform_api.experiment_unit_note(
           $1::uuid, $2::text, $3::text, $4::text, $5::int, $6::int, $7::uuid)`,
        [testId, unit, before, version, stage, share, userId],
      );
      if (!r) return null;
      return {
        version: r.version as ExperimentUnitRow['version'],
        stage: r.stage as number,
        share: r.share as number,
        counted: r.counted as boolean,
        seenAt: iso(r.seen_at as Date),
        added: r.added as boolean,
      };
    },
    async experiment_index_put(tenantId, testId, kind, state, outcome, rev) {
      const r = await first(
        `select platform_api.experiment_index_put(
           $1::uuid, $2::uuid, $3::text, $4::text, $5::text, $6::int) as written`,
        [tenantId, testId, kind, state, outcome, rev],
      );
      return (r as Row).written as boolean;
    },
    async experiment_off(kind, tenantId) {
      const r = await first('select platform_api.experiment_off($1::text, $2::uuid) as off', [
        kind,
        tenantId,
      ]);
      return (r as Row).off as boolean;
    },
    async ads_pace_take(take) {
      const r = await first(
        `select platform_api.ads_pace_take(
           $1::text, $2::text, $3::int, $4::int, $5::uuid, $6::int, $7::int) as wait`,
        [
          take.platform,
          take.bucket,
          take.windowSeconds,
          take.max,
          take.tenant?.id ?? null,
          take.tenant?.max ?? null,
          take.cost,
        ],
      );
      return (r as Row).wait as number;
    },
    async ads_hold_get(platform, account, platformAccount = '*') {
      const r = (await first(
        'select * from platform_api.ads_hold_get($1::text, $2::text, $3::text)',
        [platform, account, platformAccount],
      )) as Row;
      return {
        normalMs: r.normal_ms as number,
        safetyMs: r.safety_ms as number,
        streak: r.streak as number,
        platformStreak: r.platform_streak as number,
      };
    },
    async ads_hold_put(platform, account, retryAfterMs) {
      // The function holds a day at most; cut here too, so that no wait is too long for an int.
      await rows('select platform_api.ads_hold_put($1::text, $2::text, $3::int)', [
        platform,
        account,
        retryAfterMs === null ? null : Math.ceil(Math.min(Math.max(retryAfterMs, 0), 86_400_000)),
      ]);
    },
    async ads_hold_clear(platform, account) {
      await rows('select platform_api.ads_hold_clear($1::text, $2::text)', [platform, account]);
    },
    async ads_alarm_note(
      platform: AdsPlatformKey | 'stripe',
      tenantId: string | null,
      code: AdsAlarmCode | AdsFundsAlarmCode,
    ) {
      await rows('select platform_api.ads_alarm_note($1::text, $2::uuid, $3::text)', [
        platform,
        tenantId,
        code,
      ]);
    },
    async oauth_client_refusal_note(connector, code) {
      await rows('select platform_api.oauth_client_refusal_note($1::text, $2::text)', [
        connector,
        code,
      ]);
    },
    async oauth_refresh_outcome_note(connector, outcome) {
      await rows('select platform_api.oauth_refresh_outcome_note($1::text, $2::text)', [
        connector,
        outcome,
      ]);
    },
    async oauth_refreshed_at(connector) {
      const r = await first('select platform_api.oauth_refreshed_at($1::text) as at', [connector]);
      return r?.at ? new Date(r.at as Date | string) : null;
    },
    async ads_manager_get(platform) {
      const r = await first('select * from platform_api.ads_manager_get($1::text)', [platform]);
      if (!r) return null;
      return {
        platform: r.platform as AdsManager['platform'],
        externalId: r.external_id as string,
        billingId: r.billing_id as string | null,
        box: r.box as AdsManager['box'],
        inbox: r.inbox as string | null,
        expiresAt: r.expires_at as Date | null,
        leaseUntil: r.lease_until as Date | null,
        state: r.state as AdsManager['state'],
        lastError: r.last_error as AdsManager['lastError'],
        setAt: r.set_at as Date | null,
        verifiedAt: r.verified_at as Date | null,
        checkRequestedAt: r.check_requested_at as Date | null,
      };
    },
    async ads_manager_lease(platform, leaseId, seconds) {
      const r = await first(
        'select platform_api.ads_manager_lease($1::text, $2::uuid, $3::int) as until',
        [platform, leaseId, seconds],
      );
      return (r as Row).until as Date | null;
    },
    async ads_manager_store(store) {
      const r = await first(
        `select platform_api.ads_manager_store(
           $1::text, $2::uuid, $3::text::jsonb, $4::timestamptz, $5::text, $6::text, $7::boolean
         ) as wrote`,
        [
          store.platform,
          store.leaseId,
          store.box === null ? null : jsonText(store.box),
          store.expiresAt && iso(store.expiresAt),
          store.state,
          store.lastError,
          store.verified,
        ],
      );
      return (r as Row).wrote as boolean;
    },
    async ads_manager_release(platform, leaseId) {
      const r = await first(
        'select platform_api.ads_manager_release($1::text, $2::uuid) as ended',
        [platform, leaseId],
      );
      return (r as Row).ended as boolean;
    },
    async ads_manager_verified(platform) {
      const r = await first('select platform_api.ads_manager_verified($1::text) as wrote', [
        platform,
      ]);
      return (r as Row).wrote as boolean;
    },
    async door_count(key, seconds, limitMs) {
      const [r] = await rows(
        'select d.count, d.expires_at from platform_api.door_count($1::text, $2::int) d',
        [key, seconds],
        limitMs,
        true,
      );
      return r ? { count: r.count as number, expiresAt: r.expires_at as Date } : null;
    },
    async door_count_all(counters, limitMs) {
      const counted = await rows(
        'select d.count, d.expires_at from platform_api.door_count_all($1::text::jsonb) d order by d.place',
        [jsonText(counters.map(({ key, seconds, max }) => [key, seconds, max]))],
        limitMs,
        true,
      );
      return counted.map((r) => ({ count: r.count as number, expiresAt: r.expires_at as Date }));
    },
    async door_use(ticketId, until, limitMs) {
      const [r] = await rows(
        'select platform_api.door_use($1::uuid, $2::timestamptz) as first',
        [ticketId, iso(until)],
        limitMs,
        true,
      );
      return (r as Row).first as boolean;
    },
    async door_clean(limit) {
      const r = await first('select platform_api.door_clean($1::int) as deleted', [limit]);
      return (r as Row).deleted as number;
    },
    async email_send_find(providerId) {
      const r = await first('select * from platform_api.email_send_find($1::text)', [providerId]);
      if (!r) return null;
      return { tenantId: r.tenant_id as string, messageId: r.message_id as string };
    },
    async email_tenant_info(tenantId) {
      const r = (await first('select * from platform_api.email_tenant_info($1::uuid)', [
        tenantId,
      ])) as Row;
      return {
        name: r.name as string,
        subdomain: r.subdomain as string,
        pausedAt: r.paused_at as Date | null,
        pausedReason: r.paused_reason as EmailPauseReason | null,
        resumedAt: (r.resumed_at as Date | null) ?? null,
      };
    },
    async email_tenant_pause(tenantId, reason) {
      const r = await first(
        'select platform_api.email_tenant_pause($1::uuid, $2::text) as paused',
        [tenantId, reason],
      );
      return (r as Row).paused as boolean;
    },
    async domain_check_record(tenantId, hostname, ok) {
      return changingHosts(async () => {
        const r = await first(
          'select platform_api.domain_check_record($1::uuid, $2::text, $3::boolean) as failing_since',
          [tenantId, hostname, ok],
        );
        return ((r as Row).failing_since as Date | null) ?? null;
      });
    },
    async domain_deactivate(tenantId, hostname) {
      return changingHosts(async () => {
        const r = await first(
          'select platform_api.domain_deactivate($1::uuid, $2::text) as ended',
          [tenantId, hostname],
        );
        return Number((r as Row).ended);
      });
    },
    async domain_due(tenantId) {
      const result = await rows('select * from platform_api.domain_due($1::uuid)', [tenantId]);
      return result.map(dueDomainOf);
    },
    async domain_list(tenantId) {
      const result = await rows('select * from platform_api.domain_list($1::uuid)', [tenantId]);
      return result.map(listedDomainOf);
    },
    async portal_domain_resolve(hostname) {
      const r = await first('select * from platform_api.portal_domain_resolve($1::text)', [
        hostname,
      ]);
      return r ? tenantRefOf(r) : null;
    },
    async portal_domain_request(tenantId, hostname) {
      try {
        const result = await rows(
          'select * from platform_api.portal_domain_request($1::uuid, $2::text)',
          [tenantId, hostname],
        );
        return result.map(listedDomainOf);
      } catch (error) {
        // The primary key refuses a second row for one name, should the lock ever be bypassed.
        if ((error as { code?: unknown } | null)?.code === '23505') {
          throw new PlatformApiError('HOSTNAME_TAKEN');
        }
        throw error;
      }
    },
    async portal_domain_activate(tenantId, hostname) {
      const result = await rows(
        'select * from platform_api.portal_domain_activate($1::uuid, $2::text)',
        [tenantId, hostname],
      );
      return result.map(listedDomainOf);
    },
    async portal_domain_check_record(tenantId, hostname, ok) {
      const r = await first(
        'select platform_api.portal_domain_check_record($1::uuid, $2::text, $3::boolean) as failing_since',
        [tenantId, hostname, ok],
      );
      return ((r as Row).failing_since as Date | null) ?? null;
    },
    async portal_domain_deactivate(tenantId, hostname) {
      await rows('select platform_api.portal_domain_deactivate($1::uuid, $2::text)', [
        tenantId,
        hostname,
      ]);
    },
    async hostname_hold(tenantId, nameHash, asOf) {
      const r = await first(
        'select platform_api.hostname_hold($1::uuid, $2::text, $3::timestamptz) as held',
        [tenantId, nameHash, asOf?.toISOString() ?? null],
      );
      return (r as Row).held === true;
    },
    async hostname_held_by_other(tenantId, nameHash) {
      const r = await first(
        'select platform_api.hostname_held_by_other($1::uuid, $2::text) as held',
        [tenantId, nameHash],
      );
      return (r as Row).held === true;
    },
    async hosting_call_begin(tenantId, hostname, call, seconds) {
      const r = await first(
        'select platform_api.hosting_call_begin($1::uuid, $2::text, $3::uuid, $4::integer) as noted',
        [tenantId, hostname, call, seconds],
      );
      return (r as Row).noted === true;
    },
    async hosting_call_end(tenantId, call) {
      await rows('select platform_api.hosting_call_end($1::uuid, $2::uuid)', [tenantId, call]);
    },
    async hostnames_leaving(region, limit) {
      const found = await rows(
        'select * from platform_api.hostnames_leaving($1::text, $2::integer)',
        [region, limit],
      );
      return (found as Row[]).map((r) => ({
        tenantId: String(r.tenant_id),
        kind: r.kind as LeavingHostname['kind'],
        hostname: String(r.hostname),
        status: r.status as LeavingHostname['status'],
        requestedAt: new Date(r.requested_at as string | Date),
      }));
    },
    async hostname_release_begin({ tenantId, kind, hostname }, lease, seconds) {
      const r = await first(
        'select platform_api.hostname_release_begin($1::uuid, $2::text, $3::text, $4::uuid, $5::integer) as leased',
        [tenantId, kind, hostname, lease, seconds],
      );
      return (r as Row).leased === true;
    },
    async hostname_release_end({ tenantId, kind, hostname }, lease) {
      const r = await first(
        'select platform_api.hostname_release_end($1::uuid, $2::text, $3::text, $4::uuid) as ended',
        [tenantId, kind, hostname, lease],
      );
      return (r as Row).ended === true;
    },
    async hostnames_connected(region, after, limit) {
      const found = await rows(
        'select * from platform_api.hostnames_connected($1::text, $2::uuid, $3::integer)',
        [region, after, limit],
      );
      return (found as Row[]).map((r) => ({
        tenantId: String(r.tenant_id),
        hostname: String(r.hostname),
      }));
    },
    async portal_domain_due(tenantId) {
      const result = await rows('select * from platform_api.portal_domain_due($1::uuid)', [
        tenantId,
      ]);
      return result.map(dueDomainOf);
    },
    async site_domain_list(tenantId) {
      const result = await rows('select * from platform_api.site_domain_list($1::uuid)', [
        tenantId,
      ]);
      return result.map(siteDomainOf);
    },
    async site_domain_request(tenantId, siteId, hostname, kind) {
      return changingHosts(async () => {
        try {
          const result = await rows(
            'select * from platform_api.site_domain_request($1::uuid, $2::uuid, $3::text, $4::text)',
            [tenantId, siteId, hostname, kind],
          );
          return result.map(siteDomainOf);
        } catch (error) {
          // The keys refuse a second row for one name, and a second free address of one site,
          // should the locks ever be bypassed.
          const { code, constraint_name: key } = (error ?? {}) as Record<string, unknown>;
          if (code === '23505') {
            throw new PlatformApiError(
              key === 'site_domains_subdomain_key' ? 'TOO_MANY_DOMAINS' : 'HOSTNAME_TAKEN',
            );
          }
          throw error;
        }
      });
    },
    async site_domain_activate(tenantId, hostname) {
      return changingHosts(async () => {
        const result = await rows(
          'select * from platform_api.site_domain_activate($1::uuid, $2::text)',
          [tenantId, hostname],
        );
        return result.map(siteDomainOf);
      });
    },
    async site_domain_check_record(tenantId, hostname, ok) {
      const r = await first(
        'select platform_api.site_domain_check_record($1::uuid, $2::text, $3::boolean) as failing_since',
        [tenantId, hostname, ok],
      );
      return ((r as Row).failing_since as Date | null) ?? null;
    },
    async site_domain_deactivate(tenantId, hostname) {
      await changingHosts(() =>
        rows('select platform_api.site_domain_deactivate($1::uuid, $2::text)', [
          tenantId,
          hostname,
        ]),
      );
    },
    async site_domain_give_main(tenantId, siteId, domain, on) {
      return changingHosts(async () => {
        try {
          const r = await first(
            'select platform_api.site_domain_give_main($1::uuid, $2::uuid, $3::text, $4::boolean) as changed',
            [tenantId, siteId, domain, on],
          );
          return r?.changed === true;
        } catch (error) {
          // The key refuses a second row for one name, should the locks ever be bypassed.
          if ((error as { code?: unknown } | null)?.code === '23505') {
            throw new PlatformApiError('HOSTNAME_TAKEN');
          }
          throw error;
        }
      });
    },
    async site_domain_due(tenantId) {
      const result = await rows('select * from platform_api.site_domain_due($1::uuid)', [tenantId]);
      return result.map(dueDomainOf);
    },
    async site_host(hostname) {
      const r = await first('select * from platform_api.site_host($1::text)', [hostname]);
      return r ? siteHostOf(r) : null;
    },
    async site_switch() {
      const r = await first('select * from platform_api.site_switch()', []);
      // Off as well when nothing is answered: no website is served on a doubt.
      return {
        on: r?.is_on === true,
        changedAt: (r?.changed_at as Date | undefined) ?? new Date(0),
      };
    },
    async site_state_put(tenantId, siteId, reading) {
      const { status, stoppedCode, flagged, liveAt, readAt } = reading;
      const r = await first(
        `select platform_api.site_state_put(
           $1::uuid, $2::uuid, $3::text, $4::text, $5::boolean, $6::timestamptz, $7::text::timestamptz
         ) as written`,
        [tenantId, siteId, status, stoppedCode, flagged, liveAt && iso(liveAt), readAt],
      );
      return (r as Row).written as boolean;
    },
    async site_states_of(tenantId) {
      const result = await rows(
        `select s.site_id, s.status, s.stopped_code, s.flagged, s.live_at, s.changed_at, s.read_at,
                s.looked_on::text as looked_on, s.look_after, s.look_failed
           from platform_api.site_states_of($1::uuid) s`,
        [tenantId],
      );
      return result.map(siteStateOf);
    },
    async site_look_note(tenantId, siteId, day, after, failed) {
      const r = await first(
        `select platform_api.site_look_note(
           $1::uuid, $2::uuid, $3::text::date, $4::uuid, $5::int) as noted`,
        [tenantId, siteId, day, after, failed],
      );
      return (r as Row).noted as boolean;
    },
    async site_measures_add(measures, limitMs) {
      const [r] = await rows(
        'select platform_api.site_measures_add($1::text::jsonb) as added',
        [jsonText(measures)],
        limitMs,
      );
      return (r as Row).added as number;
    },
    async site_report_put(tenantId, siteId, report) {
      const { id, commandId, versionId, page, reason, text, email, suspect, newSender } = report;
      const r = await first(
        `select platform_api.site_report_put(
           $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::boolean, $7::text, $8::text,
           $9::text, $10::text, $11::boolean, $12::boolean) as added`,
        [
          id,
          commandId,
          tenantId,
          siteId,
          versionId,
          report.private,
          page,
          reason,
          text,
          email,
          suspect,
          newSender,
        ],
      );
      return (r as Row).added as boolean;
    },
    async fx_rates_put(provider, batch: FxRateItem[]) {
      const r = await first(
        'select platform_api.fx_rates_put($1::text, $2::text::jsonb) as added',
        [provider, jsonText(batch)],
      );
      return Number((r as Row).added);
    },
    async fx_rates_on(provider, day): Promise<FxRateRow[]> {
      // The day as text, so it never becomes a JavaScript Date; rates stay strings end to end.
      const result = await rows(
        `select f.day::text as day, f.base, f.currency, f.rate
           from platform_api.fx_rates_on($1::text, $2::date) f`,
        [provider, day],
      );
      return result.map((r) => ({
        day: r.day as string,
        base: r.base as string,
        currency: r.currency as string,
        rate: r.rate as string,
      }));
    },
    async design_default() {
      const r = await first('select platform_api.design_default() as pack');
      return String((r as Row).pack);
    },
    async finder_catalogue_active() {
      const r = await first('select platform_api.finder_catalogue_active() as release');
      return (r as Row).release as string | null;
    },
    async finder_catalogue_in_use() {
      const r = await first('select platform_api.finder_catalogue_in_use() as in_use');
      return (r as Row).in_use as { release: string; index: Record<string, string> } | null;
    },
    async finder_removed(ids) {
      const r = await first('select platform_api.finder_removed($1::text[]) as removed', [ids]);
      return (r as Row).removed as string[];
    },
    async assistant_mode() {
      // Cancelled when it takes too long: a stop that hangs must not keep the pool's connections.
      const text = 'select platform_api.assistant_mode() as mode';
      const [r] = await rows(text, [], ASSISTANT_MODE_LIMIT_MS);
      return String((r as Row).mode);
    },
    async intake_profile_offer(tenantId, offerId, offeredBy, signatures, body, unfamiliar) {
      await rows(
        `select platform_api.intake_profile_offer($1::uuid, $2::uuid, $3::uuid, ${textArray(4)},
                                                  $5::text::jsonb, ${textArray(6)})`,
        [tenantId, offerId, offeredBy, jsonText(signatures), jsonText(body), jsonText(unfamiliar)],
      );
    },
    async intake_profile_offers_of(tenantId) {
      const result = await rows('select * from platform_api.intake_profile_offers_of($1::uuid)', [
        tenantId,
      ]);
      return result.map((r) => ({
        id: r.id as string,
        state: r.state as IntakeProfileOffer['state'],
        offeredBy: r.offered_by as string,
        offeredAt: r.offered_at as Date,
        reviewedAt: r.reviewed_at as Date | null,
        reason: r.reason as IntakeProfileOffer['reason'],
        profileName: r.profile_name as string | null,
        body: r.body as Json | null,
      }));
    },
    async intake_profile_withdraw(tenantId, offerId) {
      await rows('select platform_api.intake_profile_withdraw($1::uuid, $2::uuid)', [
        tenantId,
        offerId,
      ]);
    },
    async intake_profiles_by_signature(signatures) {
      const result = await rows(
        `select * from platform_api.intake_profiles_by_signature(${textArray(1)})`,
        [jsonText(signatures)],
      );
      return result.map((r) => ({
        id: r.id as string,
        name: r.name as string,
        version: r.version as number,
        signatures: r.signatures as string[],
        body: r.body as Json,
      }));
    },
    async personal_switch() {
      // Cancelled when it takes too long: a stop that hangs must not keep the pool's connections.
      const text = 'select layout, fields, pages, share from platform_api.personal_switch()';
      const [r] = await rows(text, [], PERSONAL_SWITCH_LIMIT_MS);
      const { layout, fields, pages, share } = r as Row;
      return {
        layout: layout === true,
        fields: fields === true,
        pages: pages === true,
        share: share === true,
      };
    },
  };
}

// ---------- sign-in tables (schemas `auth` and `staff`) ----------

/** SQL on the sign-in tables, with transactions; see `authDb`. */
export interface AuthDb extends SqlRunner {
  /** Runs `fn` in one transaction on one connection; a throw rolls it back. */
  transaction<T>(fn: (tx: SqlRunner) => Promise<T>): Promise<T>;
}

function sqlRunner(run: RunStatement): SqlRunner {
  return {
    async query<R extends Row = Row>(text: string, params: readonly unknown[] = []) {
      // Never the simple protocol: one text is one statement.
      const rows = await run(text, params, { simple: false });
      return rows.map((row) => ({ ...row })) as unknown as R[];
    },
  };
}

const statementsOn =
  (sql: Sql | postgres.TransactionSql): RunStatement =>
  (text, params = [], options) =>
    sql.unsafe(text, params as never[], options);

/**
 * The platform connection of the process role (or `role`) for the adapters of the sign-in
 * library only: packages/server/src/auth and packages/server-admin/src/auth. `pnpm check`
 * (auth-imports) keeps SQL that names `auth.` or `staff.` tables out of every other folder, and
 * the client role holds only the verbs of docs/contracts/tenancy.md §1.3 there.
 */
export function authDb(role?: DbRole, env?: Env): AuthDb {
  if (role !== undefined) assertNotDispatch(role, 'authDb');
  const pick = (): { pool: Sql; limitMs: number | undefined } => {
    const as = role ?? currentDbRole();
    return { pool: poolOf(as, env), limitMs: platformLimitMs(as) };
  };
  return {
    query: (text, params) => {
      const { pool, limitMs } = pick();
      return dbLimits() === null
        ? sqlRunner(statementsOn(pool)).query(text, params)
        : onOneConnection(pool, limitMs, (run) => sqlRunner(run).query(text, params));
    },
    async transaction<T>(fn: (tx: SqlRunner) => Promise<T>): Promise<T> {
      // A failure once `begin` succeeded belongs to a started transaction (connection-failure.ts).
      let started = false;
      const begun = (run: RunStatement): Promise<T> => {
        started = true;
        return fn(sqlRunner(run));
      };
      try {
        const { pool, limitMs } = pick();
        return (await (dbLimits() === null
          ? pool.begin((tx) => begun(statementsOn(tx)))
          : heldTransaction(pool, limitMs, '', begun))) as T;
      } catch (failure) {
        if (started) markInTransaction(failure);
        throw failure;
      }
    },
  };
}
