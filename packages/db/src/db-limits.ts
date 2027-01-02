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
// A database that says nothing must not take the slots of the others, so with `statementMs` as well
// (without it nobody gives up on a silent database, and nothing of this applies):
// - Until a database has answered since it was last asked, it gets no further slot: those behind its
//   next one in the line go first. One that answers does so within a round trip.
// - One that gave no answer on a new connection within the limit is not asked for a second
//   (silence.ts): who comes for it is told the same error at once. Then one question asks for all,
//   and of all such databases one at a time. The first answer ends it. One that refuses is no such
//   database.
// - One that falls silent while it has slots keeps them for the limit of what was last sent, and no
//   longer (`answersUntil` of tenant-db.ts). Until then it may as well be slow.
//
// The state lives on `globalThis` under a `Symbol.for` key, as that of tenant-work.ts does, so a
// second copy of this package in one process (an online step) shares the limits and the slots.
import { AsyncLocalStorage } from 'node:async_hooks';
import { SILENCE_REST_MS, type Silence, sameAgain } from './silence.ts';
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
  /** When who has it got it, or later when its database fell silent (`performance.now()`). */
  askedAt: number;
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
  /** The one question to a silent database that is under way, whichever database it is. */
  testing: object | null;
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
    testing: null,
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
 * before the first connection of the process (the check of `assertSafeDbRole` does not count: its
 * connections are its own, as many at once as `tenantConnections` and no more);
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
  readonly connection: C;
  /** Whether nobody used the connection before. */
  readonly fresh: boolean;
  /** Closes the connection, which gave no answer, and takes a new one in the same slot. */
  renew(): void;
  /** Runs `fn` so that a transaction opened inside it is known as an inner one. */
  run<T>(fn: () => T): T;
  /** Notes that the database answered. */
  heard(): void;
  /**
   * Notes that the database gave no answer within the limit, and closes the connection. That is all
   * when only this connection may be dead: it was used before, or somebody else got an answer.
   */
  silent(error: Error): void;
  /** Gives the slot back, once however often it is called. */
  release(): void;
}

/** The connections of one pool among the slots of the process. */
export interface Places<C> {
  /** At most this many slots at once. */
  readonly size: number;
  readonly ended: boolean;
  /** When the database last answered (`performance.now()`). */
  readonly heardAt: number;
  open(): C;
  /**
   * Asks for a slot. `taken` rejects with `TenantBusyError` when none came free in time, with a
   * plain error at once where waiting could never end, and with the last one of a silent database
   * while it is left alone; `withdraw` leaves the line.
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

/**
 * `CLOSE_SECONDS`, or half of `statementMs` when that is shorter: whoever gets the slot waits for the
 * close, which a silent database does not answer.
 */
const closeSeconds = (state: Shared): number =>
  Math.min(CLOSE_SECONDS, (state.limits?.statementMs ?? Number.POSITIVE_INFINITY) / 2000);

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
    const slot: Slot = {
      owner: null,
      connection: null,
      closing: null,
      use: null,
      usedAt: 0,
      askedAt: 0,
    };
    state.slots.push(slot);
    return slot;
  }
  return free.sort((a, b) => a.usedAt - b.usedAt)[0] as Slot;
}

/**
 * Whether a database has said nothing since one of those that have its slots got theirs. One that
 * waits for the last connection of its slot to close has not asked it yet.
 */
const isAwaited = (state: Shared, own: readonly Slot[], { heardAt }: Places<Closable>): boolean =>
  state.limits?.statementMs !== undefined &&
  own.some(
    ({ use, askedAt, closing }) =>
      (use === 'outer' || use === 'inner') && closing === null && askedAt > heardAt,
  );

/** Hands free slots to those who wait: the inner ones first, each line in order of arrival. */
function serve(state: Shared): void {
  const max = state.limits?.tenantConnections as number;
  for (const line of [state.inner, state.outer]) {
    let at = 0;
    while (at < line.length) {
      const { owner, inner, grant } = line[at] as Waiter;
      if (!hasRoom(state.slots, max, inner)) break;
      const own = state.slots.filter((slot) => slot.owner === owner);
      if (!hasRoom(own, owner.size, inner) || isAwaited(state, own, owner)) {
        // Its database has all the connections it may have now: those behind it do not wait for that.
        at += 1;
        continue;
      }
      line.splice(at, 1);
      const slot = pickSlot(state, max, owner);
      if (slot.owner !== owner && slot.connection) {
        slot.closing = slot.connection.end({ timeout: closeSeconds(state) }).catch(ignore);
        slot.connection = null;
      }
      slot.owner = owner;
      slot.askedAt = performance.now();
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
  let heardAt = Number.NEGATIVE_INFINITY;
  let silence: Silence | null = null;
  /** Lets each of its own that waits in a line leave it. */
  const waiting = new Set<(error: Error) => void>();

  /** Closes the connection of a slot without waiting for the server. */
  const drop = (slot: Slot): void => {
    void slot.connection?.end({ timeout: 0 }).catch(ignore);
    slot.connection = null;
  };

  const fallSilent = (error: Error): void => {
    const now = performance.now();
    silence = { error, until: now + SILENCE_REST_MS };
    for (const slot of state.slots) {
      if (slot.owner !== places || slot.use === 'closing') continue;
      // Those that asked it before and still wait count as unanswered again.
      if (slot.use !== null) slot.askedAt = now;
      else {
        drop(slot);
        slot.owner = null;
      }
    }
    for (const leave of [...waiting]) leave(sameAgain(silence));
  };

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
      // Only now is its database asked.
      slot.askedAt = performance.now();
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
    get heardAt() {
      return heardAt;
    },
    open,
    take() {
      const refused = (error: Error) => ({ taken: Promise.reject(error), withdraw: ignore });
      if (ended) return refused(poolEnded());
      /** This question, if it tests a silent database; a later test of the same one is another. */
      let test: object | null = null;
      if (silence) {
        if (state.testing || performance.now() < silence.until) return refused(sameAgain(silence));
        test = {};
        state.testing = test;
      }
      const tested = (): void => {
        if (test && state.testing === test) state.testing = null;
      };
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
        const before = slot.connection;
        let connection = await ready(slot, until);
        let fresh = connection !== before;
        const holder: Holder = { parent, holding: true };
        return {
          get connection() {
            return connection;
          },
          get fresh() {
            return fresh;
          },
          renew() {
            drop(slot);
            // The ended one stays, and refuses what is asked of it.
            if (cut) return;
            connection = open();
            slot.connection = connection;
            fresh = true;
          },
          run: (fn) => holders.run(holder, fn),
          heard() {
            heardAt = performance.now();
            silence = null;
            tested();
            serve(state);
          },
          silent(error) {
            if (!holder.holding) return;
            // The driver opens a connection anew when it had closed the last one, being idle.
            const opened = fresh || (error as { code?: unknown }).code === 'CONNECT_TIMEOUT';
            const alone = slot.askedAt > heardAt;
            drop(slot);
            if (opened && alone) fallSilent(error);
          },
          release() {
            if (!holder.holding) return;
            holder.holding = false;
            tested();
            giveBack(state, slot);
          },
        };
      });
      taken.catch(tested);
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
