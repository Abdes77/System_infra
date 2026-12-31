// A runner that keeps its processes: `readDocument` ends the process of each document, and here the
// next document goes to one that has answered the last whole. So a test file can read many documents
// through the public entry without a start for each. The processes are those of node-runner.ts.
// Production starts a process for every job and ends it after; the shared one here saves test time
// only, and fresh.test.ts holds that one document cannot change how the next is read.
import { writeFrame } from '../src/process/frames.ts';
import type { ReaderProcess } from '../src/types.ts';
import { type NodeRunner, nodeRunner } from './node-runner.ts';

/** The last frame of an answer that is whole. */
const DONE = '{"type":"done"}';
const READY = writeFrame({ type: 'ready' });

type End = { reason: 'ended' | 'memory' };

/** One process, and the caller it has now. */
class Kept {
  readonly #process: ReaderProcess;
  readonly maxMemory: number;
  /** How its last output ends. */
  #tail = '';
  #isReady = false;
  #onData: ((bytes: Uint8Array) => void) | null = null;
  #onEnd: ((end: End) => void) | null = null;
  readonly ended: Promise<void>;
  isGone = false;

  constructor(process: ReaderProcess, maxMemory: number) {
    this.#process = process;
    this.maxMemory = maxMemory;
    process.onData((bytes) => {
      this.#isReady = true;
      this.#tail = (this.#tail + Buffer.from(bytes).toString('latin1')).slice(-DONE.length);
      this.#onData?.(bytes);
    });
    this.ended = new Promise((over) => {
      process.onEnd((end) => {
        this.isGone = true;
        this.#leave(end);
        over();
      });
    });
  }

  #leave(end: End): void {
    const onEnd = this.#onEnd;
    this.#onData = null;
    this.#onEnd = null;
    onEnd?.(end);
  }

  kill(): void {
    this.#process.kill();
  }

  /** What a caller sees of it; `release` is told when it can take another document. */
  lend(release: () => void): ReaderProcess {
    let isMine = true;
    this.#tail = '';
    return {
      send: (bytes) => this.#process.send(bytes),
      onData: (listener) => {
        this.#onData = listener;
        // One that is new says so itself.
        if (this.#isReady) setImmediate(() => isMine && READY.forEach(listener));
      },
      pause: () => this.#process.pause(),
      resume: () => this.#process.resume(),
      onEnd: (listener) => {
        this.#onEnd = listener;
      },
      kill: () => {
        if (!isMine) return;
        isMine = false;
        if (this.isGone || this.#tail !== DONE) return this.kill();
        this.#process.resume();
        this.#leave({ reason: 'ended' });
        release();
      },
    };
  }
}

/** With the ids of all it started. */
export interface KeptRunner extends NodeRunner {
  /** Ends them all. */
  close(): Promise<void>;
}

/** `options` as nodeRunner takes them. */
export function keptRunner(options?: Parameters<typeof nodeRunner>[0]): KeptRunner {
  const runner = nodeRunner(options);
  const all: Kept[] = [];
  const free: Kept[] = [];
  return {
    pids: runner.pids,
    start(input) {
      const at = free.findIndex((one) => !one.isGone && one.maxMemory === input.maxMemory);
      let kept = at < 0 ? undefined : free.splice(at, 1)[0];
      if (!kept) {
        kept = new Kept(runner.start(input), input.maxMemory);
        all.push(kept);
      }
      const one = kept;
      return one.lend(() => free.push(one));
    },
    async close() {
      for (const one of all) one.kill();
      await Promise.all(all.map(({ ended }) => ended));
    },
  };
}
