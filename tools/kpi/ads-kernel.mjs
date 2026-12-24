// `node tools/kpi/ads-kernel.mjs [--histories <n>] [--seed <n>] [--plant <name>|all] [--gate]`: KAD1, whether the
// spending guard of `@erp/ads` holds the limits and the money received (autobuild/SPEC.md Q41.129 to Q41.132).
//
//  1. The median time of `guardChanges` is measured while the machine is quiet (Q41.132).
//  2. The histories (default 100,000, seed 17) are cut into chunks of 100, each with a seed of its own made from the
//     seed and its number, so the number of processors changes no result. Children, one per processor
//     (`node --import tsx packages/ads/test/kad1/worker.ts`), play them, some chunks at a time, as they finish.
//  3. Every line of a child is compared with what it was asked to play: a chunk that is missing, comes twice, has
//     another seed or fewer histories, or a child that ends otherwise than its lines say, breaks the measurement.
//     So 0 violations are only ever said of histories that were played.
//  4. The raw counts go to .tmp/tadk/kad1-<seed>.json, the reading to autobuild/kpi.json (KAD1) and a row to
//     docs/KPI_LOG.md (step from KL_STEP, default TADKS17B). A history in which something did not hold is printed
//     as JSON, the first of each kind made smaller; keep it as a case in packages/ads/test/kad1/cases/.
//     With fewer than 100,000 histories there is no reading and no row, only the raw counts.
//
// `--plant <name>`: the same with a fault planted in the guard, at most (and by default) 20,000 histories. It ends at
// the first history that shows the fault, the one with the lowest number, whatever the number of processors. `all`
// are the eleven of Q41.130. Found or not goes to .tmp/tadk/planted-<seed>.json; no reading, no row.
//
// Exit: 2 for wrong arguments; 1 when the measurement broke, when a planted fault was not found, and with `--gate`
// when something did not hold, a share of Q41.130 was missed, the guard was too slow or the run too long; else 0.
// Every child is stopped before it exits.
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { mix } from '../../packages/ads/src/simulate/spender.ts';
import { FAULTS, isFault, MORE_FAULTS } from '../../packages/ads/test/kad1/plant.ts';
import { addCounts, missedShares, noCounts } from '../../packages/ads/test/kad1/shares.ts';
import { guardMedians } from '../../packages/ads/test/kad1/speed.ts';
import { logRow } from './k3.mjs';
import { isMain, kpiVerdict, record, repoRoot } from './lib.mjs';

export const HISTORIES = 100_000;
export const PLANT_HISTORIES = 20_000;
export const SEED = 17;
export const CHUNK = 100;
/** A child plays at most so many chunks before it takes the next ones. */
const MOST_CHUNKS = 20;
export const MAX_SECONDS = 1800;
export const GUARD_MAX_MS = 5;
/** After this time a run (of one planted fault) is stopped: something hangs. */
const STOP_MS = 40 * 60_000;
export const TARGET =
  '0 violations of Q41.129 in 100,000 histories with the shares of Q41.130; guardChanges <= 5 ms at the median; at most 30 minutes';

// ---------------------------------------------------------------------------------------------
// Pure parts (tools/kpi/test/ads-kernel.test.ts).

/** Throws for an argument it does not know: a misspelt `--histories` may not start another run. */
export function parseArgs(argv = process.argv.slice(2)) {
  const given = {};
  let gate = false;
  for (let i = 0; i < argv.length; i++) {
    const [name, ...rest] = argv[i].split('=');
    if (argv[i] === '--gate') {
      gate = true;
      continue;
    }
    if (!['--histories', '--seed', '--plant'].includes(name)) {
      throw new Error(`unknown argument ${argv[i]}`);
    }
    if (name in given) throw new Error(`${name} is given twice`);
    given[name] = rest.length > 0 ? rest.join('=') : (argv[++i] ?? '');
  }
  const whole = (name, least, otherwise) => {
    const text = given[name];
    if (text === undefined) return otherwise;
    const value = Number(text);
    if (!/^\d+$/.test(text) || !Number.isSafeInteger(value) || value < least) {
      throw new Error(`${name} takes a whole number from ${least} up; got "${text}"`);
    }
    return value;
  };
  const plant = given['--plant'];
  if (plant !== undefined && plant !== 'all' && !isFault(plant)) {
    const names = Object.keys({ ...FAULTS, ...MORE_FAULTS }).join(', ');
    throw new Error(`--plant takes "all" or one of ${names}`);
  }
  let plants = null;
  if (plant !== undefined) plants = plant === 'all' ? Object.keys(FAULTS) : [plant];
  const histories = whole('--histories', 1, plants ? PLANT_HISTORIES : HISTORIES);
  if (plants && histories > PLANT_HISTORIES) {
    throw new Error(`a planted fault must show within ${PLANT_HISTORIES} histories (Q41.130)`);
  }
  return { histories, seed: whole('--seed', 0, SEED), plants, gate };
}

/** The seed the worker gives a chunk; `mix` gives no two chunks the same one. */
export const seedOf = (seed, chunk) => mix(seed, chunk) | 0;

/**
 * The histories as pieces of work for a child: `chunks` chunks of `size` histories from chunk `first` on. Only the
 * histories decide on them, not the processors.
 */
export function divide(histories) {
  const whole = Math.floor(histories / CHUNK);
  const each = Math.min(MOST_CHUNKS, Math.max(1, Math.ceil(whole / 50)));
  const jobs = [];
  for (let first = 0; first < whole; first += each) {
    jobs.push({ first, chunks: Math.min(each, whole - first), size: CHUNK });
  }
  if (histories % CHUNK > 0) jobs.push({ first: whole, chunks: 1, size: histories % CHUNK });
  return jobs;
}

/** Fails unless `counts` has every whole number `like` has. */
function checkNumbers(counts, like, where) {
  for (const [name, value] of Object.entries(like)) {
    const got = counts?.[name];
    if (typeof value !== 'number') checkNumbers(got, value, `${where} ${name}`);
    else if (!Number.isSafeInteger(got) || got < 0) throw new Error(`${where}: no number ${name}`);
  }
}

/**
 * What a child said about its job, compared with what it was asked: the lines of its chunks, and those of what did
 * not hold. Throws when anything is missing. With a planted fault it may stop at the first chunk that shows it.
 */
export function readJob(job, seed, { code, lines }, plant = null) {
  const name = `chunks ${job.first} to ${job.first + job.chunks - 1}`;
  const said = lines.map((line) => JSON.parse(line));
  const chunks = said.filter((line) => 'histories' in line);
  const broken = said.filter((line) => 'violation' in line);
  for (const [n, line] of chunks.entries()) {
    const chunk = job.first + n;
    const where = `chunk ${chunk}`;
    if (line.chunk !== chunk || n >= job.chunks) {
      throw new Error(`${name}: chunk ${line.chunk} came in place of ${chunk}`);
    }
    if (line.seed !== seedOf(seed, chunk)) throw new Error(`${where} has another seed`);
    if ((line.plant ?? null) !== plant) throw new Error(`${where} has another planted fault`);
    checkNumbers(line, noCounts(), where);
    const isLast = plant !== null && line.violations > 0 && n === chunks.length - 1;
    const isWhole = isLast
      ? line.histories >= 1 && line.histories <= job.size
      : line.histories === job.size;
    if (!isWhole) throw new Error(`${where}: ${line.histories} of ${job.size} histories played`);
    if (line.moments < line.histories) throw new Error(`${where}: histories without a moment`);
  }
  const violations = chunks.reduce((sum, line) => sum + line.violations, 0);
  const isFound = plant !== null && violations > 0;
  if (!isFound && chunks.length !== job.chunks) {
    throw new Error(`${name}: ${chunks.length} of ${job.chunks} chunks played, exit code ${code}`);
  }
  const expected = plant === null ? violations > 0 : violations === 0;
  if (code !== (expected ? 1 : 0)) {
    throw new Error(`${name}: exit code ${code} with ${violations} violations`);
  }
  if (plant === null && broken.length !== violations) {
    throw new Error(`${name}: ${broken.length} of ${violations} violations told`);
  }
  return { chunks, broken };
}

/** The sum over all jobs; `said`: what `readJob` gave for each. Throws unless every history is in it once. */
export function addUp(histories, said) {
  const counts = noCounts();
  const seen = new Set();
  for (const { chunks } of said) {
    for (const line of chunks) {
      if (seen.has(line.chunk)) throw new Error(`chunk ${line.chunk} came twice`);
      seen.add(line.chunk);
      // the worker's own fields (chunk, seed, events) are no counts
      const own = Object.keys(noCounts()).map((name) => [name, line[name]]);
      addCounts(counts, Object.fromEntries(own));
    }
  }
  if (counts.histories !== histories || seen.size !== Math.ceil(histories / CHUNK)) {
    throw new Error(`${counts.histories} of ${histories} histories were played`);
  }
  return counts;
}

/** What fails the gate, in words; empty: all holds. */
export function problemsOf(counts, { seconds, guardMedianMs }) {
  const { histories, violations, months, moments, asked } = counts;
  const problems = missedShares(counts).map((text) => `missed share: ${text}`);
  if (violations !== 0) problems.unshift(`${violations} violations`);
  if (!(months > histories)) problems.push(`only ${months} months checked`);
  if (!(moments > histories)) problems.push(`only ${moments} moments checked`);
  // property 6 is looked at in 1 of 20 guard calls: without them nothing was said of it
  if (!(asked > histories)) problems.push(`only ${asked} guard calls asked again`);
  if (!(guardMedianMs > 0 && guardMedianMs <= GUARD_MAX_MS)) {
    problems.push(`guardChanges takes ${guardMedianMs} ms, at most ${GUARD_MAX_MS} asked`);
  }
  if (!(seconds <= MAX_SECONDS)) problems.push(`${seconds} s, at most ${MAX_SECONDS} asked`);
  return problems;
}

/** The raw counts as they are written, from which the gate works out every share again. */
export function rawOf(counts, { seed, seconds, processors, guard }) {
  const guardMedianMs = Math.max(guard.oneMonth, guard.twoMonths);
  return { seed, seconds, processors, ...counts, guardMedianMs };
}

const least = (counts) => Object.entries(counts).sort(([, a], [, b]) => a - b)[0];

/** The reading KAD1. */
export function readingOf(counts, run) {
  const { histories: all } = counts;
  const share = (n) => `${n} (${((100 * n) / all).toFixed(1)} %)`;
  const rarest = (which) => {
    const [name, n] = least(which);
    return `${name} ${share(n)}`;
  };
  const raw = rawOf(counts, run);
  const problems = problemsOf(counts, raw);
  const causes = Object.entries(counts.overLimitCauses).map(([cause, n]) => `${cause} ${n}`);
  const detail = [
    `${all} histories, seed ${run.seed}: ${counts.violations} violations (${counts.violationsWithoutWatchdog} without the watchdog)`,
    `${counts.months} months and ${counts.moments} moments checked, ${counts.asked} guard calls asked again in another order`,
    `a raise allowed in ${share(counts.raiseAllowed)}, refused in ${share(counts.raiseRefused)}, held back in two months in ${share(counts.heldTwoMonths)}`,
    `an account month of 95 % of its limit in ${share(counts.nearLimit)}`,
    `rarest crash point ${rarest(counts.crashes)}, platform ${rarest(counts.platforms)}, reason ${rarest(counts.reasons)}`,
    `${counts.overLimitAtEnd} months above the limit in force at their end (${causes.join(', ')})`,
    `with the watchdog ${share(counts.watchdogHistories)}, paused in ${share(counts.watchdogPaused)}, resumed in ${share(counts.resumed)}`,
    `without the watchdog ${share(all - counts.watchdogHistories)}`,
    `guardChanges ${run.guard.oneMonth.toFixed(2)} ms at the median, ${run.guard.twoMonths.toFixed(2)} ms at a month end`,
    `${run.seconds} s on ${run.processors} processors`,
    ...problems,
  ].join('; ');
  return { value: counts.violations, target: TARGET, pass: problems.length === 0, detail };
}

/** The reading of a run that broke: no number, never a pass. */
export function brokenReading(error) {
  const why = error instanceof Error ? error.message : String(error);
  return { value: null, target: TARGET, pass: false, detail: `measurement broke: ${why}` };
}

/** Fewer histories than the target names are no reading of KAD1. */
export const isReading = ({ histories, plants }) => plants === null && histories >= HISTORIES;

/** The row of docs/KPI_LOG.md. */
export function logLine(day, step, entry) {
  const verdict = kpiVerdict(entry);
  const reading = verdict === 'none' ? 'no reading' : `${entry.value} violations`;
  const note = { pass: 'target met; ', missed: 'target missed; ', none: '' }[verdict];
  const detail = `${note}${entry.detail}`.replaceAll('|', '/').replace(/\s+/g, ' ');
  return `| ${day} | ${step} | KAD1 | ${reading} | ${detail}; node tools/kpi/ads-kernel.mjs |`;
}

/**
 * Of one planted fault: how many histories it took, counted from the first one, and what the last of them broke.
 * `said`: what `readJob` gave, of every job up to the one that found it (later ones do not matter).
 */
export function plantedOf(histories, said) {
  const chunks = said.flatMap((one) => one.chunks).sort((a, b) => a.chunk - b.chunk);
  let played = 0;
  for (const [n, line] of chunks.entries()) {
    if (line.chunk !== n) throw new Error(`chunk ${n} was not played`);
    played += line.histories;
    if (line.violations > 0) return { histories: played, violations: line.violations };
  }
  if (played !== histories) throw new Error(`${played} of ${histories} histories were played`);
  return { histories: played, violations: 0 };
}

/**
 * Gives the jobs to `processors` children, the next one to each that has finished. `start(job)` gives a child:
 * `done`, a promise of its answer, `kill()`, and `isKilled` after that. `take(job, answer)` may return the number of a chunk: jobs that begin
 * after it are not needed any more. When one fails, or after `stopMs`, all are killed and it throws.
 */
export function runJobs(jobs, processors, start, take, stopMs = STOP_MS) {
  const running = new Map();
  let next = 0;
  let needed = Number.POSITIVE_INFINITY;
  return new Promise((resolve, reject) => {
    const killAll = () => {
      const children = [...running.keys()];
      running.clear();
      next = jobs.length;
      for (const child of children) child.kill();
    };
    const fail = (error) => {
      clearTimeout(timer);
      killAll();
      reject(error);
    };
    const timer = setTimeout(
      () => fail(new Error(`not ready after ${Math.round(stopMs / 1000)} s`)),
      stopMs,
    );
    const finished = (child, answer) => {
      // one that was killed has nothing to say
      if (!running.has(child)) return;
      const job = running.get(child);
      running.delete(child);
      needed = Math.min(needed, take(job, answer) ?? needed);
      for (const [other, { first }] of running) {
        if (first <= needed) continue;
        running.delete(other);
        other.kill();
      }
      fill();
    };
    const fill = () => {
      while (running.size < processors && next < jobs.length && jobs[next].first <= needed) {
        const job = jobs[next++];
        const child = start(job);
        running.set(child, job);
        child.done
          .then((answer) => finished(child, answer))
          .catch((error) => {
            if (!child.isKilled) fail(error);
          });
      }
      if (running.size > 0) return;
      clearTimeout(timer);
      resolve();
    };
    try {
      fill();
    } catch (error) {
      fail(error);
    }
  });
}

// ---------------------------------------------------------------------------------------------
// The run.

const WORKER = join('packages', 'ads', 'test', 'kad1', 'worker.ts');
const started = Date.now();
const secondsNow = () => Math.round((Date.now() - started) / 1000);
const log = (line) => console.log(`kpi:ads-kernel: ${line} (${secondsNow()} s)`);
const children = new Set();
const stopAll = () => {
  for (const proc of children) proc.kill('SIGKILL');
};

/** One worker for one job; `done` gives its exit code and its lines. */
function startWorker(job, seed, plant) {
  const asked = { seed, first: job.first, chunks: job.chunks, size: job.size };
  const args = Object.entries(asked).flatMap(([name, value]) => [`--${name}`, String(value)]);
  if (plant !== null) args.push('--plant', plant);
  const proc = spawn(process.execPath, ['--import', 'tsx', WORKER, ...args], {
    cwd: repoRoot,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  children.add(proc);
  let out = '';
  let err = '';
  proc.stdout.setEncoding('utf8').on('data', (text) => {
    out += text;
  });
  proc.stderr.setEncoding('utf8').on('data', (text) => {
    err = (err + text).slice(-4000);
  });
  const child = {
    isKilled: false,
    kill() {
      child.isKilled = true;
      proc.kill('SIGKILL');
    },
    done: new Promise((resolve, reject) => {
      proc.once('error', reject);
      proc.once('close', (code, signal) => {
        children.delete(proc);
        if (err !== '' && !child.isKilled) console.error(err);
        if (code === null) reject(new Error(`a worker was ended by ${signal}`));
        else resolve({ code, lines: out.split('\n').filter((line) => line !== '') });
      });
    }),
  };
  return child;
}

function writeRaw(name, value) {
  const folder = join(repoRoot, '.tmp', 'tadk');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, name), `${JSON.stringify(value, null, 2)}\n`);
}

/** Plays all histories and gives the counts. */
async function play({ histories, seed }, processors) {
  const jobs = divide(histories);
  const said = [];
  let told = 0;
  await runJobs(
    jobs,
    processors,
    (job) => startWorker(job, seed, null),
    (job, answer) => {
      const one = readJob(job, seed, answer);
      said.push(one);
      for (const line of one.broken) console.log(JSON.stringify(line));
      const part = Math.floor((10 * said.length) / jobs.length);
      if (part > told) log(`${10 * part} % played`);
      told = part;
    },
  );
  return addUp(histories, said);
}

/** Plays histories with a planted fault until the first one shows it. */
async function find(plant, { histories, seed }, processors) {
  const said = [];
  await runJobs(
    divide(histories),
    processors,
    (job) => startWorker(job, seed, plant),
    (job, answer) => {
      const one = readJob(job, seed, answer, plant);
      said.push(one);
      return one.chunks.find(({ violations }) => violations > 0)?.chunk;
    },
  );
  return plantedOf(histories, said);
}

async function measure(args, processors) {
  const { histories, seed, gate } = args;
  const file = `kad1-${seed}.json`;
  rmSync(join(repoRoot, '.tmp', 'tadk', file), { force: true });
  let reading;
  let problems = [];
  try {
    const guard = guardMedians();
    log(
      `guardChanges ${guard.oneMonth.toFixed(2)} ms, ${guard.twoMonths.toFixed(2)} ms at a month end`,
    );
    const counts = await play(args, processors);
    const run = { seed, seconds: secondsNow(), processors, guard };
    const raw = rawOf(counts, run);
    writeRaw(file, raw);
    reading = readingOf(counts, run);
    problems = problemsOf(counts, raw);
  } catch (error) {
    reading = brokenReading(error);
  }
  console.log(`KAD1: ${reading.value ?? 'no reading'}; ${reading.detail}`);
  for (const problem of problems) console.error(`KAD1: ${problem}`);
  if (isReading(args)) {
    const { entry } = record('KAD1', reading, []);
    const day = new Date().toISOString().slice(0, 10);
    logRow(repoRoot, logLine(day, process.env.KL_STEP || 'TADKS17B', entry));
  } else {
    console.log(`KAD1: ${histories} histories are no reading; it takes ${HISTORIES}`);
  }
  if (reading.value === null) return 1;
  return gate && !reading.pass ? 1 : 0;
}

async function findAll(args, processors) {
  const { seed, plants } = args;
  const file = `planted-${seed}.json`;
  rmSync(join(repoRoot, '.tmp', 'tadk', file), { force: true });
  const faults = {};
  for (const plant of plants) {
    faults[plant] = await find(plant, args, processors);
    const { histories, violations } = faults[plant];
    log(`${plant}: ${violations > 0 ? 'found' : 'NOT FOUND'} after ${histories} histories`);
  }
  writeRaw(file, { seed, faults });
  return Object.values(faults).every(({ violations }) => violations > 0) ? 0 : 1;
}

async function main() {
  let args;
  try {
    args = parseArgs();
  } catch (error) {
    console.error(`kpi:ads-kernel: ${error.message}`);
    process.exit(2);
  }
  process.once('exit', stopAll);
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.once(signal, () => process.exit(1));
  }
  const processors = availableParallelism();
  let code = 1;
  try {
    code = await (args.plants === null ? measure : findAll)(args, processors);
  } catch (error) {
    console.error(`kpi:ads-kernel: ${error?.stack ?? error}`);
  }
  stopAll();
  process.exit(code);
}

if (isMain(import.meta.url)) await main();
