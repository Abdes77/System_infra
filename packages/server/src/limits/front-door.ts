// The front door of the API process (docs/design/part-06.md 2.9 and 2.10, track T06C; KL1,
// docs/DECISIONS.md T06CS11a): a tenant's requests of `/api/rpc` and `/api/v1` in flight in this
// process are capped, so one tenant's flood cannot take the processor of the one API process from its
// neighbours. The database cap (`db.concurrent`, `tenant-work.ts`) holds a tenant to its
// connections, but not to the processor its requests use around them, nor to the processor and
// the usage writes its refused requests cost; this cap holds both.
//
// - The cap is derived from the tenant's existing settings (no limit key of its own): its
//   `db.concurrent` (default 4), except for a tenant that is pressing past its cap (a request of
//   it had to wait in the last `FRONT_DOOR_ACTIVE_MS`) while another tenant of this app was
//   active in that time: that tenant gets its fair share, `db.concurrent / FRONT_DOOR_SHARE`
//   (at least 1). So a tenant within its `db.concurrent` always keeps it (one slow request of it,
//   an AI call or a print, never holds back its other requests), and a flooding tenant beside a
//   neighbour runs one request at a time (with the default): one request of a tenant uses the
//   processor for most of its time, and two of the flooding tenant beside one of its neighbour's
//   already slow the neighbour by more than half (KL1 readings, docs/DECISIONS.md).
// - The mode is the tenant's `limits.enforce` / `LIMITS_ENFORCE` (`tenantWorkSettingsOf`).
//   `enforce`: a request above the cap waits, in order of arrival, up to `TENANT_WORK_WAIT_MS`
//   (2 s), then answers `429 TENANT_BUSY` with `Retry-After`, like a transaction refused by the
//   database cap. `observe`: nothing waits and nothing is refused; a request that finds the
//   tenant's full `db.concurrent` taken adds `over.db.concurrent` to its usage.
// - A place is held until the request's answer is ready, its usage write included (the request
//   is counted and its usage stored before it answers, `middleware/usage.ts`), and it is free
//   again only from the next turn of the event loop (`setImmediate`): a request that never waits
//   for input or output (a refusal) still holds its place until the turn ends, so the answers
//   other tenants' requests wait for (their database reads) run between two of this tenant's
//   requests, whatever the tenant sends.
//
// One door per app (`createApp`), as the request buckets of an app; in production one app is one
// process.
import { TENANT_WORK_WAIT_MS, type TenantWorkSettings, tenantWorkSettingsOf } from '@erp/db';
import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '../middleware/context.ts';
import type { RuntimeReader } from '../middleware/tenant-state.ts';

/** How long after its last request starts or ends a tenant counts as active in this app. */
export const FRONT_DOOR_ACTIVE_MS = 1_000;
/** Beside an active neighbour a tenant keeps `db.concurrent` / this places (at least 1). */
export const FRONT_DOOR_SHARE = 4;
/** The wait the refusal tells a caller to keep before trying again. */
const RETRY_AFTER_SECONDS = 1;

/** A place at the front door; `release` gives it back, once however often it is called. */
export interface FrontDoorPlace {
  release(): void;
}

/** What `enter` answers: a place, or the refusal of a request that waited too long. */
export type FrontDoorEntry =
  | { ok: true; place: FrontDoorPlace; over: boolean }
  | { ok: false; retryAfterSeconds: number };

export interface FrontDoor {
  /** Takes a place of the tenant, waiting for one when its limits are enforced and none is free. */
  enter(tenantId: string, limits: Readonly<Record<string, number>>): Promise<FrontDoorEntry>;
  /** The places of a tenant taken now (tests). */
  inFlight(tenantId: string): number;
  /** The requests of a tenant waiting now (tests). */
  waiting(tenantId: string): number;
}

export interface FrontDoorOptions {
  /** The longest wait in ms; default `TENANT_WORK_WAIT_MS` (2 s). */
  waitMs?: number;
  /** The environment `LIMITS_ENFORCE` is read from; default `process.env`. */
  env?: Readonly<Record<string, string | undefined>>;
  /** The clock in ms; default `Date.now`. */
  now?: () => number;
}

interface Waiter {
  grant(): void;
}

interface Door {
  inUse: number;
  waiters: Waiter[];
  /** The cap of the tenant's latest request, for the places given back. */
  settings: TenantWorkSettings;
  /** When a request of the tenant last had to wait (enforce), or null: it is pressing. */
  pressedAt: number | null;
}

/**
 * The cap of a tenant: its `db.concurrent`, or its share of it beside an active neighbour, at least
 * one place unless the cap itself is 0.
 */
export function frontDoorMax(settings: TenantWorkSettings, shared: boolean): number {
  return shared && settings.max > 0
    ? Math.max(1, Math.floor(settings.max / FRONT_DOOR_SHARE))
    : settings.max;
}

export function frontDoor(options: FrontDoorOptions = {}): FrontDoor {
  const doors = new Map<string, Door>();
  const waitMs = options.waitMs ?? TENANT_WORK_WAIT_MS;
  const now = options.now ?? Date.now;
  // The two tenants that were active last, the latest first: the latest activity of any tenant
  // other than a given one is the first of them that is not it.
  let latest: { tenantId: string; at: number } | null = null;
  let before: { tenantId: string; at: number } | null = null;

  const seen = (tenantId: string): void => {
    const at = now();
    if (latest?.tenantId === tenantId) {
      latest.at = at;
      return;
    }
    before = latest;
    latest = { tenantId, at };
  };

  /** Whether a tenant other than `tenantId` was active in the last `FRONT_DOOR_ACTIVE_MS`. */
  const neighbourActive = (tenantId: string): boolean => {
    const other = latest?.tenantId === tenantId ? before : latest;
    return other !== null && now() - other.at < FRONT_DOOR_ACTIVE_MS;
  };

  /** Whether a request of the tenant had to wait in the last `FRONT_DOOR_ACTIVE_MS`. */
  const pressing = (door: Door): boolean =>
    door.pressedAt !== null && now() - door.pressedAt < FRONT_DOOR_ACTIVE_MS;

  const maxOf = (tenantId: string, door: Door): number =>
    frontDoorMax(door.settings, pressing(door) && neighbourActive(tenantId));

  const tidy = (tenantId: string, door: Door): void => {
    // A tenant at rest (nothing in flight, nothing waiting) starts again unpressed.
    if (door.inUse === 0 && door.waiters.length === 0) doors.delete(tenantId);
  };

  const placeOf = (tenantId: string, door: Door): FrontDoorPlace => {
    let held = true;
    return {
      release() {
        if (!held) return;
        held = false;
        seen(tenantId);
        // Free from the next turn on: to the first waiter then (the place stays counted) while
        // the tenant is within its cap, else back to the tenant.
        setImmediate(() => {
          const max = maxOf(tenantId, door);
          const waiter = door.inUse <= max ? door.waiters.shift() : undefined;
          if (waiter) waiter.grant();
          else door.inUse -= 1;
          // A cap that grew since (the neighbour went quiet) admits more waiters at once.
          while (door.inUse < max && door.waiters.length > 0) {
            door.inUse += 1;
            (door.waiters.shift() as Waiter).grant();
          }
          tidy(tenantId, door);
        });
      },
    };
  };

  return {
    enter(tenantId, limits) {
      const settings = tenantWorkSettingsOf(limits, options.env);
      let door = doors.get(tenantId);
      if (!door) {
        door = { inUse: 0, waiters: [], settings, pressedAt: null };
        doors.set(tenantId, door);
      }
      door.settings = settings;
      seen(tenantId);
      if (!settings.enforce) {
        const over = door.inUse >= settings.max;
        door.inUse += 1;
        return Promise.resolve({ ok: true, place: placeOf(tenantId, door), over });
      }
      if (door.inUse < maxOf(tenantId, door) && door.waiters.length === 0) {
        door.inUse += 1;
        return Promise.resolve({ ok: true, place: placeOf(tenantId, door), over: false });
      }
      // Past its cap: the tenant is pressing, so beside an active neighbour it gets its share.
      door.pressedAt = now();
      const waiting = door;
      return new Promise<FrontDoorEntry>((resolve) => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const waiter: Waiter = {
          grant() {
            clearTimeout(timer);
            resolve({ ok: true, place: placeOf(tenantId, waiting), over: false });
          },
        };
        timer = setTimeout(() => {
          const at = waiting.waiters.indexOf(waiter);
          // Already handed a place: the grant cleared this timer in the same turn.
          if (at === -1) return;
          waiting.waiters.splice(at, 1);
          tidy(tenantId, waiting);
          resolve({ ok: false, retryAfterSeconds: RETRY_AFTER_SECONDS });
        }, waitMs);
        waiting.waiters.push(waiter);
      });
    },
    inFlight: (tenantId) => doors.get(tenantId)?.inUse ?? 0,
    waiting: (tenantId) => doors.get(tenantId)?.waiters.length ?? 0,
  };
}

/** What the front door decided for a request, for the procedure stage (`middleware/rpc.ts`, `api-keys/stage.ts`). */
export interface FrontDoorOutcome {
  /** Set when the request waited its whole wait: the stage answers `429 TENANT_BUSY`. */
  busy: { retryAfterSeconds: number } | null;
  /** In observe: the tenant's full `db.concurrent` was taken; `over.db.concurrent` is counted. */
  over: boolean;
}

const RPC_PATH = '/api/rpc/';
const PUBLIC_API = '/api/v1';

/** The paths the front door caps: those a procedure stage answers. */
const capped = (path: string): boolean =>
  path.startsWith(RPC_PATH) || path === PUBLIC_API || path.startsWith(`${PUBLIC_API}/`);

/**
 * The front-door stage: after the host stage and before the usage stage, so the place is held
 * until the request's usage is written and a refused request is still counted. On a tenant host,
 * for `/api/rpc/*` and `/api/v1/*` only. It answers nothing itself: a request that waited too long goes on with
 * `busy` set, and the procedure stage answers it, so the usage stage counts it like any other.
 */
export function frontDoorStage(door: FrontDoor, runtime: RuntimeReader): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const tenant = c.get('host')?.tenant;
    if (!tenant || !capped(c.req.path)) return next();
    // A state that cannot be read is the procedure stage's failure to answer (inside the usage
    // stage, so it is counted); here it only means the default cap.
    const state = await runtime.get(tenant.id).catch(() => null);
    const entry = await door.enter(tenant.id, state?.limits ?? {});
    if (!entry.ok) {
      c.set('frontDoor', { busy: { retryAfterSeconds: entry.retryAfterSeconds }, over: false });
      return next();
    }
    c.set('frontDoor', { busy: null, over: entry.over });
    try {
      await next();
    } finally {
      entry.place.release();
    }
  };
}
