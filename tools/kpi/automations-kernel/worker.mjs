// One worker of `automations-kernel.mjs`: gets jobs, answers with the sums of their part.
import { parentPort } from 'node:worker_threads';
import { runJob } from './jobs.mjs';

parentPort.on('message', ({ at, job }) => {
  parentPort.postMessage({ at, sum: runJob(job) });
});
