// KWS8: is an entry of a website's form ever lost or doubled?
//
//   node tools/kpi/sites.mjs --only KWS8 [--gate]        the measurement, 1,000 histories
//     [--seed <n>]                                       the histories of an earlier run again
//     [--histories <n>]                                  a trial, nothing recorded
//     [--history <n>]                                    this one alone, with all its facts printed
//
// What `measure` answers and when it throws is the contract in the head of ../sites.mjs.
//
// - A history is a website of its own with a kept page that one to six people share. They send over
//   HTTP, with and without script, again after an answer that was lost, and with other words; some
//   are known to the workspace, some send from several windows at once. Bookings and orders are held,
//   released and closed, a consent is taken back, a lead deleted, a person erased (./kws8-plan.ts).
// - The websites and the jobs are processes of their own (./kws8-site.ts, ./kws8-jobs.ts), killed
//   with SIGKILL at a seam or at a moment nobody chose, and started again.
// - Every history is judged by what was typed, what was answered, what lies in the tables and what
//   was ever written there (./kws8-judge.ts), which asks nothing of the code it judges.
// - Before anything is counted each fault is planted once, and the judge has to see it
//   (./kws8-faults.ts).
// - The reading is none, and the run throws, when fewer processes than `LEAST` were killed at one of
//   the seams, or fewer consents were taken back at one of the moments. A fault that was found
//   counts all the same.
//
// The database `erp_kws8_kpi` is made for the run and dropped after it.
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { build } from 'esbuild';
import { running } from './lib.mjs';
import { envOf, numberOf, ownDatabase, startNode } from './server-base.mjs';

export const DATABASE = 'erp_kws8_kpi';
export const HISTORIES = 1_000;
const SEEDS = 2 ** 31;
/** The database and the processes of the lanes work on what is left of four processors. */
const WORKERS = 2;
const LANES = 3;
const MOST_MS = 10 * 60_000;
/** Kills at each seam, and consents taken back at each moment, without which a reading is none. */
export const LEAST = 20;

/** Where a process is killed: the route of the form, then the job `sites.entry`. */
export const SEAMS = ['read', 'change', 'row', 'commit', 'answer', 'a', 'b', 'c', 'd', 'done'];
/** When a consent is taken back. */
export const MOMENTS = ['store', 'before', 'a', 'b', 'c', 'open', 'd', 'after'];

export const kpi = {
  id: 'KWS8',
  target:
    '1,000 histories: 0 entries lost after "sent", 0 leads doubled, 0 fields of an existing lead changed, 0 traces after a consent taken back',
};

export function parseArgs(argv, anySeed = () => Math.floor(Math.random() * SEEDS)) {
  const histories = numberOf(argv, '--histories', HISTORIES, 1, HISTORIES);
  const history = numberOf(argv, '--history', null, 0, HISTORIES - 1);
  const seed = numberOf(argv, '--seed', null, 0, SEEDS - 1) ?? anySeed();
  return { histories, history, seed, small: histories !== HISTORIES || history !== null };
}

/** The sums of what the workers found: numbers are added, whatever is inside. */
export function together(parts) {
  const add = (a, b) => {
    if (typeof b === 'number') return (a ?? 0) + b;
    const out = { ...a };
    for (const [key, value] of Object.entries(b)) out[key] = add(out[key], value);
    return out;
  };
  return parts.reduce(add, {});
}

const words = (counts) =>
  Object.entries(counts)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([what, count]) => `${what} ${count}`)
    .join(', ');

/** What a run comes to. Throws when it is no reading; a fault that was found is always one. */
export function verdict(found, { histories, seed, seconds, small }) {
  const { lost, twice, doubled, changed, trace } = found.wrong;
  const value = { histories: found.histories, lost, twice, doubled, changed, traces: trace };
  const faults = lost + twice + doubled + changed + trace;
  if (found.histories !== histories) {
    throw new Error(`${found.histories} of ${histories} histories were played`);
  }
  // Each sending has an address of its own, so the door has no reason; words it sends away are not
  // lost, and would not be measured either.
  const refused = found.said.refused ?? 0;
  const few = [
    ...(refused > 0 ? [`and nobody refused: ${refused} were`] : []),
    ...SEAMS.filter((seam) => (found.kills[seam] ?? 0) < LEAST).map(
      (seam) => `${found.kills[seam] ?? 0} kills at ${seam}`,
    ),
    ...MOMENTS.filter((moment) => (found.back[moment] ?? 0) < LEAST).map(
      (moment) => `${found.back[moment] ?? 0} consents taken back at ${moment}`,
    ),
  ];
  if (!small && faults === 0 && few.length > 0) {
    throw new Error(`no reading, at least ${LEAST} of each: ${few.join(', ')} (seed ${seed})`);
  }
  const seams = (list) => list.map((seam) => `${seam} ${found.kills[seam] ?? 0}`).join(', ');
  const detail = [
    `seed ${seed}, ${Math.round(seconds)} s`,
    `kills: ${seams([...SEAMS, 'site', 'jobs'])}`,
    `consents taken back: ${MOMENTS.map((m) => `${m} ${found.back[m] ?? 0}`).join(', ')}`,
    `sendings: ${words(found.said)}`,
    `entries: ${words(found.entries)}`,
    `acts: ${words(found.acts)}`,
    `two queues at once: ${words(found.together)}`,
  ].join('; ');
  const reading =
    `in ${histories} histories ${lost} entries lost and ${twice} stored twice, ` +
    `${doubled} leads doubled, ${changed} changed, ${trace} traces`;
  return { value, pass: faults === 0, detail, reading };
}

/** Bundles the two processes: they are started again some hundred times, and so in a moment. */
async function bundles(defer, root) {
  const own = await mkdtemp(join(tmpdir(), 'kws8-'));
  defer(() => rm(own, { recursive: true, force: true }));
  const folder = join(own, 'bundle');
  // The queue of the harness reads its grants beside the source, which is here now.
  await symlink(join(root, 'packages/db/migrations'), join(own, 'migrations'));
  const sources = { site: 'kws8-site.ts', jobs: 'kws8-jobs.ts' };
  await build({
    absWorkingDir: root,
    entryPoints: Object.fromEntries(
      Object.entries(sources).map(([name, file]) => [name, `tools/kpi/sites/${file}`]),
    ),
    outdir: folder,
    outExtension: { '.js': '.mjs' },
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    tsconfig: 'tools/dev/tsconfig.json',
    banner: {
      js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
    },
    logLevel: 'warning',
  });
  // Not the bundle itself: its modules would each take themselves for the program that was started.
  const entry = join(folder, 'entry.mjs');
  await writeFile(entry, 'await import(process.argv[2]);\n');
  return {
    entry,
    site: join(folder, 'site.mjs'),
    jobs: join(folder, 'jobs.mjs'),
    cache: join(own, 'cache'),
  };
}

const after = (line, word) => (line.startsWith(`${word} `) ? line.slice(word.length + 1) : null);

/** Runs one worker to its end and gives what it printed after `word`. */
async function work(defer, root, options, word) {
  let found = null;
  let faults = 0;
  const line = (text) => {
    const wrong = after(text, 'KWS8_WRONG');
    if (wrong !== null && ++faults <= 10) console.error(`KWS8: ${wrong}`);
    const at = after(text, 'KWS8_PLAYED');
    if (at !== null) console.log(`KWS8: worker ${options.worker + 1}, ${at} histories`);
    const all = after(text, word);
    if (all !== null) found = JSON.parse(all);
  };
  const env = envOf(root, DATABASE, {
    NODE_COMPILE_CACHE: options.cache,
    SITES_DOMAIN: 'sites.kws8.example.test',
    SITES_SIGNING_KEY: 'kws8-signing-key-of-the-measurement-only',
  });
  const args = ['tools/kpi/sites/kws8-child.ts', JSON.stringify(options)];
  const { output, ended } = startNode(defer, { root, env, args, line });
  const how = await ended;
  if (how !== 0 || found === null) {
    throw new Error(`a worker ended with ${how}\n${output.slice(-40).join('\n').slice(-8_000)}`);
  }
  return found;
}

export async function measure({ argv, root }) {
  const { histories, history, seed, small } = parseArgs(argv);
  console.log(`KWS8: seed ${seed}`);
  return running(async (defer) => {
    const late = new AbortController();
    defer(() => late.abort());
    const play = async () => {
      const files = await bundles(defer, root);
      await ownDatabase(defer, root, DATABASE);
      const all = { seed, histories, history, workers: WORKERS, lanes: LANES, ...files };
      const seen = await work(defer, root, { ...all, worker: null, lanes: 1 }, 'KWS8_SEEN');
      for (const { what, kind, seen: why } of seen) {
        console.log(`KWS8: planted ${what}; the judge: ${kind}, ${why}`);
      }
      const start = performance.now();
      const workers = history === null && histories > LANES ? WORKERS : 1;
      const parts = await Promise.all(
        Array.from({ length: workers }, (_, worker) =>
          work(defer, root, { ...all, worker, workers }, 'KWS8_FOUND'),
        ),
      );
      const found = together(parts);
      const seconds = (performance.now() - start) / 1000;
      const spent = Object.entries(found.spent).map(([w, ms]) => `${w} ${Math.round(ms / 1000)} s`);
      console.log(`KWS8: of the lanes ${spent.join(', ')}; ${found.starts} processes started`);
      return { found, seconds, planted: seen.length };
    };
    const { found, seconds, planted } = await Promise.race([
      play(),
      wait(MOST_MS, null, { signal: late.signal }).then(() => {
        throw new Error(`not done after ${MOST_MS / 60_000} minutes`);
      }),
    ]);
    const count = history === null ? histories : 1;
    const result = verdict(found, { histories: count, seed, seconds, small });
    const detail = `${result.detail}; ${planted} faults planted and seen`;
    return { ...result, detail, ...(small ? { reading: null } : {}) };
  });
}
