// The replayer: sends the queue one command at a time while the connection is not `offline`
// (docs/design/part-21.md 2.10, 2.12, 4.1, Q21.8). It calls no API itself: T21C passes `send`
// and `verifyCreate`. The back-off is the queue's (`settle`, `next`); what an answer means is
// `classify`'s; whether to send at all is the connection's.
//
// One loop at a time: `loop` runs while `busy` is false and re-checks the connection, the pause
// and the queue before every pick, so an event that arrives during a send is seen at the next
// pick. Every item is marked `sending` with `markSending` and exactly the item it answered is
// sent; once marked it is either sent and settled or put back, never left `sending`.
import type { RecordRow } from '@erp/records/model';
import { classify } from './classify.ts';
import type { Connection, ConnectionState } from './connection.ts';
import type { OfflineQueue } from './queue.ts';
import { OFFLINE_QUEUE_TEXT } from './texts.ts';
import type { QueueItem, SendOutcome } from './types.ts';

/** A send without an answer for this long is aborted and counts as `retry` (design 2.10). */
export const REPLAY_TIMEOUT_MS = 20_000;

export interface ReplayerOptions {
  queue: OfflineQueue;
  /** Sends one command; the row the server answered (`null` for a remove). Aborts on `signal`. */
  send: (item: QueueItem, signal?: AbortSignal) => Promise<RecordRow | null>;
  /** After an `id_taken` on a create: true when the record exists and was made by this user. */
  verifyCreate: (item: QueueItem) => Promise<boolean>;
  connection: Connection;
  /** Epoch milliseconds (the app passes `Date.now`). */
  now: () => number;
  timeoutMs?: number;
  /** The server took the command; `row` replaces the local one (`null`: none came). */
  onApplied: (item: QueueItem, row: RecordRow | null) => void;
  /** Every final outcome of a send, after the queue stored it. */
  onSettled?: (item: QueueItem, outcome: SendOutcome) => void;
  /** The session ended: the replay stopped; `start()` after the same user signed in again. */
  onAuth: () => void;
  /** A new build is needed: the replay stopped. */
  onRefresh: () => void;
}

export interface Replayer {
  start(): void;
  stop(): void;
  kick(): void;
}

type Timed<T> =
  | { kind: 'answer'; value: T }
  | { kind: 'error'; error: unknown }
  | { kind: 'timeout' };

export function createReplayer(options: ReplayerOptions): Replayer {
  const { queue, send, verifyCreate, connection, now, onApplied, onSettled, onAuth, onRefresh } =
    options;
  const timeoutMs = options.timeoutMs ?? REPLAY_TIMEOUT_MS;
  let running = false;
  let busy = false;
  /** A wake-up (kick, queue change, return, start) came while the loop ran. */
  let woken = false;
  /** The connection just came back: the next pick also takes an item in a `retry` back-off. */
  let reconnected = false;
  /** After a `wait` answer the whole replay rests until then (epoch ms); `kick()` ends it. */
  let pausedUntil: number | null = null;
  let sleep: ReturnType<typeof setTimeout> | undefined;
  let lastState: ConnectionState = connection.state();
  let offQueue: (() => void) | undefined;
  let offConnection: (() => void) | undefined;

  function clearSleep(): void {
    if (sleep !== undefined) clearTimeout(sleep);
    sleep = undefined;
  }

  function sleepUntil(at: number): void {
    clearSleep();
    sleep = setTimeout(
      () => {
        sleep = undefined;
        void loop();
      },
      Math.max(0, at - now()),
    );
  }

  /** The earliest back-off end still ahead among the pending items, if any. */
  function earliestAttempt(at: number): number | null {
    let earliest: number | null = null;
    for (const item of queue.items()) {
      if (item.state !== 'pending' || item.nextAttemptAt === null) continue;
      const time = Date.parse(item.nextAttemptAt);
      if (time > at && (earliest === null || time < earliest)) earliest = time;
    }
    return earliest;
  }

  function call(callback: () => void): void {
    try {
      callback();
    } catch {
      // The caller's own failure is its own: the queue already stored the outcome.
    }
  }

  async function loop(): Promise<void> {
    if (!running) return;
    if (busy) {
      woken = true;
      return;
    }
    busy = true;
    try {
      while (running) {
        woken = false;
        clearSleep();
        if (connection.state() === 'offline') break;
        const at = now();
        if (pausedUntil !== null && pausedUntil > at) {
          sleepUntil(pausedUntil);
          break;
        }
        pausedUntil = null;
        const ignoreBackoff = reconnected;
        reconnected = false;
        const picked = queue.next(at, { ignoreBackoff });
        if (!picked) {
          const wake = earliestAttempt(at);
          if (wake !== null) sleepUntil(wake);
          break;
        }
        const item = await queue.markSending(picked.seq);
        if (!item) continue;
        if (!running || connection.state() === 'offline') {
          // Stopped or offline while it was marked: back to `pending` unsent, no attempt counted.
          await queue.settle(item.seq, { kind: 'refresh' });
          continue;
        }
        await replayOne(item);
      }
    } catch {
      // A storage write failed: the queue is as it was; a kick, a queue change or the
      // connection's return tries again.
    } finally {
      busy = false;
    }
    // Only an exit through a failed write can leave a wake-up unseen; every other exit re-checked.
    if (woken) {
      woken = false;
      void loop();
    }
  }

  /** Runs `run` with an abort signal; answers `timeout` after `timeoutMs` and aborts it. */
  async function timed<T>(run: (signal: AbortSignal) => Promise<T>): Promise<Timed<T>> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<Timed<T>>((resolve) => {
      timer = setTimeout(() => resolve({ kind: 'timeout' }), timeoutMs);
    });
    let answer: Promise<T>;
    try {
      answer = run(controller.signal);
    } catch (error) {
      answer = Promise.reject(error);
    }
    const result = await Promise.race([
      answer.then(
        (value): Timed<T> => ({ kind: 'answer', value }),
        (error: unknown): Timed<T> => ({ kind: 'error', error }),
      ),
      late,
    ]);
    clearTimeout(timer);
    if (result.kind === 'timeout') {
      // Whatever it answers later is ignored: its command id makes the resend safe.
      controller.abort(timeoutError());
      connection.reportFailure(timeoutError());
    }
    return result;
  }

  async function settled(item: QueueItem, outcome: SendOutcome): Promise<void> {
    await queue.settle(item.seq, outcome);
    if (outcome.kind === 'applied') call(() => onApplied(item, outcome.row));
    if (onSettled) call(() => onSettled(item, outcome));
  }

  async function replayOne(item: QueueItem): Promise<void> {
    const began = now();
    const result = await timed((signal) => send(item, signal));
    if (result.kind === 'timeout') {
      await settled(item, { kind: 'retry' });
      return;
    }
    if (result.kind === 'answer') {
      const elapsed = now() - began;
      await settled(item, { kind: 'applied', row: result.value });
      connection.reportAnswer(elapsed);
      return;
    }
    connection.reportFailure(result.error);
    const outcome = classify(result.error, item);
    switch (outcome.kind) {
      case 'verify':
        await verify(item);
        return;
      case 'wait': {
        await settled(item, outcome);
        const stored = queue.items().find((i) => i.seq === item.seq);
        if (stored?.nextAttemptAt) pausedUntil = Date.parse(stored.nextAttemptAt);
        return;
      }
      case 'auth':
      case 'refresh':
        await settled(item, outcome);
        halt();
        call(outcome.kind === 'auth' ? onAuth : onRefresh);
        return;
      default:
        await settled(item, outcome);
    }
  }

  /** `id_taken` on a create: the item stays `sending` until `verifyCreate` decided. */
  async function verify(item: QueueItem): Promise<void> {
    const result = await timed(() => verifyCreate(item));
    if (result.kind === 'answer') {
      if (result.value === true) {
        await settled(item, { kind: 'applied', row: null });
      } else {
        await settled(item, {
          kind: 'refused',
          problem: { code: 'id_taken', message: OFFLINE_QUEUE_TEXT.idTaken },
        });
      }
      return;
    }
    if (result.kind === 'error') connection.reportFailure(result.error);
    await settled(item, { kind: 'retry' });
  }

  function onConnection(state: ConnectionState): void {
    const was = lastState;
    lastState = state;
    if (was === 'offline' && state !== 'offline') {
      reconnected = true;
      void loop();
    }
  }

  function halt(): void {
    running = false;
    reconnected = false;
    pausedUntil = null;
    clearSleep();
    offQueue?.();
    offConnection?.();
    offQueue = undefined;
    offConnection = undefined;
  }

  return {
    start() {
      if (!running) {
        running = true;
        lastState = connection.state();
        offQueue = queue.subscribe(() => void loop());
        offConnection = connection.subscribe(onConnection);
      }
      void loop();
    },
    stop: halt,
    kick() {
      if (!running) return;
      pausedUntil = null;
      void loop();
    },
  };
}

function timeoutError(): DOMException {
  return new DOMException('timeout', 'TimeoutError');
}
