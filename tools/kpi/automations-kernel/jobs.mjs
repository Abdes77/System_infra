// The work of `automations-kernel.mjs` cut into jobs, and the workers that do them. A number depends on
// the seed, the cell and the index of the history or trial only, so neither the cut nor the number of
// workers changes an answer.
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import { runDays } from './days.mjs';
import { FAULTS } from './faults.mjs';
import { runHistories } from './histories.mjs';
import { kernel } from './kernel.mjs';
import { runTrials } from './trials.mjs';

export const MOST_WORKERS = Math.min(4, availableParallelism());

const planted = new Map();
/** The functions a job asks: the package's, or those with one planted fault. */
export function kernelOf(fault) {
  if (!fault) return kernel;
  if (!planted.has(fault)) planted.set(fault, FAULTS[fault].plant(kernel));
  return planted.get(fault);
}

const RUN = { histories: runHistories, trials: runTrials, days: runDays };
export const runJob = (job) => RUN[job.sim](kernelOf(job.fault), job);

/** `count` histories or trials of one cell in jobs of at most `size`. */
export function cut(job, count, size) {
  const jobs = [];
  for (let from = 0; from < count; from += size) {
    jobs.push({ ...job, from, to: Math.min(count, from + size) });
  }
  return jobs;
}

/** Adds the sum of a part to that of the parts before it. */
export function add(all, part) {
  for (const [key, value] of Object.entries(part)) {
    if (typeof value === 'number') all[key] = (all[key] ?? 0) + value;
    else if (Array.isArray(value)) all[key] = [...(all[key] ?? []), ...value];
    else all[key] = add(all[key] ?? {}, value);
  }
  return all;
}

/** The sums of all jobs by their `cell`, whichever worker did which. `workers` 0: in this thread. */
export async function runJobs(jobs, workers = MOST_WORKERS) {
  const sums = new Array(jobs.length);
  let next = 0;
  if (workers === 0) for (const [at, job] of jobs.entries()) sums[at] = runJob(job);
  else {
    const work = () =>
      new Promise((done, fail) => {
        const worker = new Worker(new URL('./worker.mjs', import.meta.url));
        const give = () => {
          if (next < jobs.length) worker.postMessage({ at: next, job: jobs[next++] });
          else worker.terminate().then(done, fail);
        };
        worker.on('message', ({ at, sum }) => {
          sums[at] = sum;
          give();
        });
        worker.on('error', (error) => {
          // The others end with their present job.
          next = jobs.length;
          fail(error);
        });
        give();
      });
    await Promise.all(Array.from({ length: Math.min(workers, jobs.length) }, work));
  }
  const byCell = new Map();
  for (const [at, job] of jobs.entries()) {
    byCell.set(job.cell, add(byCell.get(job.cell) ?? {}, sums[at]));
  }
  return byCell;
}
