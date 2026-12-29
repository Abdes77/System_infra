// The measuring of KIMP10: every case and the damaged copies, two processes at a time.
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CASES, HEAVY } from './inputs.ts';
import { failureOf, inLanes, isGood, measure, type Reading } from './measure.ts';

const LANES = 2;
/** Of the damaged copies; another one makes others. */
const SEED = 20_261_223;
const COPIES = 2_000;
const COPIES_A_JOB = 250;

export interface Figures {
  fixed: { total: number; passed: number };
  hostile: { total: number; passed: number; overTime: number; overMemory: number };
  damaged: {
    files: number;
    exceptions: number;
    overTime: number;
    overMemory: number;
    slowestMs: number;
    peakMb: number;
  };
}

function writeHeavy(): void {
  const script = fileURLToPath(new URL('./write-heavy.ts', import.meta.url));
  const made = spawnSync(process.execPath, [script], { encoding: 'utf8' });
  if (made.status !== 0) throw new Error(`the heavy inputs were not written: ${made.stderr}`);
}

const count = (readings: Reading[], is: (r: Reading) => boolean) => readings.filter(is).length;
const most = (values: number[]) => Math.round(Math.max(...values));

export async function kimp10(): Promise<{ figures: Figures; failures: string[] }> {
  try {
    writeHeavy();
    // The written ones stand last, and each has a process of its own.
    const inMemory = CASES.findIndex(({ isWritten }) => isWritten);
    const jobs: [what: string, from: number, to: number][] = [['cases', 0, inMemory]];
    for (let n = inMemory; n < CASES.length; n++) jobs.push(['cases', n, n + 1]);
    const caseJobs = jobs.length;
    for (let from = 0; from < COPIES; from += COPIES_A_JOB)
      jobs.push([String(SEED), from, Math.min(from + COPIES_A_JOB, COPIES)]);

    const results = await inLanes(
      LANES,
      jobs.map((job) => () => measure(...job)),
    );
    const cases = results.slice(0, caseJobs).flat();
    const damaged = results.slice(caseJobs).flat();
    const ofSide = (side: string) => cases.filter(({ n }) => CASES[n]?.side === side);
    const [fixed, hostile] = [ofSide('fixed'), ofSide('hostile')];
    return {
      figures: {
        fixed: { total: fixed.length, passed: count(fixed, isGood) },
        hostile: {
          total: hostile.length,
          passed: count(hostile, isGood),
          overTime: count(hostile, (r) => r.isOverTime),
          overMemory: count(hostile, (r) => r.isOverMemory),
        },
        damaged: {
          files: damaged.length,
          exceptions: count(damaged, (r) => r.threw !== undefined),
          overTime: count(damaged, (r) => r.isOverTime),
          overMemory: count(damaged, (r) => r.isOverMemory),
          slowestMs: most(damaged.map((r) => r.ms)),
          peakMb: most(damaged.map((r) => r.peakMb)),
        },
      },
      failures: [...cases, ...damaged].filter((r) => !isGood(r)).map(failureOf),
    };
  } finally {
    rmSync(HEAVY, { recursive: true, force: true });
  }
}
