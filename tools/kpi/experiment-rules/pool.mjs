// Spreads the runs of the drawings over worker threads. This file is also what each worker runs. The numbers do not
// depend on how many workers there are: a run seeds itself, and the pieces are added in their order, not as they come.
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { simulate } from './simulate.mjs';

/** Runs of one piece of work: well below a second. */
const PIECE = 100;
const IS_WORKER = !isMainThread && workerData?.pool === 'experiment-rules';

const runsOf = ({ judges }) => Math.max(...judges.map(({ runs }) => runs));

/** For each drawing one tally for each of its judges. */
export async function simulateAll(
  drawings,
  { fault = null, workers = availableParallelism(), piece = PIECE } = {},
) {
  const pieces = drawings.flatMap((drawing, index) =>
    Array.from({ length: Math.ceil(runsOf(drawing) / piece) }, (_, i) => ({
      index,
      from: i * piece,
      to: Math.min((i + 1) * piece, runsOf(drawing)),
    })),
  );
  const found = new Array(pieces.length);
  let next = 0;
  const threads = Array.from(
    { length: Math.min(workers, pieces.length) },
    () =>
      new Worker(fileURLToPath(import.meta.url), {
        workerData: { pool: 'experiment-rules', drawings, fault },
      }),
  );
  try {
    await Promise.all(
      threads.map(
        (thread) =>
          new Promise((resolve, reject) => {
            const give = () => {
              if (next === pieces.length) {
                resolve();
                return;
              }
              thread.postMessage({ number: next, ...pieces[next] });
              next += 1;
            };
            thread.on('message', ({ number, tallies }) => {
              found[number] = tallies;
              give();
            });
            thread.on('error', reject);
            thread.on('exit', (code) => reject(new Error(`a worker stopped early (${code})`)));
            give();
          }),
      ),
    );
  } finally {
    await Promise.all(threads.map((thread) => thread.terminate()));
  }
  const sums = drawings.map(({ judges }) => judges.map(() => ({})));
  pieces.forEach(({ index }, number) => {
    found[number].forEach((tally, judge) => {
      const sum = sums[index][judge];
      for (const [name, count] of Object.entries(tally)) sum[name] = (sum[name] ?? 0) + count;
    });
  });
  return sums;
}

if (IS_WORKER) {
  const { drawings, fault } = workerData;
  parentPort.on('message', ({ number, index, from, to }) => {
    parentPort.postMessage({ number, tallies: simulate(drawings[index], from, to, fault) });
  });
}
