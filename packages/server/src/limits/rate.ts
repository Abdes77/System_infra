// Request limits (docs/design/part-06.md 2.8 and 4.2, track T06C): every request of a tenant is
// counted in the memory of the API process against the tenant's bucket (`rate.tenant`) and, once
// its subject is known, the subject's bucket (`rate.user`, `rate.key`, `rate.portal`), so one
// runaway client or tenant is slowed without a database write and without slowing anyone else.
//
// The limiter is a sliding log: a bucket keeps the times of the hits it admitted in the last 60
// seconds, and admits a hit only while those plus the new one stay within `perMinute`. So no
// 60-second window, wherever it starts, admits more than `perMinute` (a token bucket that starts
// full and refills `perMinute` a minute admits nearly twice that under an even load). Hits that
// fall within one second of the first hit of the newest entry share that entry, stamped with the
// time of its latest hit: a bucket holds at most about 60 entries, and a hit is never counted for
// less than 60 seconds (only up to one second longer).
//
// A few buckets act whatever the tenant's mode is (`chargeAlways`): those of requests anyone can
// send without signing in (the public links of the portal, `portal/rate.ts`).
//
// The store is held behind `RateStore`, so a shared store (Redis, design section 8) can replace
// the memory one: per app (`AppDeps.rateStore`) or for the process (`setRateStore`), without a
// change to the callers of `chargeRate`.
import { fairUseOf } from '@erp/config';
import { errorResponse } from '../middleware/errors.ts';
import { usageOf } from '../usage.ts';
import { limitsMode, over } from './mode.ts';

/** The span every limit counts over. */
export const RATE_WINDOW_MS = 60_000;
/** Hits within this span of an entry's first hit share the entry (at most ~60 entries a bucket). */
const MERGE_MS = 1_000;

/**
 * The state of a bucket, the same for `hit`, `peek` and the headers: `limit` is `perMinute`;
 * `remaining` is how many more hits of cost 1 it admits now (`limit` for a bucket without a hit
 * in the last 60 seconds); `resetSeconds` is the whole seconds until one more hit is admitted (0
 * when one is admitted now).
 */
export interface RateState {
  limit: number;
  remaining: number;
  resetSeconds: number;
}

/** The answer of `hit`: whether the hit was admitted (and counted), and the state after it. */
export interface RateHit extends RateState {
  ok: boolean;
}

type Awaitable<T> = T | Promise<T>;

/** Where the buckets are kept. `hit` counts an admitted hit; `peek` counts nothing. */
export interface RateStore {
  hit(key: string, perMinute: number, cost?: number): Awaitable<RateHit>;
  peek(key: string, perMinute: number): Awaitable<RateState>;
}

/** The memory store: synchronous, and it tells how many buckets it holds. */
export interface MemoryRateStore extends RateStore {
  hit(key: string, perMinute: number, cost?: number): RateHit;
  peek(key: string, perMinute: number): RateState;
  /** The number of buckets held. */
  size(): number;
}

export interface MemoryRateStoreOptions {
  /** Buckets held at most; above it the least recently used one is dropped. */
  max?: number;
  /** The clock in milliseconds; default `Date.now`. */
  now?: () => number;
}

/** The admitted hits of one bucket: entries `head..` of the three arrays are live. */
interface Log {
  /** The time of the entry's first hit (decides whether a new hit joins it). */
  start: number[];
  /** The time of the entry's latest hit (decides when it leaves the window). */
  at: number[];
  /** The cost the entry holds. */
  cost: number[];
  head: number;
  /** The cost of the live entries. */
  used: number;
}

/** Drops the entries that left the window: a hit at `at` counts while `now - at < 60 s`. */
function prune(log: Log, now: number): void {
  while (log.head < log.at.length && now - (log.at[log.head] as number) >= RATE_WINDOW_MS) {
    log.used -= log.cost[log.head] as number;
    log.head += 1;
  }
  if (log.head > 0 && log.head * 2 >= log.at.length) {
    log.start.splice(0, log.head);
    log.at.splice(0, log.head);
    log.cost.splice(0, log.head);
    log.head = 0;
  }
}

function stateOf(log: Log | undefined, perMinute: number, now: number): RateState {
  if (!log || log.used === 0) return { limit: perMinute, remaining: perMinute, resetSeconds: 0 };
  const remaining = Math.max(0, perMinute - log.used);
  if (remaining >= 1) return { limit: perMinute, remaining, resetSeconds: 0 };
  // The time the oldest entries must leave so that one more hit fits.
  let used = log.used;
  let i = log.head;
  while (i < log.at.length - 1 && used - (log.cost[i] as number) > perMinute - 1) {
    used -= log.cost[i] as number;
    i += 1;
  }
  const waitMs = (log.at[i] as number) + RATE_WINDOW_MS - now;
  return { limit: perMinute, remaining, resetSeconds: Math.max(1, Math.ceil(waitMs / 1000)) };
}

/** Buckets in memory, keyed by the caller's key (`rateKey`); one store per process or per app. */
export function memoryRateStore(options: MemoryRateStoreOptions = {}): MemoryRateStore {
  const max = options.max ?? 100_000;
  const now = options.now ?? Date.now;
  // A Map keeps insertion order: a used key is moved to the end, the first key is the least
  // recently used one.
  const logs = new Map<string, Log>();
  return {
    hit(key, perMinute, cost = 1) {
      const t = now();
      let log = logs.get(key);
      if (log) logs.delete(key);
      else log = { start: [], at: [], cost: [], head: 0, used: 0 };
      prune(log, t);
      const ok = cost > 0 && log.used + cost <= perMinute;
      if (ok) {
        const last = log.at.length - 1;
        if (last >= log.head && t - (log.start[last] as number) < MERGE_MS) {
          log.at[last] = Math.max(log.at[last] as number, t);
          log.cost[last] = (log.cost[last] as number) + cost;
        } else {
          log.start.push(t);
          log.at.push(t);
          log.cost.push(cost);
        }
        log.used += cost;
      }
      if (log.used > 0) {
        logs.set(key, log);
        while (logs.size > max) {
          const oldest = logs.keys().next().value as string;
          logs.delete(oldest);
        }
      }
      return { ok, ...stateOf(log, perMinute, t) };
    },
    peek(key, perMinute) {
      const t = now();
      const log = logs.get(key);
      if (log) prune(log, t);
      return stateOf(log, perMinute, t);
    },
    size: () => logs.size,
  };
}

let processStore: RateStore | null = null;

/** The store of the process (a memory store until `setRateStore` names another). */
export function rateStore(): RateStore {
  processStore ??= memoryRateStore();
  return processStore;
}

/** Replaces the store of the process, e.g. by a shared one; `null` goes back to a fresh memory one. */
export function setRateStore(store: RateStore | null): void {
  processStore = store;
}

const boundStores = new WeakMap<Request, RateStore>();

/** Binds an app's own store (`AppDeps.rateStore`) to a request. */
export function bindRateStore(request: Request, store: RateStore): void {
  boundStores.set(request, store);
}

/** The store that counts a request: its app's own, else the process's. */
export function rateStoreOf(request?: Request): RateStore {
  return (request && boundStores.get(request)) || rateStore();
}

/** Who a request is charged to beside its tenant. */
export type RateSubjectKind = 'user' | 'key' | 'portal';
export interface RateSubject {
  kind: RateSubjectKind;
  id: string;
}
export type RateScope = 'tenant' | RateSubjectKind;

/** The bucket key: the tenant, and the subject when there is one. Two tenants never share one. */
export function rateKey(tenantId: string, subject?: RateSubject): string {
  return JSON.stringify(subject ? [tenantId, subject.kind, subject.id] : [tenantId, 'tenant']);
}

/** The limit key and the `fairUseOf` member of each scope. */
const LIMIT_OF = {
  tenant: { key: 'rate.tenant', member: 'rateTenant' },
  user: { key: 'rate.user', member: 'rateUser' },
  key: { key: 'rate.key', member: 'rateKey' },
  portal: { key: 'rate.portal', member: 'ratePortal' },
} as const satisfies Record<RateScope, { key: string; member: string }>;

/** What a refused charge answers (`RATE_LIMITED` data). */
export interface RateRefusal {
  scope: RateScope;
  retryAfterSeconds: number;
}

/** What `chargeRate` needs of a request: a Hono context, or anything holding its request. */
export interface RateRequest {
  req: { raw: Request };
}

export interface ChargeRateInput {
  tenantId: string;
  /** The tenant's limits (`ctx.limits`, `tenant_runtime.limits`). */
  limits: Readonly<Record<string, number>>;
  /** Charged beside the tenant; without it only the tenant is charged. */
  subject?: RateSubject | undefined;
  /** The store; default the request's (`rateStoreOf`). */
  store?: RateStore | undefined;
  /** The environment `limitsMode` reads; default `process.env`. */
  env?: Readonly<Record<string, string | undefined>>;
}

/** What one request was charged: the tenants charged, and the bucket with the least left. */
interface Charged {
  /** Their own bucket, or the buckets charged in its place (`ChargeAlwaysInput.forTenant`). */
  tenants: Set<string>;
  least: RateState | null;
}
const chargedOf = new WeakMap<Request, Charged>();

function chargedFor(request: Request): Charged {
  let charged = chargedOf.get(request);
  if (!charged) {
    charged = { tenants: new Set(), least: null };
    chargedOf.set(request, charged);
  }
  return charged;
}

function keep(charged: Charged, state: RateState): void {
  const least = charged.least;
  if (
    least === null ||
    state.remaining < least.remaining ||
    (state.remaining === least.remaining && state.resetSeconds > least.resetSeconds)
  ) {
    charged.least = {
      limit: state.limit,
      remaining: state.remaining,
      resetSeconds: state.resetSeconds,
    };
  }
}

/**
 * Charges one request: the tenant's bucket (`rate.tenant`), once per request however often this is
 * called, then the subject's bucket when a subject is given. In `enforce` mode the first empty
 * bucket refuses: the answer is the `RATE_LIMITED` data, and later buckets are not charged. In
 * `observe` mode nothing is refused (`null`); each bucket that would have refused calls `over`
 * with its limit key. The bucket with the least left is kept for `setRateHeaders`.
 */
export async function chargeRate(
  c: RateRequest,
  input: ChargeRateInput,
): Promise<RateRefusal | null> {
  const request = c.req.raw;
  const store = input.store ?? rateStoreOf(request);
  const fair = fairUseOf(input.limits);
  const mode = limitsMode(input.limits, input.env);
  const charged = chargedFor(request);
  const steps: { scope: RateScope; key: string }[] = [];
  if (!charged.tenants.has(input.tenantId))
    steps.push({ scope: 'tenant', key: rateKey(input.tenantId) });
  if (input.subject)
    steps.push({ scope: input.subject.kind, key: rateKey(input.tenantId, input.subject) });
  charged.tenants.add(input.tenantId);
  for (const step of steps) {
    const limit = LIMIT_OF[step.scope];
    const result = await store.hit(step.key, fair[limit.member], 1);
    keep(charged, result);
    if (result.ok) continue;
    if (mode === 'enforce') {
      return { scope: step.scope, retryAfterSeconds: Math.max(1, result.resetSeconds) };
    }
    const usage = usageOf(request);
    if (usage) void over({ usage, tenantId: input.tenantId }, limit.key);
    else void over({ tenantId: input.tenantId }, limit.key);
  }
  return null;
}

/** A bucket of `chargeAlways`: its whole key (the tenant's id in it) and its limit. */
export interface AlwaysBucket {
  key: string;
  perMinute: number;
  /** `peek` refuses when the bucket is empty and draws nothing from it; default `hit`. */
  how?: 'hit' | 'peek';
  /** `refusal`: the bucket is in the `RateLimit-*` headers only when it refuses. */
  headers?: 'refusal';
}

export interface ChargeAlwaysInput {
  /** The scope a refusal names. */
  scope: RateScope;
  /** Asked in this order; the first empty one refuses, and the later ones are not touched. */
  buckets: readonly AlwaysBucket[];
  /**
   * The tenant whose own bucket these replace for this request: `chargeRate` does not charge it
   * any more, and a request this tenant was charged for already is not charged again.
   */
  forTenant?: string;
}

/** Whether a store's answer has to be waited for (a shared store); the memory store's has not. */
const isPending = <T>(answer: Awaitable<T>): answer is Promise<T> =>
  typeof (answer as { then?: unknown } | null)?.then === 'function';

/**
 * Charges buckets that act in every mode: `limits.enforce` and `LIMITS_ENFORCE` are not read, and
 * nothing is counted as `over`. The headers of a refusal are those of the bucket that refused.
 * A store that answers at once (the memory store) is asked for all buckets without a pause, so no
 * other charge of the process comes between a look (`peek`) and the hits behind it: charges that
 * start together cannot all pass a ceiling they looked at together. A store that has to be waited
 * for gives no such promise.
 */
export async function chargeAlways(
  c: RateRequest,
  input: ChargeAlwaysInput,
): Promise<RateRefusal | null> {
  const store = rateStoreOf(c.req.raw);
  const charged = chargedFor(c.req.raw);
  if (input.forTenant !== undefined) {
    if (charged.tenants.has(input.forTenant)) return null;
    charged.tenants.add(input.forTenant);
  }
  for (const { key, perMinute, how, headers } of input.buckets) {
    let ok: boolean;
    let state: RateState;
    if (how === 'peek') {
      const looked = store.peek(key, perMinute);
      state = isPending(looked) ? await looked : looked;
      ok = state.remaining >= 1;
    } else {
      const asked = store.hit(key, perMinute, 1);
      const hit = isPending(asked) ? await asked : asked;
      state = hit;
      ok = hit.ok;
    }
    if (!ok) {
      charged.least = null;
      keep(charged, state);
      return { scope: input.scope, retryAfterSeconds: Math.max(1, state.resetSeconds) };
    }
    if (how !== 'peek' && headers !== 'refusal') keep(charged, state);
  }
  return null;
}

/**
 * Sets `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset` (seconds) of the bucket with
 * the least left among those the request was charged to; nothing when it was charged to none.
 */
export function setRateHeaders(request: Request, headers: Headers): void {
  const least = chargedOf.get(request)?.least;
  if (!least) return;
  headers.set('RateLimit-Limit', String(least.limit));
  headers.set('RateLimit-Remaining', String(least.remaining));
  headers.set('RateLimit-Reset', String(least.resetSeconds));
}

/** The `429 RATE_LIMITED` answer of a refusal, with `Retry-After` and the three headers. */
export function rateLimitedResponse(
  c: RateRequest,
  refusal: RateRefusal,
  requestId?: string,
): Response {
  const response = errorResponse('RATE_LIMITED', refusal, requestId);
  response.headers.set('Retry-After', String(refusal.retryAfterSeconds));
  setRateHeaders(c.req.raw, response.headers);
  return response;
}
