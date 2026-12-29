// The cap on database work per tenant (docs/design/part-06.md 2.9 and 2.10, track T06C): one
// tenant cannot take all ten connections of a process's tenant pool. `inTenantTransaction`
// (tenant-db.ts) takes a place of the transaction's own tenant before it asks the pool for a
// connection, for the role `client` only, and gives it back exactly once when it ends. Above the
// tenant's `max`, when the limits are enforced, a transaction waits in order of arrival up to
// 2 seconds and then fails with `TenantBusyError`; in observe it never waits and one "over" is
// counted. The limits, counters and waiters live on `globalThis` under a `Symbol.for` key, as the
// storage scopes of tenant-db.ts do, so a second copy of this package in one process (an online
// step) shares them.

/** Transactions of one tenant at once per process when its limits name none (`db.concurrent`). */
export const TENANT_WORK_DEFAULT = 4;
/** How long a transaction waits for a place of its tenant before `TenantBusyError`. */
export const TENANT_WORK_WAIT_MS = 2000;
/** The wait the error tells a caller to keep before trying again. */
const RETRY_AFTER_SECONDS = 1;

/** The cap of one tenant: places at once, and whether the cap acts or only counts. */
export interface TenantWorkSettings {
  max: number;
  enforce: boolean;
}

/** All places of the tenant were taken for the whole wait (`429 TENANT_BUSY`). */
export class TenantBusyError extends Error {
  readonly code = 'TENANT_BUSY';
  readonly retryAfterSeconds: number;
  constructor(retryAfterSeconds: number = RETRY_AFTER_SECONDS) {
    super('All database places of the workspace are taken; try again shortly.');
    this.name = 'TenantBusyError';
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** A place a transaction holds; `release` gives it back, once however often it is called. */
export interface TenantWorkPlace {
  release(): void;
}

interface Waiter {
  /** Hands over a place already counted in `inUse`. */
  grant(): void;
}

interface TenantWork {
  inUse: number;
  over: number;
  waiters: Waiter[];
  settings: TenantWorkSettings | null;
}

interface SharedWork {
  tenants: Map<string, TenantWork>;
  /** The wait of this process; `null` is `TENANT_WORK_WAIT_MS` (tests set a shorter one). */
  waitMs: number | null;
}

const WORK_KEY = Symbol.for('erp.db.tenantWork');

/** One state for the process, shared by every copy of this package (see the top). */
function shared(): SharedWork {
  const holder = globalThis as { [WORK_KEY]?: SharedWork };
  holder[WORK_KEY] ??= { tenants: new Map(), waitMs: null };
  return holder[WORK_KEY];
}

function workOf(tenantId: string): TenantWork {
  const { tenants } = shared();
  let work = tenants.get(tenantId);
  if (!work) {
    work = { inUse: 0, over: 0, waiters: [], settings: null };
    tenants.set(tenantId, work);
  }
  return work;
}

/** Drops the entry of a tenant that holds nothing worth keeping. */
function tidy(tenantId: string, work: TenantWork): void {
  if (work.inUse === 0 && work.over === 0 && work.waiters.length === 0 && !work.settings) {
    shared().tenants.delete(tenantId);
  }
}

const positive = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
/** A limit's value: 0 allows none (`isLimitValue` of `@erp/config`). */
const isMax = (v: unknown): v is number => v === 0 || positive(v);

/**
 * The cap of a tenant from its limits (`tenant_runtime.limits`: plan, then override), read as
 * `fairUseOf` and `limitsMode` of `@erp/config` and `@erp/server` read them (this package may not
 * import either): `max` is `db.concurrent` when it is a whole number of 0 or more (0: no
 * place, so every transaction waits and fails), else 4; `enforce` is
 * `limits.enforce` when it is 1 or 0, else whether `LIMITS_ENFORCE` is `1`.
 */
export function tenantWorkSettingsOf(
  limits: Readonly<Record<string, number>>,
  env: Readonly<Record<string, string | undefined>> = process.env,
): TenantWorkSettings {
  const read = (key: string): unknown => (Object.hasOwn(limits, key) ? limits[key] : undefined);
  const max = read('db.concurrent');
  const own = read('limits.enforce');
  return {
    max: isMax(max) ? max : TENANT_WORK_DEFAULT,
    enforce: own === 1 || own === 0 ? own === 1 : env.LIMITS_ENFORCE === '1',
  };
}

/** The cap that applies now: the one set last, else the default of the limits `{}`. */
function settingsOf(work: TenantWork): TenantWorkSettings {
  return work.settings ?? tenantWorkSettingsOf({});
}

/** Gives free places to the waiters, first come first served. */
function drain(work: TenantWork): void {
  while (work.waiters.length > 0) {
    const { max, enforce } = settingsOf(work);
    if (enforce && work.inUse >= max) return;
    // A waiter let through because the cap went to observe would still have waited.
    if (work.inUse >= max) work.over += 1;
    const waiter = work.waiters.shift() as Waiter;
    work.inUse += 1;
    waiter.grant();
  }
}

/**
 * Sets the cap of a tenant in this process (the request path and the job runner call it with
 * `tenantWorkSettingsOf(limits)` once the tenant state is known). Waiters a raised cap or the
 * switch to observe now admits start at once.
 */
export function setTenantWorkLimit(tenantId: string, settings: TenantWorkSettings): void {
  if (typeof tenantId !== 'string' || tenantId === '') {
    throw new TypeError('setTenantWorkLimit: the tenant id must be a non-empty string');
  }
  const { max, enforce } = settings ?? {};
  if (!isMax(max) || typeof enforce !== 'boolean') {
    throw new TypeError(
      'setTenantWorkLimit: max must be a whole number of 0 or more, enforce a boolean',
    );
  }
  const work = workOf(tenantId);
  work.settings = { max, enforce };
  drain(work);
}

/**
 * How many transactions of the tenant would have waited since the last call (observe), then
 * starts counting from 0 again. The request path and the job runner add it as `over.db.concurrent`.
 */
export function takeTenantWorkOver(tenantId: string): number {
  const work = shared().tenants.get(tenantId);
  if (!work) return 0;
  const over = work.over;
  work.over = 0;
  tidy(tenantId, work);
  return over;
}

/** The places of the tenant taken now in this process (tests and the KL1 measurement). */
export function tenantWorkInUse(tenantId: string): number {
  return shared().tenants.get(tenantId)?.inUse ?? 0;
}

/**
 * Sets the wait of this process in ms (`null`: back to 2000). Internal: re-exported only by the
 * test seam (`@erp/db/testing`), so a test of the wait does not wait 2 seconds.
 */
export function setTenantWorkWaitMs(ms: number | null): void {
  if (ms !== null && !positive(ms)) {
    throw new TypeError('setTenantWorkWaitMs: the wait must be a positive whole number of ms');
  }
  shared().waitMs = ms;
}

/** The wait of this process in ms; the connections of `setDbLimits` are waited for as long. */
export function tenantWorkWaitMs(): number {
  return shared().waitMs ?? TENANT_WORK_WAIT_MS;
}

function placeOf(tenantId: string, work: TenantWork): TenantWorkPlace {
  let held = true;
  return {
    release() {
      if (!held) return;
      held = false;
      work.inUse -= 1;
      drain(work);
      tidy(tenantId, work);
    },
  };
}

/**
 * Takes a place of `tenantId` (internal to this package: only `inTenantTransaction` calls it).
 * Resolves at once while a place is free, or in observe; else, when enforced, waits behind the
 * earlier waiters until a place is handed over, and rejects with `TenantBusyError` once the wait
 * has passed. A wait that ends so took nothing and gives nothing back.
 */
export function takeTenantWorkPlace(tenantId: string): Promise<TenantWorkPlace> {
  const work = workOf(tenantId);
  const { max, enforce } = settingsOf(work);
  if (!enforce || (work.inUse < max && work.waiters.length === 0)) {
    if (work.inUse >= max) work.over += 1;
    work.inUse += 1;
    return Promise.resolve(placeOf(tenantId, work));
  }
  const waitMs = tenantWorkWaitMs();
  return new Promise<TenantWorkPlace>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const waiter: Waiter = {
      grant() {
        clearTimeout(timer);
        resolve(placeOf(tenantId, work));
      },
    };
    timer = setTimeout(() => {
      const at = work.waiters.indexOf(waiter);
      // Already handed a place: the grant cleared this timer in the same turn, so this never
      // runs then; the check keeps a late timer from taking anything back.
      if (at === -1) return;
      work.waiters.splice(at, 1);
      tidy(tenantId, work);
      reject(new TenantBusyError());
    }, waitMs);
    work.waiters.push(waiter);
  });
}
