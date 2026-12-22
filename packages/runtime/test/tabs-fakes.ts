// The tabs of one page as the tests simulate them: a lock manager and channels that behave like the
// browser's where it matters: one holder per name with queued requests and abortable waits, and
// messages delivered a task later to every other instance of the name (never back to the sender),
// as a structured clone.
import type { FeedLocks } from '../src/data/feed.ts';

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

/** `BroadcastChannel`: a message reaches every other open instance of the name a task later. */
export class FakeChannel {
  static open = new Map<string, Set<FakeChannel>>();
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
      setTimeout(() => {
        if (other.closed) return;
        for (const listener of other.listeners) {
          listener(new MessageEvent('message', { data: structuredClone(data) }));
        }
      }, 0);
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
