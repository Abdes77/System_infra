// The touch (docs/design/part-30.md 2.15; TS6CS06): after a committed write on a dedicated tenant
// database the platform notes that the database is in use (`platform_api.database_touch` sets
// `platform.databases.touched_at`), so its worker knows and an idle one may sleep.
//
// It never costs the write anything: `noteWrite` only decides and hands the work to a later turn of
// the event loop, nobody awaits it, and a failure is one log line. At most one call in 60 seconds
// per process and database (keyed by the platform URL and the id), one in flight at a time; a call
// without an answer is given up after 5 seconds. A failed call counts for 5 seconds only, so a
// later write tries again. The touches of all databases together hold at most
// `TOUCHES_AT_ONCE` of the four platform connections of a process (platform-api.ts).
//
// A write inside those 60 seconds sends no touch of its own: `touched_at` can be up to 60 seconds
// older than the last write, and whoever reads it must allow for that.
import { AsyncLocalStorage } from 'node:async_hooks';
import { setImmediate as laterTurn } from 'node:timers';
import type { DbRole } from './contract.ts';
import { currentDbRole } from './db-role.ts';
import { commandEnv, type Env, platformUrlOf } from './env.ts';
import { keepAlive } from './keep-alive.ts';
import { platformApi, TOUCH_LIMIT_MS } from './platform-api.ts';
import { knownDatabaseKind, listDatabases } from './registry.ts';

/** A database is touched at most once in this many milliseconds by one process. */
export const TOUCH_EVERY_MS = 60_000;
/** How long a failed touch counts, in milliseconds: then a later write tries again. */
export const TOUCH_RETRY_MS = 5_000;
/** How many touches of one platform URL run at once, whatever the number of databases. */
const TOUCHES_AT_ONCE = 2;

/** One touch on its way: from the decision to send it until its answer, failure or giving up. */
interface Flight {
  startedAt: number;
  /** Resolves when the flight has ended, however it ended; never rejects. */
  ended: Promise<void>;
  /** Ends the flight as failed because no answer came in time. */
  giveUp(): void;
}

/** What this process knows of the touches of one database. */
interface TouchState {
  /** When the last touch started and for how long it counts from then on. */
  sentAt: number;
  countsMs: number;
  flight?: Flight;
  /** The touch asked for with `touchDatabase` that waits for the one in flight. */
  next?: Promise<void>;
}

interface Slots {
  taken: number;
  waiting: (() => void)[];
}

// The wall clock, not a monotonic one: a function may be frozen for minutes between two writes.
const wallClock = (): number => Date.now();
let clock: () => number = wallClock;
const states = new Map<string, TouchState>();
const slots = new Map<string, Slots>();
/** Every flight that has not ended (`touchesEnded`). */
const flights = new Set<Flight>();

/** Replaces the clock the 60 and the 5 seconds are read from; without an argument the wall clock (tests). */
export function setTouchClock(now?: () => number): void {
  clock = now ?? wallClock;
}

/** Gives up the touches in flight and forgets every one this process sent (tests). */
export function resetTouches(): void {
  for (const flight of [...flights]) flight.giveUp();
  states.clear();
  slots.clear();
}

const WITHOUT_KEY = Symbol.for('erp.db.withoutTouch');
/**
 * The databases the running code writes to without a touch. One store for the process, on
 * `globalThis` like the storage scopes of tenant-db.ts: an online step loads its own copy of this
 * package, and both copies must see the same scope.
 */
function withoutScopes(): AsyncLocalStorage<ReadonlySet<string>> {
  const holder = globalThis as { [WITHOUT_KEY]?: AsyncLocalStorage<ReadonlySet<string>> };
  holder[WITHOUT_KEY] ??= new AsyncLocalStorage<ReadonlySet<string>>();
  return holder[WITHOUT_KEY];
}

/**
 * Runs `fn`; a write it commits on the tenant database `databaseId` causes no touch, one on another
 * database still does. For a worker, which sees by itself what its jobs write to the database it
 * serves. Nested calls add up.
 */
export function withoutTouch<T>(databaseId: string, fn: () => T): T {
  const scopes = withoutScopes();
  return scopes.run(new Set([...(scopes.getStore() ?? []), databaseId]), fn);
}

const TIMED_OUT = Object.assign(new Error('the touch was not answered in time'), {
  code: 'TIMEOUT',
});

/** The log line of a failed touch: the database id and an error code, never a message or a URL. */
function logFailure(databaseId: string, error: unknown): void {
  const said = (error as { code?: unknown } | null | undefined)?.code;
  const code = typeof said === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(said) ? said : 'UNKNOWN';
  console.warn(`db.touch_failed ${JSON.stringify({ databaseId, code })}`);
}

/** Runs `fn` as one of at most `TOUCHES_AT_ONCE` of its platform URL, in the order of asking. */
async function inSlot(platformUrl: string, fn: () => Promise<void>): Promise<void> {
  const own = slots.get(platformUrl) ?? { taken: 0, waiting: [] };
  slots.set(platformUrl, own);
  if (own.taken >= TOUCHES_AT_ONCE) await new Promise<void>((resolve) => own.waiting.push(resolve));
  else own.taken += 1;
  try {
    await fn();
  } finally {
    // The place goes to the next one that waits, else it is free again.
    const next = own.waiting.shift();
    if (next) next();
    else own.taken -= 1;
  }
}

interface Target {
  databaseId: string;
  role: DbRole;
  env: Env | undefined;
  platformUrl: string;
}

function targetOf(databaseId: string, role: DbRole, env: Env | undefined): Target {
  return { databaseId, role, env, platformUrl: platformUrlOf(role, commandEnv(undefined, env)) };
}

function stateOf({ platformUrl, databaseId }: Target): TouchState {
  const key = `${platformUrl}\0${databaseId}`;
  let state = states.get(key);
  if (!state) {
    state = { sentAt: 0, countsMs: 0 };
    states.set(key, state);
  }
  return state;
}

/**
 * Starts a touch and answers its flight: in a later turn of the event loop the kind of the database
 * is made sure of (the list, cached, when no list of the role has named it), then the platform is
 * called if it is dedicated. A database no list names is asked for again after 5 seconds; `asked`
 * (`touchDatabase`) calls for it at once, since the platform changes a dedicated row only.
 */
function send(target: Target, state: TouchState, asked: boolean): Flight {
  const { databaseId, role, env, platformUrl } = target;
  let settle = (): void => {};
  const ended = new Promise<void>((resolve) => {
    settle = resolve;
  });
  const end = (countsMs: number, failure?: unknown): void => {
    if (!flights.delete(flight)) return;
    clearTimeout(timer);
    if (state.flight === flight) state.flight = undefined;
    state.countsMs = countsMs;
    if (failure !== undefined) logFailure(databaseId, failure);
    settle();
  };
  const flight: Flight = {
    startedAt: clock(),
    ended,
    giveUp: () => end(TOUCH_RETRY_MS, TIMED_OUT),
  };
  const timer = setTimeout(flight.giveUp, TOUCH_LIMIT_MS);
  flights.add(flight);
  state.flight = flight;
  state.sentAt = flight.startedAt;
  state.countsMs = TOUCH_EVERY_MS;

  const run = async (): Promise<number> => {
    if (knownDatabaseKind(databaseId, role, env) === undefined) await listDatabases({ role, env });
    const kind = knownDatabaseKind(databaseId, role, env);
    if (kind === undefined && !asked) return TOUCH_RETRY_MS;
    if (kind !== undefined && kind !== 'dedicated') return TOUCH_EVERY_MS;
    await inSlot(platformUrl, async () => {
      // Given up while it waited for the list or its place: nothing is sent any more.
      if (flights.has(flight)) await platformApi(role, env).database_touch(databaseId);
    });
    return TOUCH_EVERY_MS;
  };
  // Not in this turn: the caller has its result before anything of the touch runs.
  laterTurn(() => {
    run().then(end, (failure) => end(TOUCH_RETRY_MS, failure ?? new Error('failed')));
  });
  // Handed over now, while the request's context is the running one.
  keepAlive(ended);
  return flight;
}

/**
 * Called by tenant-db.ts after a writing transaction has committed on the database
 * `databaseId`, the one it really ran on. Never throws, never waits, and for a database known to be
 * no dedicated one (every write of most tenants) does nothing at all.
 */
export function noteWrite(databaseId: string, role: DbRole, env?: Env): void {
  try {
    const kind = knownDatabaseKind(databaseId, role, env);
    if (kind !== undefined && kind !== 'dedicated') return;
    if (withoutScopes().getStore()?.has(databaseId)) return;
    const target = targetOf(databaseId, role, env);
    const state = stateOf(target);
    const now = clock();
    if (state.flight) {
      // The timer of a flight stands still while a function is frozen, so its age is read too.
      if (now - state.flight.startedAt < TOUCH_LIMIT_MS) return;
      state.flight.giveUp();
      // One that `touchDatabase` queued follows it now and speaks for this write too.
      if (state.next) return;
    }
    // A clock that was set back counts as expired.
    const age = now - state.sentAt;
    if (age >= 0 && age < state.countsMs) return;
    send(target, state, false);
  } catch (failure) {
    logFailure(databaseId, failure);
  }
}

export interface TouchDatabaseOptions {
  /** The role whose platform connection sends it; default the process role. */
  role?: DbRole;
  env?: Env;
}

/**
 * Touches the tenant database `databaseId` now, however recently it was touched: for a process that
 * made work for another one without a write that touches. Resolves when the touch has been answered
 * or has failed; a failure is logged (`db.touch_failed`) and never thrown. One in flight is waited
 * for first, and callers who wait meanwhile share the one that follows it.
 */
export async function touchDatabase(
  databaseId: string,
  opts: TouchDatabaseOptions = {},
): Promise<void> {
  try {
    const target = targetOf(databaseId, opts.role ?? currentDbRole(), opts.env);
    const state = stateOf(target);
    if (!state.flight && !state.next) return await send(target, state, true).ended;
    state.next ??= Promise.resolve(state.flight?.ended).then(() => {
      state.next = undefined;
      return send(target, state, true).ended;
    });
    keepAlive(state.next);
    await state.next;
  } catch (failure) {
    logFailure(databaseId, failure);
  }
}

/** Resolves once the touches in flight have ended, after 5 seconds at most. */
export async function touchesEnded(): Promise<void> {
  if (flights.size === 0) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, TOUCH_LIMIT_MS);
  });
  await Promise.race([Promise.all([...flights].map((flight) => flight.ended)), limit]);
  clearTimeout(timer);
}
