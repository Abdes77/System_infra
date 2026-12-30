// The one way of the door, and of whoever counts strangers, to `platform.door_marks` (Q45.1806).
// `countDoor` counts under an HMAC of the key it is given, so a key may hold a mail address and
// the table never does. That HMAC's own key comes from `SITES_SIGNING_KEY`, or without it from the
// app's `AUTH_SECRET` (./keys.ts): the same thing is counted together only by apps with the same
// secret, and the client app and the sites' app each have counters of their own.
//
// Strangers share the platform pool (4 connections) with the lookup of hosts and the sign-in. So
// at most 2 statements of the door run at once in a process, a cancelled one counting until its
// connection is given back, and at most 100 wait for a turn. All statements of one sending have
// 1.5 s together, the waiting included: under the 2 s of the site app's role. Whatever goes wrong
// is `DoorUnavailable`, and nothing is let through uncounted.
import { type DoorCount, type PlatformApi, PlatformTimeout, platformApi } from '@erp/db';
import type { DoorRule } from './counters.ts';
import { counterKey, mac } from './keys.ts';

/** What all statements of one sending may take together, in milliseconds. */
export const TABLE_MS = 1_500;
const MAX_RUNNING = 2;
const MAX_WAITING = 100;
/** The longest window `door_count` takes. */
export const MAX_WINDOW_SECONDS = 86_400;

/** `window` in seconds; `max` holds in one window, which starts with its first count. */
export interface WindowRule {
  window: number;
  max: number;
}
export interface DoorDecision {
  /** Whether this one is still within `max`. */
  allowed: boolean;
  /** How many there were in the window, this one included. */
  count: number;
  /** Whole seconds until the window ends; null when allowed. */
  retryAfter: number | null;
}
/**
 * As the door reads it: also the seconds left when allowed, where they are known, and the time
 * (ms) at which the window ends as the table has it, the same for everybody who counts there.
 */
export type Counted = DoorDecision & { left?: number; ends?: number };
export type CountMark = (key: string, rule: WindowRule) => Promise<Counted>;

export interface Counter {
  key: string;
  rule: WindowRule;
}
/**
 * Counts one counter after the other while each holds: one answer for each that was counted, the
 * last of them the first over its limit, if there is one. What many share comes last.
 */
export type CountMarks = (counters: readonly Counter[]) => Promise<Counted[]>;

/** Notes that the ticket `id` was used, until `until`; false when it was noted before. */
export type UseTicket = (id: string, until: Date) => Promise<boolean>;

/** For tests and the measurement. */
export interface DoorDeps {
  now?: () => number;
  env?: NodeJS.ProcessEnv;
  /** In place of `DOOR_RULES` and `CALLER_KEEPS` (./rules.ts). */
  rules?: readonly DoorRule[];
  keeps?: Readonly<Record<string, string>>;
  /** In place of the table; gets the key as the caller named it. */
  count?: CountMark;
  /** In place of the table. */
  use?: UseTicket;
  /** How long the body may take to arrive, in milliseconds. */
  bodyMs?: number;
}

/**
 * The table did not answer in time, failed, or too many wait for it: nothing may be let through.
 * The message names the kind of failure and never a key, an address or a host.
 */
export class DoorUnavailable extends Error {
  readonly code = 'door_unavailable';
  constructor(why: string) {
    super(`the door cannot count: ${why}`);
    this.name = 'DoorUnavailable';
  }
}

/** What is safe to name of a failure: its code or its kind, never its text, which may hold a key. */
export function kindOf(error: unknown): string {
  const { code, name } = (error ?? {}) as { code?: unknown; name?: unknown };
  const plain = (v: unknown): v is string => typeof v === 'string' && /^\w{1,64}$/.test(v);
  return plain(code) ? code : plain(name) ? name : 'error';
}

const TOO_LATE = 'no answer in time';
let running = 0;
/** Who waits for a turn, the longest first. */
const waiting = new Set<() => void>();

function endTurn(): void {
  for (const next of waiting) {
    waiting.delete(next);
    // The turn is handed on, so `running` stays.
    next();
    return;
  }
  running -= 1;
}

function takeTurn(ms: number): Promise<void> {
  if (running < MAX_RUNNING) {
    running += 1;
    return Promise.resolve();
  }
  if (waiting.size >= MAX_WAITING) return Promise.reject(new DoorUnavailable('too many wait'));
  return new Promise((done, fail) => {
    const go = (): void => {
      clearTimeout(late);
      done();
    };
    const late = setTimeout(() => {
      waiting.delete(go);
      fail(new DoorUnavailable(TOO_LATE));
    }, ms);
    waiting.add(go);
  });
}

const platform = platformApi();

function decided(row: DoorCount, rule: WindowRule): Counted {
  const allowed = row.count <= rule.max;
  const left = Math.max(0, Math.ceil((row.expiresAt.getTime() - Date.now()) / 1000));
  const ends = row.expiresAt.getTime();
  return { allowed, count: row.count, retryAfter: allowed ? null : left, left, ends };
}

/** `count` for several counters, a call for each. */
export const oneByOne =
  (count: CountMark): CountMarks =>
  async (counters) => {
    const counted: Counted[] = [];
    for (const { key, rule } of counters) {
      const one = await count(key, rule);
      counted.push(one);
      if (!one.allowed) break;
    }
    return counted;
  };

/** Runs one statement of the door, which ends by `until` (`performance.now()`) or throws. */
async function askTable<T>(
  until: number,
  ask: (api: PlatformApi, limitMs: number) => Promise<T>,
): Promise<T> {
  const left = (): number => Math.max(0, Math.floor(until - performance.now()));
  await takeTurn(left());
  let released: Promise<void> | undefined;
  try {
    const limitMs = left();
    if (limitMs === 0) throw new DoorUnavailable(TOO_LATE);
    return await ask(platform, limitMs);
  } catch (error) {
    if (error instanceof DoorUnavailable) throw error;
    if (error instanceof PlatformTimeout) {
      released = error.released;
      throw new DoorUnavailable(TOO_LATE);
    }
    throw new DoorUnavailable(kindOf(error));
  } finally {
    if (released) void released.then(endTurn);
    else endTurn();
  }
}

/** The table for one sending: the time runs from its first statement, for all of them. */
export function doorTable(env?: NodeJS.ProcessEnv): {
  count: CountMark;
  /** In one statement, which counts all of them or, when it fails, none. */
  countAll: CountMarks;
  use: UseTicket;
} {
  let until: number | undefined;
  const ask = <T>(statement: (api: PlatformApi, limitMs: number) => Promise<T>): Promise<T> => {
    until ??= performance.now() + TABLE_MS;
    return askTable(until, statement);
  };
  const storedKey = (key: string): string => mac(counterKey(env), [key]).toString('hex');
  return {
    count: async (key, rule) => {
      const stored = storedKey(key);
      const row = await ask((api, ms) => api.door_count(stored, rule.window, ms));
      if (row === null) throw new DoorUnavailable('the count was refused');
      return decided(row, rule);
    },
    countAll: async (counters) => {
      const asked = counters.map(({ key, rule }) => ({
        key: storedKey(key),
        seconds: rule.window,
        max: rule.max,
      }));
      const rows = await ask((api, ms) => api.door_count_all(asked, ms));
      const counted = rows.map((row, i) => decided(row, (counters[i] as Counter).rule));
      // Fewer than asked for only behind one that is over: else something was not counted.
      if (counted.length < counters.length && counted.at(-1)?.allowed !== false) {
        throw new DoorUnavailable('the count was refused');
      }
      return counted;
    },
    // The id as it is: a random number that names nobody, and the clean goes by its end.
    use: (id, end) => ask((api, ms) => api.door_use(id, end, ms)),
  };
}

/** The counts of `doorTable` alone. */
export const countMarks = (env?: NodeJS.ProcessEnv): CountMark => doorTable(env).count;

export const isWhole = (value: number, from: number, to = Number.MAX_SAFE_INTEGER): boolean =>
  Number.isSafeInteger(value) && value >= from && value <= to;
export const isWindow = (seconds: number): boolean => isWhole(seconds, 1, MAX_WINDOW_SECONDS);

/**
 * Counts one more under `key` and says whether it is within the rule. The key names what is
 * counted and for whom (`form-mail:<site>:<address>`); start it with a word of your own. Throws
 * `DoorUnavailable` when the table cannot be asked: then do not do what was to be counted. Without
 * `SITES_SIGNING_KEY` and `AUTH_SECRET` it throws an error that names both.
 */
export async function countDoor(
  key: string,
  rule: WindowRule,
  deps: DoorDeps = {},
): Promise<DoorDecision> {
  if (typeof key !== 'string' || key.trim() === '') {
    throw new TypeError('countDoor: the key must be a text that is not blank');
  }
  if (!isWindow(rule.window) || !isWhole(rule.max, 1)) {
    throw new TypeError(
      `countDoor: the window must be 1 to ${MAX_WINDOW_SECONDS} seconds, max a whole number from 1`,
    );
  }
  const { allowed, count, retryAfter } = await (deps.count ?? countMarks(deps.env))(key, rule);
  return { allowed, count, retryAfter };
}
