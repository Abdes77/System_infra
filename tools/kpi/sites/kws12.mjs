// KWS12 (track TWS3, autobuild/SPEC.md "KPIs of this track", Q45.306): visits at scale.
// `node tools/kpi/sites.mjs --only KWS12` [--small] [--plant twice|unfolded]
//
// Ten million page views of 5,000 companies go through the real queue and become visits: the schedule
// of the product finds the companies, four processes of the worker fold, at least 200 running jobs are
// killed, strangers flood five sites, and beacons go on arriving. What is asked:
//
// - **Hard**: every page view is in exactly one visit or dropped for a named reason, every event counts
//   once in the sums, no page, version and day has more rows than the ceiling, and beside a flood at the
//   route every message of a stranger is written. Counted a second, simple way by SQL over the saved
//   input (./kws12-truth.ts). A miss **throws**: exit 1, also without `--gate`.
// - **Recorded**: how long a company waits from the tick that queued its job until nothing of it is left,
//   and how long the work itself takes; the target of 5 s is for the 95th percentile of both. The tick
//   is the time the schedule is due: a worker notices it within 10 s, reads the companies, asks who has
//   page views and queues a job for each, and all of that is waiting. And an automation job waits no
//   longer beside the folding than without it, give or take the half second an idle worker sleeps,
//   which the reading says. A miss is NOT MET in the log and stops nothing.
//
// The whole run takes about half an hour on four cores and needs some 30 GB of disk, which is looked at
// first where the folder of the database is on this machine. It makes a database of its own and drops
// it, also after an error and on a signal. What was measured stays in `.tmp/erp_kws12_kpi.json` (of a
// trial `erp_kws12_trial.json`) until the next run.
//
// `--small`: 10,000 page views of 20 companies, in which the queue's waiting times are over at once; a
// trial, nothing is recorded. `--plant`: after a right count one page view is folded again (`twice`) or
// told to the count but never folded (`unfolded`); the command must end with 1. Always a trial.
import { mkdirSync } from 'node:fs';
import { statfs } from 'node:fs/promises';
import { cpus } from 'node:os';
import { join } from 'node:path';
import { dropDatabase, psqlAsync } from '../../db/lib.mjs';
import { running } from './lib.mjs';
import { envOf, ownDatabase, startNode } from './server-base.mjs';

const P95_MAX_MS = 5_000;
/** An idle worker asks for an automation job this often, so two readings differ by it for no reason. */
const NOISE_MS = 500;
/** After this long the question who has page views names whoever is left (`among.ts`). */
const ASKING_MS = 20_000;
/** With its copy, indexes, dead rows and the log of the database a page view needs about this much. */
const BYTES_EACH = 3_100;
const ROWS = { whole: 10_000_000, small: 10_000 };

export const kpi = {
  id: 'KWS12',
  target:
    '10 million beacons of 5,000 tenants through the real queue, with killed jobs and a hostile flood: every beacon in exactly one visit or dropped for a named reason, every event counted once, the sums below their ceiling (hard: a miss ends with exit 1); p95 at most 5 s a tenant and tick, and an automation job beside it waits no longer than without it (recorded)',
};

export function parseArgs(argv) {
  const at = argv.indexOf('--plant');
  const plant = at < 0 ? null : argv[at + 1];
  if (plant !== null && plant !== 'twice' && plant !== 'unfolded') {
    throw new Error('--plant takes "twice" or "unfolded"');
  }
  return { small: argv.includes('--small'), plant };
}

const gb = (bytes) => `${(bytes / 1024 ** 3).toFixed(1)} GB`;

/**
 * The free bytes of the disk `folder` is on. Null, not known, where there is no such folder on this
 * machine: the database then runs on another one or in a container, as on GitHub (ci.yml).
 */
export async function freeOf(folder) {
  try {
    const { bavail, bsize } = await statfs(folder);
    return bavail * bsize;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

const UNKNOWN_DISK =
  'how much is free is not known, for the folder of the database is not on this machine';

/** Throws in clear words when the disk of the database (`freeOf`) has less than the run needs. */
export function enoughDisk(rows, free) {
  const needs = rows * BYTES_EACH + 1024 ** 3;
  if (free === null) return `${rows} page views need ${gb(needs)} of disk; ${UNKNOWN_DISK}`;
  const words = `${rows} page views need ${gb(needs)} of disk, ${gb(free)} are free`;
  if (free < needs) throw new Error(`not enough disk: ${words}`);
  return words;
}

const seconds = (ms) => (ms === null ? 'none' : `${(ms / 1000).toFixed(ms < 1_000 ? 3 : 1)} s`);
const times = ({ n, p50, p95, max }) =>
  `p50 ${seconds(p50)}, p95 ${seconds(p95)}, longest ${seconds(max)} (${n})`;

/** The verdict over what ./kws12-run.ts measured; what is hard has thrown before. */
export function verdictOf(measured) {
  const {
    turns,
    probes,
    judged,
    kills,
    door,
    changes,
    fsync,
    asked,
    hourly,
    seconds: took,
    busy,
  } = measured;
  const { waited, worked } = turns.all;
  const beside = probes.steady.p95;
  const without = probes.without.p95;
  const met = {
    waited: waited.p95 !== null && waited.p95 <= P95_MAX_MS,
    worked: worked.p95 !== null && worked.p95 <= P95_MAX_MS,
    automation: beside !== null && without !== null && beside <= without + NOISE_MS,
  };
  /** The question by itself, the slowest of three; and how many companies fit in its time. */
  const alone = Math.max(1, ...asked.alone.took);
  const inTime = Math.floor((asked.alone.tenants * ASKING_MS) / alone);
  const word = (yes) => (yes ? 'met' : 'NOT MET');
  const dropped = Object.entries(judged.dropped)
    .map(([reason, n]) => `${reason} ${n}`)
    .join(', ');
  return {
    value: {
      waitedP95Ms: Math.round(waited.p95),
      workedP95Ms: Math.round(worked.p95),
      steadyWaitedP95Ms: Math.round(turns.steady.waited.p95),
      automationP95Ms: { beside, without },
      wrong: 0,
    },
    pass: met.waited && met.worked && met.automation,
    reading:
      `0 of ${judged.input} page views lost or counted twice; a company and tick p95 ${seconds(waited.p95)} ` +
      `from the tick (${word(met.waited)}), ${seconds(worked.p95)} of work (${word(met.worked)})`,
    detail:
      `${judged.visits} visits, ${judged.sums} sums, dropped: ${dropped}; most rows of a page, version and day ` +
      `${judged.most}, ${judged.full} of them with more links than there is room for; ${kills.jobs} running jobs killed (${kills.inside} inside their transaction); ` +
      `from the time the tick was due until nothing is left: all ${times(waited)}, of it until its job was queued ` +
      `${times(turns.all.queueing)}, then until the job began ${times(turns.all.began)}; at the speed of life ` +
      `${times(turns.steady.waited)}, beside the flood ${times(turns.besideFlood.waited)}; work: all ` +
      `${times(worked)}, other companies at the speed of life ${times(turns.othersSteady)}, beside the flood ` +
      `${times(turns.othersBesideFlood)}; one change ${times(changes)}; automation jobs beside the folding ` +
      `${times(probes.steady)}, in the storm ${times(probes.storm)}, while jobs were killed ${times(probes.killing)}, without it ${times(probes.without)}: ` +
      `${word(met.automation)}, where half a second more is let pass; strangers beside the flood ${door.strangers.written} of ` +
      `${door.strangers.sent} written; ${measured.ticks.n} ticks, each claimed ` +
      `${times(measured.ticks.claimed)} after it was due; for them the workers asked ${measured.ticks.questions} ` +
      `times who has page views, each ${times(asked.beside)}, at the speed of life ${times(asked.steady)}, alone ` +
      `${seconds(alone)} for ${asked.alone.tenants} companies, so ${inTime} can be asked before the rest get ` +
      `a job without a question; the hourly pass ` +
      `${times(hourly.runs)}; ${measured.jobsPerSecond.storm.toFixed(1)} jobs a second with ${busy.storm} % of the ` +
      `processors busy; the storm took ${took.storm} s, all of it ${took.all} s on ${cpus().length} cores, fsync ${fsync}`,
  };
}

export async function measure({ argv, root }) {
  const { small, plant } = parseArgs(argv);
  const rows = small ? ROWS.small : ROWS.whole;
  // A trial of its own each, so that two beside each other do not meet.
  const database = small ? `erp_kws12_trial_${process.pid}` : 'erp_kws12_kpi';
  return running(async (defer) => {
    const disk = enoughDisk(rows, await freeOf(await psqlAsync('show data_directory')));
    console.log(`kws12: ${disk}`);
    mkdirSync(join(root, '.tmp'), { recursive: true });
    defer(() => dropDatabase(database));
    await ownDatabase(() => {}, root, database);
    let measured = null;
    const { child, output, ended } = startNode(defer, {
      root,
      env: envOf(root, database),
      args: ['tools/kpi/sites/kws12-run.ts', JSON.stringify({ small, plant, database })],
      line: (text) => {
        if (text.startsWith('KWS12 ')) measured = JSON.parse(text.slice('KWS12 '.length));
        else console.log(text);
      },
    });
    // It ends its own processes when it is told to; killed it would leave them behind.
    defer(async () => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      child.kill('SIGTERM');
      await Promise.race([ended, new Promise((done) => setTimeout(done, 20_000).unref())]);
    });
    const how = await ended;
    if (how !== 0 || measured === null) {
      const why = output.filter((text) => /error/i.test(text)).at(-1) ?? output.at(-1);
      throw new Error(`the run ended with ${how}: ${why}`);
    }
    const verdict = verdictOf(measured);
    if (disk.includes(UNKNOWN_DISK)) verdict.detail += `; ${disk}`;
    return small || plant ? { ...verdict, pass: true, reading: null } : verdict;
  });
}
