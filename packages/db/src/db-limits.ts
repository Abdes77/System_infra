// A process that asks to be held to a few database connections (`setDbLimits`; the website server,
// Q45.112). Without the call nothing here is used: `dbLimits()` answers null and the pools of
// tenant-db.ts and platform-api.ts are what they always were.
//
// With `tenantConnections` the process has that many slots for tenant databases, and a slot holds
// at most one open connection, idle or busy; the pools of all databases share them
// (`connectionPlaces`). A slot goes to another database only once its old connection has closed. So
// the server never sees more connections than slots.
//
// Who gets a slot. A transaction opened inside another one (an inner one) needs a second connection
// while the outer keeps its own, so there are two lines, each in order of arrival, the inner one
// first; and the outer ones never hold the last slot, nor the last connection a database may have.
// One opened inside an inner one never waits: it gets a free slot or fails at once. So whoever holds
// a slot as an inner one ends without waiting for a slot, and whoever waits as an inner one waits
// for such a holder: nothing waits in a circle.
//
// The state lives on `globalThis` under a `Symbol.for` key, as that of tenant-work.ts does, so a
// second copy of this package in one process (an online step) shares the limits and the slots.
import { AsyncLocalStorage } from 'node:async_hooks';
import { TenantBusyError, tenantWorkWaitMs } from './tenant-work.ts';

/** The limits of a process; a value left out is as without the call. Whole numbers from 1. */
export interface DbLimits {
  /** Open connections to all tenant databases together, the idle ones too. */
  tenantConnections?: number;
  /** Connections of the platform's pool. */
  platformConnections?: number;
  /** The longest a statement runs, in ms, on either database (the migrator has no limit). */
  statementMs?: number;
}

/** What a slot keeps open: a driver's pool of one connection. */
interface Closable {
  end(options: { timeout: number }): Promise<void>;
}

/** One connection the process may have open to a tenant database. */
interface Slot {
  /** The pool whose connection it holds, or is about to open. */
  owner: Places<Closable> | null;
  connection: Closable | null;
  /** The end of the connection it held for another pool; the next one opens after it. */
  closing: Promise<void> | null;
  /** Who has it: a transaction or a statement, or a connection being closed; null when free. */
  use: 'outer' | 'inner' | 'closing' | null;
  /** A count, not a time: the larger, the later it was used. */
  usedAt: number;
}

interface Waiter {
  owner: Places<Closable>;
  inner: boolean;
  grant(slot: Slot): void;
}

/** Someone who has a slot, as what runs inside sees it. */
interface Holder {
  parent: Holder | undefined;
  holding: boolean;
}

interface Shared {
  limits: Readonly<DbLimits> | null;
  /** Whether a pool of the process has been made: the limits can no longer be set. */
  used: boolean;
  slots: Slot[];
  inner: Waiter[];
  outer: Waiter[];
  uses: number;
  holders: AsyncLocalStorage<Holder> | null;
}

const LIMITS_KEY = Symbol.for('erp.db.limits');

function shared(): Shared {
  const holder = globalThis as { [LIMITS_KEY]?: Shared };
  holder[LIMITS_KEY] ??= {
    limits: null,
    used: false,
    slots: [],
    inner: [],
    outer: [],
    uses: 0,
    holders: null,
  };
  return holder[LIMITS_KEY];
}

const NAMES: readonly string[] = [
  'tenantConnections',
  'platformConnections',
  'statementMs',
] satisfies (keyof DbLimits)[];
/** The largest delay of a timer and the largest value PostgreSQL takes for a timeout. */
const MAX_LIMIT = 2_147_483_647;

/**
 * Holds this process to a few database connections and to a time per statement. Called once,
 * before the first connection of the process (the check of `assertSafeDbRole` does not count);
 * later, a second time or with anything but whole numbers from 1 it throws a `TypeError`.
 */
export function setDbLimits(limits: DbLimits): void {
  if (limits === null || typeof limits !== 'object') {
    throw new TypeError('setDbLimits: the limits must be an object');
  }
  for (const [name, value] of Object.entries(limits)) {
    if (!NAMES.includes(name)) throw new TypeError(`setDbLimits: there is no limit "${name}"`);
    if (value === undefined) continue;
    if (!Number.isSafeInteger(value) || value < 1 || value > MAX_LIMIT) {
      throw new TypeError(`setDbLimits: ${name} must be a whole number from 1 to ${MAX_LIMIT}`);
    }
  }
  const state = shared();
  if (state.limits) throw new TypeError('setDbLimits: the limits of this process are set already');
  if (state.used) {
    throw new TypeError('setDbLimits: call it before the first database connection of the process');
  }
  state.limits = Object.freeze({ ...limits });
}

/** The limits of the process, or null when `setDbLimits` was not called. */
export function dbLimits(): Readonly<DbLimits> | null {
  return shared().limits;
}

/** `dbLimits`, for a pool about to be made: from now on the limits can no longer be set. */
export function dbLimitsOfNewPool(): Readonly<DbLimits> | null {
  const state = shared();
  state.used = true;
  return state.limits;
}

/** A slot taken for one transaction or statement. */
export interface TakenPlace<C> {
  connection: C;
  /** Runs `fn` so that a transaction opened inside it is known as an inner one. */
  run<T>(fn: () => T): T;
  /** Gives the slot back, once however often it is called. */
  release(): void;
}

/** The connections of one pool among the slots of the process. */
export interface Places<C> {
  /** At most this many slots at once. */
  readonly size: number;
  readonly ended: boolean;
  open(): C;
  /**
   * Asks for a slot. `taken` rejects with `TenantBusyError` when none came free in time, and with
   * a plain error at once where waiting could never end; `withdraw` leaves the line.
   */
  take(): { taken: Promise<TakenPlace<C>>; withdraw(): void };
  /**
   * Closes its connections, those in use once given back or after `timeout` seconds. Those that
   * wait still get one, but with 0: then they are refused at once, as nobody wants their answer.
   */
  end(timeout: number): Promise<void>;
}

/** How long an idle connection that makes room may take to close, in seconds. */
const CLOSE_SECONDS = 5;

const ignore = (): void => {};

const noConnectionLeft = (): Error =>
  new Error(
    'no database connection is left for a transaction inside another one (setDbLimits, tenantConnections)',
  );

const poolEnded = (): Error =>
  Object.assign(new Error('the database pool has ended'), { code: 'CONNECTION_ENDED' });

/** Whether one more of its kind may have one of `max` slots: the outer ones leave the last. */
function hasRoom(slots: readonly Slot[], max: number, inner: boolean): boolean {
  let used = 0;
  let outer = 0;
  for (const slot of slots) {
    if (slot.use !== null) used += 1;
    if (slot.use === 'outer') outer += 1;
  }
  return used < max && (inner || outer < Math.max(1, max - 1));
}

/** The slot for `owner`: a free one of its own, else a new or empty one, else the longest unused. */
function pickSlot(state: Shared, max: number, owner: Places<Closable>): Slot {
  const free = state.slots.filter((slot) => slot.use === null);
  const own = free.filter((slot) => slot.owner === owner).sort((a, b) => b.usedAt - a.usedAt)[0];
  if (own) return own;
  const empty = free.find((slot) => slot.owner === null);
  if (empty) return empty;
  if (state.slots.length < max) {
    const slot: Slot = { owner: null, connection: null, closing: null, use: null, usedAt: 0 };
    state.slots.push(slot);
    return slot;
  }
  return free.sort((a, b) => a.usedAt - b.usedAt)[0] as Slot;
}

/** Hands free slots to those who wait: the inner ones first, each line in order of arrival. */
function serve(state: Shared): void {
  const max = state.limits?.tenantConnections as number;
  for (const line of [state.inner, state.outer]) {
    let at = 0;
    while (at < line.length) {
      const { owner, inner, grant } = line[at] as Waiter;
      if (!hasRoom(state.slots, max, inner)) break;
      const own = state.slots.filter((slot) => slot.owner === owner);
      if (!hasRoom(own, owner.size, inner)) {
        // Its database has all the connections it may have: those behind it do not wait for that.
        at += 1;
        continue;
      }
      line.splice(at, 1);
      const slot = pickSlot(state, max, owner);
      if (slot.owner !== owner && slot.connection) {
        slot.closing = slot.connection.end({ timeout: CLOSE_SECONDS }).catch(ignore);
        slot.connection = null;
      }
      slot.owner = owner;
      slot.use = inner ? 'inner' : 'outer';
      grant(slot);
    }
  }
}

/** Closes the connection of a slot nobody has; the slot is free again once it has closed. */
async function vacate(state: Shared, slot: Slot, timeout: number): Promise<void> {
  const { connection } = slot;
  slot.use = 'closing';
  slot.connection = null;
  await connection?.end({ timeout }).catch(ignore);
  slot.owner = null;
  slot.use = null;
  serve(state);
}

function giveBack(state: Shared, slot: Slot): void {
  state.uses += 1;
  slot.usedAt = state.uses;
  if (slot.owner?.ended) {
    void vacate(state, slot, CLOSE_SECONDS);
    return;
  }
  if (!slot.connection) slot.owner = null;
  slot.use = null;
  serve(state);
}

/** Waits for `closing` until `until` (`performance.now()`); whether it has closed by then. */
async function closedBy(closing: Promise<void>, until: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), Math.max(0, until - performance.now()));
  });
  try {
    return await Promise.race([closing.then(() => true as const), late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The nearest of those around the caller that has a slot now. Those that gave theirs back are left
 * out, so work that starts its own successor again and again keeps no chain of them.
 */
function holderAround(state: Shared): Holder | undefined {
  let at = state.holders?.getStore();
  while (at && !at.holding) at = at.parent;
  return at;
}

/** How many have a slot now, from `holder` outwards. */
function countHolding(holder: Holder | undefined): number {
  let count = 0;
  for (let at = holder; at; at = at.parent) if (at.holding) count += 1;
  return count;
}

/**
 * The connections of one database pool of a process with `tenantConnections`: `size` at most,
 * each opened by `open`, which makes a driver's pool of one connection.
 */
export function connectionPlaces<C extends Closable>(size: number, open: () => C): Places<C> {
  const state = shared();
  const max = state.limits?.tenantConnections as number;
  state.holders ??= new AsyncLocalStorage<Holder>();
  const { holders } = state;
  let ended = false;
  /** Whether it ended with no time left: no connection is opened any more. */
  let cut = false;
  /** Lets each of its own that waits in a line leave it. */
  const waiting = new Set<(error: Error) => void>();

  /** The slot with its connection, once what it held before has closed. */
  const ready = async (slot: Slot, until: number): Promise<C> => {
    if (slot.closing) {
      const { closing } = slot;
      if (!(await closedBy(closing, until))) {
        void closing.then(() => {
          slot.closing = null;
          giveBack(state, slot);
        });
        throw new TenantBusyError();
      }
      slot.closing = null;
    }
    try {
      if (cut) throw poolEnded();
      slot.connection ??= open();
    } catch (error) {
      giveBack(state, slot);
      throw error;
    }
    return slot.connection as C;
  };

  const places: Places<C> = {
    size: Math.min(size, max),
    get ended() {
      return ended;
    },
    open,
    take() {
      if (ended) return { taken: Promise.reject(poolEnded()), withdraw: ignore };
      const parent = holderAround(state);
      const around = countHolding(parent);
      const line = around > 0 ? state.inner : state.outer;
      const waitMs = tenantWorkWaitMs();
      const until = performance.now() + waitMs;
      let leave: (error: Error) => void = ignore;
      const granted = new Promise<Slot>((resolve, reject) => {
        // A process with one connection has it in use by the outer one: waiting would never end.
        if (around > 0 && max === 1) return reject(noConnectionLeft());
        let timer: ReturnType<typeof setTimeout> | undefined;
        const waiter: Waiter = {
          owner: places,
          inner: around > 0,
          grant(slot) {
            clearTimeout(timer);
            waiting.delete(leave);
            resolve(slot);
          },
        };
        leave = (error) => {
          const at = line.indexOf(waiter);
          if (at === -1) return;
          line.splice(at, 1);
          clearTimeout(timer);
          waiting.delete(leave);
          reject(error);
        };
        waiting.add(leave);
        line.push(waiter);
        serve(state);
        if (!line.includes(waiter)) return;
        if (around > 1) leave(noConnectionLeft());
        else timer = setTimeout(() => leave(new TenantBusyError()), waitMs);
      });
      const taken = granted.then(async (slot): Promise<TakenPlace<C>> => {
        const connection = await ready(slot, until);
        const holder: Holder = { parent, holding: true };
        return {
          connection,
          run: (fn) => holders.run(holder, fn),
          release() {
            if (!holder.holding) return;
            holder.holding = false;
            giveBack(state, slot);
          },
        };
      });
      return { taken, withdraw: () => leave(new Error('the wait for a connection was given up')) };
    },
    async end(timeout) {
      ended = true;
      if (timeout === 0) {
        cut = true;
        for (const leave of [...waiting]) leave(poolEnded());
      }
      const own = state.slots.filter((slot) => slot.owner === places && slot.use !== 'closing');
      await Promise.all(
        own.map((slot) =>
          slot.use === null
            ? vacate(state, slot, timeout)
            : slot.connection?.end({ timeout }).catch(ignore),
        ),
      );
    },
  };
  return places;
}
