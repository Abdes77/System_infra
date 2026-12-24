// Reads inputs in processes of their own (`worker.ts`) and says for each what it took: a synchronous
// loop cannot stop itself, and memory that is not given back is only seen from outside.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { inputOf, MOST_MB, MOST_MS } from './inputs.ts';
import type { End } from './worker.ts';

const WORKER = fileURLToPath(new URL('./worker.ts', import.meta.url));
/** Below the 512 MB, since a process holds more than its heap. */
const HEAP_MB = 448;
/** What a worker does besides reading, such as making an input, takes far less. */
const MOST_IDLE_MS = 60_000;
/** What Node says before it ends itself. */
const HEAP_IS_FULL = /heap out of memory|heap limit/i;

export interface Reading extends End {
  n: number;
  name: string;
  isOverTime: boolean;
  isOverMemory: boolean;
}

/** What one process said: the reads it ended, and the one it died in. */
interface Run {
  ends: Map<number, End>;
  late: Map<number, string>;
  died?: { n: number; by: 'time' | 'memory' | 'exception'; why: string };
}

function run(what: string, from: number, to: number, killMs: number): Promise<Run> {
  return new Promise((resolve, reject) => {
    const heap = `--max-old-space-size=${HEAP_MB}`;
    const worker = spawn(process.execPath, [heap, WORKER, what, String(from), String(to)]);
    const result: Run = { ends: new Map(), late: new Map() };
    let started: number | undefined;
    let isKilled = false;
    let isFull = false;
    let timer: NodeJS.Timeout | undefined;
    const killIn = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        isKilled = true;
        worker.kill('SIGKILL');
      }, ms);
    };
    killIn(MOST_IDLE_MS);

    const hear = (line: string) => {
      // What was still on its way belongs to the read that was killed.
      if (isKilled) return;
      const [, word, number, rest = ''] = /^(\w+) (\d+) ?(.*)$/s.exec(line) ?? [];
      const n = Number(number);
      if (word === 'start') {
        started = n;
        killIn(killMs);
      } else if (word === 'end') {
        started = undefined;
        result.ends.set(n, JSON.parse(rest) as End);
        killIn(MOST_IDLE_MS);
      } else if (word === 'late') result.late.set(n, rest);
    };
    let unread = '';
    worker.stdout.setEncoding('utf8').on('data', (text: string) => {
      const lines = (unread + text).split('\n');
      unread = lines.pop() ?? '';
      for (const line of lines) hear(line);
    });
    let errors = '';
    worker.stderr.setEncoding('utf8').on('data', (text: string) => {
      errors = (errors + text).slice(-20_000);
      // Its heap is full, and that was the end of the read. The system may now write the memory of the
      // process to a file, which takes seconds on GitHub's machines and is no time of the read.
      if (!isKilled && !isFull && HEAP_IS_FULL.test(errors)) {
        isFull = true;
        clearTimeout(timer);
        worker.kill('SIGKILL');
      }
    });

    worker.on('error', reject);
    worker.on('close', (code, signal) => {
      clearTimeout(timer);
      if (started !== undefined) {
        // Node ends itself with SIGABRT when its heap is full; a SIGKILL not ours is the system's.
        const isOutOfMemory = isFull || signal === 'SIGABRT' || signal === 'SIGKILL';
        const by = isKilled ? 'time' : isOutOfMemory ? 'memory' : 'exception';
        result.died = { n: started, by, why: `the process ended by ${signal ?? `exit ${code}`}` };
      } else if (code !== 0 || !result.ends.size) {
        const why = isKilled ? 'did nothing for a minute' : `ended by ${signal ?? `exit ${code}`}`;
        reject(new Error(`worker ${what} ${from} ${to} ${why}: ${errors.slice(-1_000)}`));
        return;
      }
      resolve(result);
    });
  });
}

/**
 * The reads of the inputs from `from` up to but not `to`, one after another. A read that is killed
 * or dies is counted, and a new process goes on behind it.
 *
 * The peak of a process only rises, so for every file it is at least what that file took. A file
 * at which it passes a ceiling may owe that to the files before it: such a file is read once more in
 * a process of its own, and that peak counts. This is no second try: the first gave no figure for
 * this file alone. Its time is the longer of the two, and a read that was killed is never repeated.
 */
export async function measure(
  what: string,
  from: number,
  to: number,
  killMs = MOST_MS,
): Promise<Reading[]> {
  const readings: Reading[] = [];
  let next = from;
  while (next < to) {
    const { ends, late, died } = await run(what, next, to, killMs);
    const first = next;
    for (const [n, end] of ends) {
      const { name, maxMs, maxPeakMb } = await inputOf(what, n);
      let { ms, peakMb, wrong } = end;
      let threw = end.threw ?? late.get(n);
      let alone: Reading | undefined;
      if (peakMb > maxPeakMb && n !== first) {
        [alone] = await measure(what, n, n + 1, killMs);
        if (!alone) throw new Error(`${name} was not read alone`);
        ms = Math.max(ms, alone.ms);
        peakMb = alone.peakMb;
        threw ??= alone.threw;
        wrong ??= alone.wrong;
      }
      readings.push({
        ...end,
        n,
        name,
        ms,
        peakMb,
        ...(threw !== undefined && { threw }),
        ...(wrong !== undefined && { wrong }),
        // One that was killed or died alone has no figure over a ceiling, only what it was counted as.
        isOverTime: ms > maxMs || alone?.isOverTime === true,
        isOverMemory: peakMb > maxPeakMb || alone?.isOverMemory === true,
      });
      next = n + 1;
    }
    if (!died) continue;
    const { n, by, why } = died;
    const { name } = await inputOf(what, n);
    readings.push({
      n,
      name,
      // What is known of it: at least so much.
      ms: by === 'time' ? killMs : 0,
      peakMb: by === 'memory' ? MOST_MB : 0,
      ...(by === 'exception' && { threw: why }),
      isOverTime: by === 'time',
      isOverMemory: by === 'memory',
    });
    next = n + 1;
  }
  return readings;
}

/** Runs the jobs in their order, `lanes` at a time, and gives their results in that order. */
export async function inLanes<T>(lanes: number, jobs: (() => Promise<T>)[]): Promise<T[]> {
  const results: T[] = [];
  const left = jobs.entries();
  const lane = async () => {
    for (const [i, job] of left) results[i] = await job();
  };
  await Promise.all(Array.from({ length: lanes }, lane));
  return results;
}

/** Whether the read was in every way as it must be. */
export const isGood = (r: Reading): boolean =>
  !r.isOverTime && !r.isOverMemory && r.threw === undefined && r.wrong === undefined;

/** A line for a read that failed: which, and why. */
export const failureOf = ({ name, ms, peakMb, isOverTime, isOverMemory, threw, wrong }: Reading) =>
  [
    `${name}:`,
    isOverTime && `${Math.round(ms)} ms`,
    isOverMemory && `${Math.round(peakMb)} MB`,
    threw !== undefined && `threw ${threw}`,
    wrong,
  ]
    .filter(Boolean)
    .join(' ');
