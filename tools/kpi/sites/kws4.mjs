// KWS4: is a page of a website ever served that nobody agreed to?
//
//   node tools/kpi/sites.mjs --only KWS4 [--gate]        the measurement, 10,000 histories
//     [--seed <n>]                                       the histories of an earlier run again
//     [--histories <n>]                                  a trial, nothing recorded
//
// What `measure` answers and when it throws is the contract in the head of ../sites.mjs.
//
// - A history is 3 to 10 steps of save, yes (`go_live` and `test`), feedback, withdraw, back, pause,
//   resume, stop, clear by staff and flag, at a site of its own, two of them at once in a quarter of
//   the histories (./kws4-plan.mjs). Some of them ask for what must be refused: a yes by staff, to
//   another content, to an older state, to a version that waits for staff.
// - After every step, or every two at once, a page of the site is asked for through `createSiteApp`,
//   on a clock that has passed all that is kept (./kws4-child.ts).
// - Every page is judged by itself (./kws4-judge.mjs), by the rows and the stored document alone.
// - Value `{ histories, served, unagreed }`, target 10,000, at least 10,000, 0.
//
// The database `erp_kws4_kpi` is made for the run and dropped after it. The workers are processes of
// their own; time is won by histories side by side, never by asking less often.
import { setTimeout as wait } from 'node:timers/promises';
import { together, verdict } from './kws4-judge.mjs';
import { parseArgs } from './kws4-plan.mjs';
import { running } from './lib.mjs';
import { envOf, ownDatabase, startNode } from './server-base.mjs';

export const DATABASE = 'erp_kws4_kpi';
/** The database works for all of them, on what is left of four processors. */
const WORKERS = 3;
/** Of a trial with few histories: a worker takes some seconds to start. */
const LEAST_EACH = 100;
const MOST_MS = 20 * 60_000;

export const kpi = {
  id: 'KWS4',
  target:
    '10,000 random histories: 0 pages served without a yes for exactly their content, of at least 10,000 pages served',
};

const after = (line, word) => (line.startsWith(`${word} `) ? line.slice(word.length + 1) : null);

/** Runs one worker and gives what it found. */
async function work(defer, root, options) {
  let found = null;
  let faults = 0;
  const line = (text) => {
    const wrong = after(text, 'KWS4_WRONG');
    if (wrong !== null && ++faults <= 10) console.error(`KWS4: ${wrong}`);
    const at = after(text, 'KWS4_AT');
    if (at !== null) console.log(`KWS4: worker ${options.worker + 1}, ${at} histories`);
    const all = after(text, 'KWS4_FOUND');
    if (all !== null) found = JSON.parse(all);
  };
  const env = envOf(root, DATABASE, { SITES_DOMAIN: 'sites.kws4.example.test' });
  const args = ['tools/kpi/sites/kws4-child.ts', JSON.stringify(options)];
  const { output, ended } = startNode(defer, { root, env, args, line });
  const how = await ended;
  if (how !== 0 || found === null) {
    throw new Error(`a worker ended with ${how}\n${output.slice(-30).join('\n')}`);
  }
  return found;
}

export async function measure({ argv, root }) {
  const { histories, seed, small } = parseArgs(argv);
  console.log(`KWS4: seed ${seed}`);
  return running(async (defer) => {
    await ownDatabase(defer, root, DATABASE);
    const start = performance.now();
    const workers = Math.min(WORKERS, Math.ceil(histories / LEAST_EACH));
    const late = new AbortController();
    defer(() => late.abort());
    const parts = await Promise.race([
      Promise.all(
        Array.from({ length: workers }, (_, worker) =>
          work(defer, root, { seed, histories, worker, workers }),
        ),
      ),
      wait(MOST_MS, null, { signal: late.signal }).then(() => {
        throw new Error(`not done after ${MOST_MS / 60_000} minutes`);
      }),
    ]);
    const seconds = (performance.now() - start) / 1000;
    const result = verdict(together(parts), { histories, seed, seconds });
    return small ? { ...result, reading: null } : result;
  });
}
