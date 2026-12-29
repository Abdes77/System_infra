// The runner of the reading process for hostile files: node-runner.ts, with the network closed and
// told (no-network.ts), and with what the processes say about their own work.
import { existsSync, readFileSync } from 'node:fs';
import { type NodeRunner, nodeRunner } from './node-runner.ts';

/** What one process did. */
export interface Watched {
  /** Milliseconds of each stretch that `maxPageMs` covers and that came to its end: opening a PDF,
   * a page of it, a drawing, or the whole of a format without pages. */
  stretches: number[];
  /** The most resident memory it ever had, in MB, when it answered; null for one that was ended. */
  peak: number | null;
  /** The ways out it tried. */
  calls: string[];
}

const TOLD =
  /\{"type":"(?:(done|failed)"|page"|format","format":"(\w+)"|network","call":"([\w.]+)")/g;
/** One less than the longest thing that is looked for; what is cut by the end of a chunk. */
const CARRY = 80;

function peakOf(pid: number): number | null {
  try {
    const kB = /^VmHWM:\s+(\d+) kB$/m.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))?.[1];
    return kB === undefined ? null : Number(kB) / 1_024;
  } catch {
    return null; // not Linux
  }
}

/** The processes it starts, in their order, are in `watched`. */
export function watchedRunner(flags: string[] = []): NodeRunner & { watched: Watched[] } {
  const trap = new URL('./no-network.ts', import.meta.url).href;
  const inner = nodeRunner({ flags: ['--import', trap, ...flags] });
  const watched: Watched[] = [];
  return {
    pids: inner.pids,
    watched,
    start(input) {
      const process = inner.start(input);
      const pid = inner.pids.at(-1) ?? 0;
      const one: Watched = { stretches: [], peak: null, calls: [] };
      watched.push(one);
      let since: number | null = null;
      let isPdf = false;
      let before = '';
      const look = (chunk: Uint8Array): void => {
        // The quotes of a text of the document have a backslash before them.
        const text = before + Buffer.from(chunk).toString('latin1');
        for (const { index, 0: all, 1: end, 2: format, 3: call } of text.matchAll(TOLD)) {
          if (index + all.length <= before.length) continue; // seen already
          if (call) one.calls.push(call);
          else if (format) isPdf = format === 'pdf';
          else if (since !== null && (end || isPdf)) {
            const now = performance.now();
            one.stretches.push(now - since);
            since = end ? null : now;
          }
          if (end) one.peak = peakOf(pid);
        }
        before = text.slice(-CARRY);
      };
      return {
        ...process,
        send(bytes) {
          since ??= performance.now();
          return process.send(bytes);
        },
        onData: (listener) =>
          process.onData((chunk) => {
            look(chunk);
            listener(chunk);
          }),
      };
    },
  };
}

/** Whether a process that this one started is still there. The system gives an id again: with the
 * other test files beside this one it goes through all of its 32,768 in about a minute, threads
 * counted, so what has the id now must also be a child of this process. */
export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  try {
    // `<id> (<name>) <state> <id of the parent>`; a name can hold anything.
    const said = readFileSync(`/proc/${pid}/stat`, 'latin1');
    return Number(said.slice(said.lastIndexOf(')') + 2).split(' ')[1]) === process.pid;
  } catch {
    return !existsSync('/proc'); // gone since, or not Linux
  }
}
