// The tabs of one page as the tests simulate them: a lock manager and channels that behave like the
// browser's where it matters: one holder per name with queued requests and abortable waits, and
// messages delivered a task later to every other instance of the name (never back to the sender),
// as a structured clone, in the order in which they were posted. `idle` waits for what a fake clock
// does not drive.
import type { FeedLocks } from '../src/data/feed.ts';
import type { Connection, ConnectionState } from '../src/offline/connection.ts';

type Grant = {
  name: string;
  callback: (lock: unknown) => Promise<void> | undefined;
  signal: AbortSignal | undefined;
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
  onAbort?: () => void;
};

/** `navigator.locks`: one holder per name, the others wait in order; a wait can be aborted. */
export class FakeLocks implements FeedLocks {
  readonly holders = new Map<string, Grant>();
  readonly queues = new Map<string, Grant[]>();
  /** Every grant, in order: the name and the tab that held it. */
  readonly granted: { name: string; tab: string }[] = [];
  /** The tab whose request is being made (set by the test's tab around its calls). */
  current = '';

  request(
    name: string,
    options: { signal?: AbortSignal },
    callback: (lock: unknown) => Promise<void> | undefined,
  ): Promise<unknown> {
    const tab = this.current;
    return new Promise((resolve, reject) => {
      const signal = options.signal;
      if (signal?.aborted) {
        reject(new DOMException('aborted', 'AbortError'));
        return;
      }
      const grant: Grant = {
        name,
        callback: (lock) => {
          this.granted.push({ name, tab });
          return callback(lock);
        },
        signal,
        resolve,
        reject,
      };
      if (signal) {
        grant.onAbort = () => {
          const queue = this.queues.get(name) ?? [];
          const at = queue.indexOf(grant);
          if (at < 0) return;
          queue.splice(at, 1);
          reject(new DOMException('aborted', 'AbortError'));
        };
        signal.addEventListener('abort', grant.onAbort);
      }
      const queue = this.queues.get(name) ?? [];
      queue.push(grant);
      this.queues.set(name, queue);
      this.next(name);
    });
  }

  holds(name: string): boolean {
    return this.holders.has(name);
  }

  private next(name: string): void {
    if (this.holders.has(name)) return;
    const grant = this.queues.get(name)?.shift();
    if (!grant) return;
    if (grant.onAbort) grant.signal?.removeEventListener('abort', grant.onAbort);
    this.holders.set(name, grant);
    // Granted in a later task, as the browser does.
    setTimeout(() => {
      void Promise.resolve()
        .then(() => grant.callback({ name }))
        .then(
          (value) => {
            this.holders.delete(name);
            grant.resolve(value);
            this.next(name);
          },
          (error: unknown) => {
            this.holders.delete(name);
            grant.reject(error);
            this.next(name);
          },
        );
    }, 0);
  }
}

/**
 * `BroadcastChannel`: a message reaches every other open instance of the name a task later, after
 * every message posted before it.
 */
export class FakeChannel {
  static open = new Map<string, Set<FakeChannel>>();
  /**
   * What was posted to this instance and has not arrived. Each task delivers the first of them, not
   * the one it was made for: the fake clock runs a timer of 0 ms set between two ticks before one
   * set during the tick (which counts as 1 ms), though the latter was set first.
   */
  private readonly inbox: unknown[] = [];
  private readonly listeners = new Set<(event: MessageEvent) => void>();
  private closed = false;

  constructor(readonly name: string) {
    const set = FakeChannel.open.get(name) ?? new Set();
    set.add(this);
    FakeChannel.open.set(name, set);
  }

  postMessage(message: unknown): void {
    if (this.closed) throw new DOMException('closed', 'InvalidStateError');
    const data = structuredClone(message);
    for (const other of FakeChannel.open.get(this.name) ?? []) {
      if (other === this) continue;
      other.inbox.push(structuredClone(data));
      setTimeout(() => other.deliver(), 0);
    }
  }

  private deliver(): void {
    const data = this.inbox.shift();
    if (this.closed) return;
    for (const listener of this.listeners) {
      listener(new MessageEvent('message', { data: structuredClone(data) }));
    }
  }

  addEventListener(type: string, listener: (event: MessageEvent) => void): void {
    if (type === 'message') this.listeners.add(listener);
  }

  close(): void {
    this.closed = true;
    FakeChannel.open.get(this.name)?.delete(this);
  }
}

/** The page's connection, as the test sets it. */
export function fakeConnection(state: ConnectionState) {
  const listeners = new Set<(state: ConnectionState) => void>();
  let current = state;
  const set = (next: ConnectionState) => {
    if (next === current) return;
    current = next;
    for (const listener of [...listeners]) listener(next);
  };
  const connection: Connection = {
    state: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    reportFailure(error) {
      // As the real one: only a request that ended without an answer says so.
      if (error instanceof TypeError) set('offline');
    },
    reportAnswer: () => {},
    stop: () => {},
  };
  return { ...connection, set };
}

/** How many turns of the event loop in a row nothing may be under way for `idle` to resolve. */
const IDLE_TURNS = 80;

let sealing = 0;
let watched = false;

/**
 * Counts the Web Crypto calls under way from here on. They run in threads of their own and end in
 * real time: on a busy machine any number of turns later. Everything else the device stores wait
 * for (fake-indexeddb, promises) goes on by turns.
 */
export function watchCrypto(): void {
  if (watched) return;
  watched = true;
  const subtle = Object.getPrototypeOf(crypto.subtle) as Record<string, unknown>;
  for (const name of ['encrypt', 'decrypt', 'digest', 'generateKey', 'importKey']) {
    const real = subtle[name] as (...args: unknown[]) => Promise<unknown>;
    subtle[name] = function (this: SubtleCrypto, ...args: unknown[]) {
      sealing += 1;
      return real.apply(this, args).finally(() => {
        sealing -= 1;
      });
    };
  }
}

const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

/** Resolves a turn later, once no Web Crypto call is under way (`watchCrypto`). */
export async function cryptoTurn(): Promise<void> {
  do await turn();
  while (sealing > 0);
}

/**
 * Resolves once everything that goes on without the clock has happened: `IDLE_TURNS` turns in a row
 * without a Web Crypto call under way. It is no wait for a time: a busy machine makes it longer.
 */
export async function idle(): Promise<void> {
  for (let calm = 0; calm < IDLE_TURNS; calm += 1) {
    await turn();
    if (sealing > 0) calm = 0;
  }
}
