// `node tools/kpi/finder-catalogue.mjs [--gate] [--only search,kill]`: the shared catalogue of places
// (docs/design/part-39.md section 10, KLF13; autobuild/SPEC.md "KPIs of this track").
//
//  - search (KLF13): the reader of the server on invented files in a temporary folder, behind a store
//    that answers each read after 40 ms, a stand-in for S3. 300 seeded searches, 4 at once: the count
//    and then the first page of each. Target: p95 at most 2 s. Without a target: the same on an index
//    the size of the US one; searches that need 8 files or more before the first square, whose later
//    pages read them again; and how many places have a site or telephone number, as measured.
//  - kill (KLF13b): `runImport` on the invented release, as a process with a database of its own, is
//    killed with SIGKILL 20 times at moments spread over its run, then runs to its end. Target: every
//    file as an undisturbed run leaves it, the release never in use and never `ready` too early.
//
// The work is done in child processes (finder-catalogue-child.ts). Both readings go into
// autobuild/kpi.json and docs/KPI_LOG.md. Exit: 1 when a measurement broke, with `--gate` also when a
// target is missed. Children, folder and database are gone at the end, also after an error or a signal.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { psql } from '../db/lib.mjs';
import { LABEL, MEASURED_DIR } from '../finder/measure.mjs';
import { logRow, stepTag } from './k3.mjs';
import { isMain, kpiVerdict, record, repoRoot } from './lib.mjs';
import { brokenReading, exitCodeOf, p95, percentile } from './limits.mjs';

export const PARTS = { search: 'KLF13', kill: 'KLF13b' };
export const SEARCH_MAX_MS = 2000;
export const KILLS = 20;
export const SETTINGS = {
  partMaxMs: 10 * 60_000,
  seed: 3917,
  storeMs: 40,
  atOnce: 4,
  searches: 300,
  largeSearches: 20,
  walks: 10,
  /** Places of the invented release, in both parts. */
  invented: 20_000,
  middle: { places: 400_000, city: 60_000 },
  // What `## Packed` of docs/research/finder-places.md has for the US: 9,573 squares, 7 city parts.
  large: { squares: 9_573, towns: 120_000 },
};
export const TARGETS = {
  search: `count and first page of a search: p95 <= ${SEARCH_MAX_MS} ms, warm, 4 at once, every read of the store 40 ms`,
  kill: `an import killed ${KILLS} times: 0 files differ from an undisturbed run, 0 times in use or ready too early`,
};
/** Of 6 searches in turn 4 are of a city, 1 of a postal prefix, 1 of a radius. */
const SHARES = { city: 4 / 6, postal: 1 / 6, radius: 1 / 6 };
const RELEASE = '2000-01-01.0';
const HELD = `select count(*) from pg_locks where locktype = 'advisory'
  and database = (select oid from pg_database where datname = current_database())`;

// ---------- pure parts (tools/kpi/test/finder-catalogue.test.ts) ----------

/** @returns {{ gate: boolean, parts: string[] }} the parts in the order of the run */
export function readArgs(argv) {
  const { values } = parseArgs({
    args: argv,
    options: { gate: { type: 'boolean' }, only: { type: 'string' } },
  });
  const all = Object.keys(PARTS);
  const wanted = values.only?.split(',') ?? all;
  const unknown = wanted.filter((part) => !all.includes(part));
  if (unknown.length > 0) throw new Error(`--only takes ${all.join(',')}; got "${values.only}"`);
  return { gate: values.gate === true, parts: all.filter((part) => wanted.includes(part)) };
}

const whole = (n) => Math.round(n);
const tenth = (n) => Math.round(n * 10) / 10;
const mean = (list) => list.reduce((sum, n) => sum + n, 0) / list.length;
const inWords = (n) => n.toLocaleString('en-US');

function spread(list) {
  const ms = list.map((one) => one.ms);
  return `p95 ${whole(p95(ms))} ms, p50 ${whole(percentile(ms, 0.5))} ms, slowest ${whole(Math.max(...ms))} ms`;
}

/** The share of the kept places with a site and with a telephone number, per country. */
export function fillRates({ source, release, countries }) {
  const label = LABEL[source];
  if (!label) throw new Error(`the fill rates are of no known source: ${source}`);
  const share = (part, all) => `${((100 * part) / all).toFixed(1)}%`;
  const rates = Object.entries(countries).map(
    ([country, c]) =>
      `${country} ${share(c.keptWithWebsite, c.kept)} / ${share(c.keptWithPhone, c.kept)}`,
  );
  return `places with a website / a telephone number (${label} ${release}, no target): ${rates.join(', ')}`;
}

/** Throws when the searches are not those that were wanted, or an answer cannot be right. */
function checkSearches(searches, amount) {
  if (searches.length !== amount) throw new Error(`${searches.length} searches, not ${amount}`);
  for (const [kind, share] of Object.entries(SHARES)) {
    const own = searches.filter((one) => one.kind === kind).length;
    if (Math.abs(own - amount * share) >= 1) throw new Error(`${own} searches of a ${kind}`);
  }
  if (searches.some(({ ms }) => !Number.isFinite(ms))) throw new Error('a search has no time');
  const wrong = searches.filter(({ count, places }) => count < places).length;
  if (wrong > 0)
    throw new Error(`${wrong} searches counted fewer places than their first page has`);
  if (searches.every(({ places }) => places === 0)) throw new Error('no search found a place');
}

/** KLF13 from what the child measured. `notes` have no target. */
export function searchReading(raw, measured, settings = SETTINGS) {
  const { main, large, walks, middleFacts: middle, largeFacts: us } = raw;
  checkSearches(main.searches, settings.searches);
  checkSearches(large.searches, settings.largeSearches);
  const later = walks.flatMap((walk) => walk.pages);
  if (walks.length === 0 || later.length === 0) throw new Error('no search had a second page');
  if (us.cityParts < 7) throw new Error(`the large index has only ${us.cityParts} city parts`);

  const value = p95(main.searches.map(({ ms }) => ms));
  const kinds = Object.keys(SHARES).map((kind) => {
    const own = main.searches.filter((one) => one.kind === kind);
    return `${kind} ${whole(p95(own.map(({ ms }) => ms)))} ms (${own.length})`;
  });
  const files = main.searches.map((one) => one.files);
  const empty = main.searches.filter(({ places }) => places === 0).length;
  const detail =
    `${spread(main.searches)} over ${main.searches.length} searches, ${settings.atOnce} at once; p95 by kind: ${kinds.join(', ')}; ` +
    `files read per search: ${tenth(mean(files))} on average, at most ${Math.max(...files)}; the first search with nothing in memory ${whole(main.coldMs)} ms; ` +
    `${empty} first pages without a place; seed ${settings.seed}. The catalogue is INVENTED (five small countries and one of ${inWords(middle.places)} places, ` +
    `${inWords(middle.squares)} squares, one city with ${inWords(settings.middle.city)} of them); the ${settings.storeMs} ms of each read are ASSUMED, S3 was not measured`;
  const firsts = walks.map((walk) => walk.first);
  const notes = [
    `no target: index and parts of the size of the US (${inWords(us.squares)} squares, ${us.cityParts} city parts, index ${tenth(us.indexBytes / 2 ** 20)} MiB, small squares, invented): ` +
      `${spread(large.searches)} over ${large.searches.length} searches, ${tenth(mean(large.searches.map((one) => one.files)))} files read per search, the first ${whole(large.coldMs)} ms`,
    `no target: ${walks.length} searches of ${us.cityParts} cities there, one in each city part, ${us.cityParts + 1} files before the first square and so one square a page, one search at a time: ` +
      `count and first page ${spread(firsts)}, ${tenth(mean(firsts.map((one) => one.files)))} files read; each later page ${spread(later)}, ${tenth(mean(later.map((page) => page.files)))} files read`,
    fillRates(measured),
  ];
  return { value: whole(value), pass: value <= SEARCH_MAX_MS, detail, notes };
}

/** mulberry32, as in tools/finder/invented/rows.mjs. */
export function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Where kill `n` of `kills` falls, one in each equal piece of the undisturbed run, as a point every
 * run comes by and the time after it. By the clock alone, a run that finds its files already there
 * is faster and would have ended. `points` are the times of the points, from the first.
 */
export function momentOf(n, kills, { points, end }, random) {
  const at = ((n + random()) / kills) * end;
  const point = points.findLastIndex((ms) => ms <= at);
  return { point, wait: at - points[point] };
}

/** `now` against `whole`, both by name with a hash. A `.part` is no file of the catalogue. */
export function compareFiles(whole, now) {
  const names = Object.keys(now);
  const parts = names.filter((name) => name.endsWith('.part'));
  const all = new Set([...Object.keys(whole), ...names.filter((name) => !parts.includes(name))]);
  return { differ: [...all].filter((name) => whole[name] !== now[name]), leftOver: parts.length };
}

/** `ready` is right only for whole files; nobody puts the release in use here, so `active` never is. */
export const isTooEarly = (state, differ) =>
  state === 'active' || (state === 'ready' && differ.length > 0);

/** KLF13b. Throws when fewer kills counted than wanted. */
export function killReading(
  { kills, ended, tooEarly, differ, files, leftOver, rowSame, state, runMs },
  seed,
) {
  const real = kills.filter(({ signal }) => signal === 'SIGKILL');
  if (real.length < KILLS) throw new Error(`${real.length} kills counted, fewer than ${KILLS}`);
  if (!(files > 0)) throw new Error('the undisturbed run left no file');
  const where = new Map();
  for (const { point } of real) where.set(point, (where.get(point) ?? 0) + 1);
  const places = [...where].map(([point, times]) => `${point} ${times}`).join(', ');
  const last = state === 'ready' && rowSame;
  const detail =
    `${differ.length} of ${files} files differ after ${real.length} kills with SIGKILL${differ.length > 0 ? ` (${differ.slice(0, 3).join(', ')})` : ''}; ` +
    `${tooEarly} times in use or ready too early; the last run ended ${state}, its row ${rowSame ? 'the same' : 'ANOTHER'}; ` +
    `last point before each kill: ${places}; ${ended} runs ended before their signal and do not count; ` +
    `${leftOver} unfinished .part files left behind; an undisturbed run took ${tenth(runMs / 1000)} s; seed ${seed}; invented release, folder in place of the bucket`;
  return { value: differ.length + tooEarly, pass: differ.length + tooEarly === 0 && last, detail };
}

/** One row of docs/KPI_LOG.md for the reading and one for each note. */
export function logLines(date, step, id, entry, notes = []) {
  const verdict = { none: 'measurement broke', pass: 'target met', missed: 'target missed' };
  const cell = (text) => String(text).replace(/\s+/g, ' ').replaceAll('|', '/').trim();
  const command = 'node tools/kpi/finder-catalogue.mjs';
  return [
    `| ${date} | ${step} | ${id} | ${entry.value ?? 'no reading'}: ${cell(entry.detail)} | ${verdict[kpiVerdict(entry)]}; ${command} |`,
    ...notes.map((note) => `| ${date} | ${step} | ${id} | ${cell(note)} | no target; ${command} |`),
  ];
}

// ---------- the run ----------

const CHILD_FILE = join(repoRoot, 'tools', 'kpi', 'finder-catalogue-child.ts');
const log = (line) => console.log(`finder-catalogue: ${line}`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const children = new Set();
/** A signal ends the command; `outOfTime` ends one part. Neither starts another child. */
let interrupted = false;
let outOfTime = false;
const checkGoingOn = () => {
  if (interrupted || outOfTime) throw new Error(interrupted ? 'interrupted' : 'out of time');
};

/** `points`: the lines so far, with their time. `exited` never fails; `answer` does when there is none. */
function startChild(mode, config, env = {}) {
  checkGoingOn();
  const proc = spawn(
    process.execPath,
    ['--max-old-space-size=4096', '--import', 'tsx', CHILD_FILE, mode, JSON.stringify(config)],
    { cwd: repoRoot, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'inherit'] },
  );
  const child = { proc, mode, points: [], answered: undefined, onPoint: () => {} };
  children.add(child);
  let rest = '';
  proc.stdout.setEncoding('utf8').on('data', (chunk) => {
    const lines = (rest + chunk).split('\n');
    rest = lines.pop() ?? '';
    for (const line of lines) {
      if (line.startsWith('ANSWER ')) child.answered = JSON.parse(line.slice(7));
      if (!line.startsWith('point ')) continue;
      child.points.push({ name: line.slice(6).trim(), at: performance.now() });
      child.onPoint();
    }
  });
  child.exited = new Promise((resolve) => {
    const end = (code, signal) => {
      children.delete(child);
      resolve({ code, signal });
    };
    proc.once('close', end);
    proc.once('error', () => end(1, null));
  });
  child.answer = async () => {
    const { code, signal } = await child.exited;
    checkGoingOn();
    if (code !== 0 || child.answered === undefined)
      throw new Error(`the child ${mode} ended with ${signal ?? code}`);
    return child.answered;
  };
  return child;
}

/** The child that makes the database is left to end: killed, it would leave the database behind. */
const killChildren = () => {
  for (const { proc, mode } of children) if (mode !== 'prepare') proc.kill('SIGKILL');
};
const childrenGone = () => {
  killChildren();
  return Promise.all([...children].map(({ exited }) => exited));
};

async function measureSearch(dir, settings) {
  const measured = JSON.parse(readFileSync(join(MEASURED_DIR, 'places.json'), 'utf8'));
  const raw = await startChild('search', { ...settings, dir }).answer();
  return searchReading(raw, measured, settings);
}

/** Every file under `dir` with its hash. */
function filesIn(dir) {
  const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) =>
    e.isFile(),
  );
  const hash = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
  return Object.fromEntries(
    files
      .map(({ parentPath, name }) => join(parentPath, name))
      .map((path) => [path.slice(dir.length + 1), hash(path)]),
  );
}

async function measureKill(dir, settings) {
  const source = join(dir, 'source');
  const making = startChild('prepare', { source, places: settings.invented });
  await making.exited;
  const database = making.answered ?? (await making.answer());
  try {
    return await killAgainAndAgain(dir, source, database, settings);
  } finally {
    await childrenGone();
    psql(`drop database if exists "${database.name}" with (force)`);
  }
}

async function killAgainAndAgain(dir, source, { name: db, url }, { seed }) {
  const ask = (text) => psql(text, { db });
  const row = () =>
    ask(`select state, md5(concat_ws(' ', places, countries, measured))
           from platform.finder_catalogues where release = '${RELEASE}'`).split('|');
  const start = (folder) => {
    mkdirSync(join(dir, folder), { recursive: true });
    const config = { source, dir: join(dir, folder), workDir: join(dir, 'work') };
    return startChild('import', config, { FINDER_KPI_DATABASE_URL: url });
  };

  const quiet = start('undisturbed');
  if ((await quiet.answer()).state !== 'ready') throw new Error('the undisturbed run is not ready');
  const from = quiet.points[0].at;
  const line = {
    points: quiet.points.map(({ at }) => at - from),
    end: quiet.points.at(-1).at - from,
  };
  const wholeFiles = filesIn(join(dir, 'undisturbed'));
  const [, wholeRow] = row();
  ask(`delete from platform.finder_catalogues where release = '${RELEASE}'`);
  log(
    `an undisturbed run took ${whole(line.end)} ms between its first and last point; seed ${seed}`,
  );

  const random = seeded(seed);
  const kills = [];
  let [ended, tooEarly] = [0, 0];
  const look = () => {
    const now = compareFiles(wholeFiles, filesIn(join(dir, 'killed')));
    const [state] = row();
    if (isTooEarly(state, now.differ)) tooEarly += 1;
    return { ...now, state };
  };
  while (kills.length < KILLS) {
    const { point, wait } = momentOf(kills.length, KILLS, line, random);
    const child = start('killed');
    const reached = new Promise((resolve) => {
      child.onPoint = () => child.points.length > point && resolve();
    });
    await Promise.race([reached.then(() => sleep(wait)), child.exited]);
    child.proc.kill('SIGKILL');
    const { code, signal } = await child.exited;
    checkGoingOn();
    // The lock of the import goes with the connection, a moment after the process.
    while (ask(HELD) !== '0') {
      checkGoingOn();
      await sleep(50);
    }
    const { state, differ } = look();
    if (signal !== 'SIGKILL' && code !== 0) throw new Error(`the import failed (${code})`);
    if (signal !== 'SIGKILL' || (state === 'ready' && differ.length === 0)) {
      ended += 1;
      if (ended > KILLS) throw new Error(`${ended} runs ended before their signal`);
      continue;
    }
    const last = child.points.at(-1).name;
    kills.push({ signal, point: last.split(' ')[0] });
    log(
      `kill ${kills.length}: pid ${child.proc.pid} after ${last}; ${differ.length} files to go, row ${state || 'none'}`,
    );
  }

  await start('killed').answer();
  const { state, differ, leftOver } = look();
  const files = Object.keys(wholeFiles).length;
  const rowSame = row()[1] === wholeRow;
  return killReading(
    { kills, ended, tooEarly, differ, files, leftOver, rowSame, state, runMs: line.end },
    seed,
  );
}

/** Measures, writes the readings below `root` and gives the exit code. */
export async function run(argv, { settings = SETTINGS, root = repoRoot } = {}) {
  const { gate, parts } = readArgs(argv);
  const entries = [];
  for (const part of parts) {
    const dir = mkdtempSync(join(tmpdir(), 'finder-kpi-'));
    outOfTime = false;
    const timer = setTimeout(() => {
      outOfTime = true;
      killChildren();
    }, settings.partMaxMs);
    let reading;
    try {
      log(`${part}: measuring`);
      reading = await (part === 'search' ? measureSearch : measureKill)(dir, settings);
    } catch (error) {
      reading = brokenReading(error);
    } finally {
      clearTimeout(timer);
      await childrenGone();
      rmSync(dir, { recursive: true, force: true });
    }
    if (interrupted) return 1;
    const { notes = [], ...own } = reading;
    const id = PARTS[part];
    const detail = [own.detail, ...notes].join('; ');
    const { entry } = record(id, { ...own, detail, target: TARGETS[part] }, [], root);
    entries.push(entry);
    const date = new Date().toISOString().slice(0, 10);
    for (const line of logLines(date, stepTag(root), id, { ...entry, detail: own.detail }, notes)) {
      logRow(root, line);
      console.log(line);
    }
  }
  return exitCodeOf(entries, gate);
}

if (isMain(import.meta.url)) {
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.on(signal, () => {
      interrupted = true;
      killChildren();
    });
  try {
    process.exitCode = await run(process.argv.slice(2));
  } catch (error) {
    console.error(`finder-catalogue: ${error.message}`);
    process.exitCode = 2;
  }
}
