// `node --max-old-space-size=448 test/damage/worker.ts <what> <from> <to>`: reads the inputs from
// number `from` up to but not `to`; `what` is a seed, `cases` or `stand-ins` (`inputs.ts`). Run it for
// one number to see one failing file alone.
//
// For each it writes `start <n>`, reads, and writes `end <n> <JSON>`. Both are written synchronously:
// `measure.ts` kills this process when a read takes too long, and learns from the last line which one
// that was. The heap is capped so that a runaway one dies; memory outside the heap is not, so the
// peak of the whole process is given too.
import { writeSync } from 'node:fs';
import { setImmediate, setTimeout } from 'node:timers/promises';
import type { Reader } from '../cases/case.ts';
import { inputOf } from './inputs.ts';
import { peakMb } from './peak.ts';

/** What the worker says of one read. */
export interface End {
  ms: number;
  peakMb: number;
  /** `bundle` or a code; missing when the reader threw. */
  outcome?: string;
  threw?: string;
  /** Why the answer is not the right one. */
  wrong?: string;
}

const say = (line: string) => writeSync(1, `${line}\n`);
const [what = '', from, to] = process.argv.slice(2);

let current = Number(from);
/**
 * An error nobody awaits any more, such as one of a stream that was left behind. After the last read
 * it is still that one's.
 */
const late = (error: unknown) =>
  say(`late ${Math.min(current, Number(to) - 1)} ${error}`.replaceAll('\n', ' '));
process.on('uncaughtException', late);
process.on('unhandledRejection', late);

async function readAll(): Promise<void> {
  for (; current < Number(to); current++) {
    const input = await inputOf(what, current);
    const end: End = { ms: 0, peakMb: 0 };
    const measured: Reader = async (file) => {
      say(`start ${current}`);
      const start = performance.now();
      try {
        const result = await input.reader(file);
        end.outcome = result.ok ? 'bundle' : result.code;
        return result;
      } catch (error) {
        end.threw = String(error);
        throw error;
      } finally {
        end.ms = performance.now() - start;
        end.peakMb = peakMb();
      }
    };
    const wrong = await input.check(measured).catch((error: unknown) => {
      // An input that could not be made is a fault of the test.
      if (end.threw === undefined) throw error;
      return null;
    });
    if (wrong !== null && end.threw === undefined) end.wrong = wrong;
    // Time for an error of what the read left behind.
    await setImmediate();
    await setImmediate();
    say(`end ${current} ${JSON.stringify(end)}`);
    // The peak never falls, so it would count for every file after this one.
    if (end.peakMb > input.maxPeakMb) break;
  }
  await setTimeout(20);
}

// A fault of the worker itself is no fault of a file: it ends the measuring.
await readAll().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
