// `pnpm kpi:totals [--build] [--together] [--answers] [--lag] [--check] [--exactness] [--clean]
// [--gate]`: what track TS9B promises about stored totals, measured on the volume data set of
// `pnpm kpi:k3` (database `erp_perf`; this command neither seeds nor migrates it). Without a part it
// takes the five of the volume data; each can run alone.
//
//   --build      TS9B-KT4: three rollups over 2,000,000 records, one after the other, from the insert
//                to `live`: at most 1,200 s each.
//   --together   the same three at once: a row of the log, no target.
//   --answers    TS9B-KT1: 200 calls of each of three questions through the record store with a
//                person's compiled policy: p95 at most 150 ms each.
//   --lag        TS9B-KT3: from a save's commit to the first answer complete up to it, in three
//                parts (300 saves; 100 while a rollup is built anew; 100 after a burst of 10,000):
//                the worst p95 at most 30 s.
//   --check      one daily comparison of the three and of a rollup with one key for every record: a
//                row of the log; a comparison that takes over 4 s or fails is a finding.
//   --exactness  TS9B-KT2: the slow oracle: 0 differences in at least 5,000 comparisons. It runs on
//                the test database and needs no `erp_perf`.
//   --clean      removes the rollups, the override and the stage file. A complete run (all five
//                parts) ends with it.
//
// The rules of a reading:
// - Before anything is measured the entry of autobuild/kpi.json says "not measured: started ...", so
//   a crash never leaves an older number there.
// - A reading is written only from its full sample; else the entry is null with how far it got. Each
//   KPI gets a row in docs/KPI_LOG.md. The step is `TS9B_STEP`, else as `stepTag` of k3.mjs.
// - Each part runs in a process of its own (totals-run.ts). What it measured is kept in
//   `.tmp/ts9b-totals.json`, with the marker of the data set, the step and a hash of the measured
//   code. After a stop the next call goes on with the parts left; when one of the three has changed
//   everything is thrown away, the rollups in the database too, and measured again.
//
// Exits 1 when something asked for has no reading, and with `--gate` when a target is missed.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statfsSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { psql } from '../db/lib.mjs';
import { p95 } from './jobs.mjs';
import { logRow, recordNotMeasured, stepTag } from './k3.mjs';
import { isMain, record, repoRoot } from './lib.mjs';

export const DATABASE = 'erp_perf';
/** The records of the data set's large tenant; a reading over fewer is none. */
export const RECORDS = 2_000_000;
export const CALLS = 200;
export const BUILD_MAX_S = 1200;
export const ANSWER_P95_MAX_MS = 150;
export const LAG_P95_MAX_S = 30;
export const COMPARISONS_MIN = 5000;
/** A slice of the daily comparison that takes longer is a finding. */
export const SLICE_MAX_MS = 4000;
/** Seeding the data set needs about this much; with less it cannot be measured here at all. */
export const FREE_BYTES_MIN = 20 * 1024 ** 3;
export const STAGE_FILE = join('.tmp', 'ts9b-totals.json');
const PID_FILE = join('.tmp', 'ts9b-totals.pid');
const HARNESS = 'tools/kpi/totals-run.ts';
const ORACLE = 'packages/records/test/rollup/oracle.slow.test.ts';

export const TARGETS = {
  'TS9B-KT1': `p95 <= ${ANSWER_P95_MAX_MS} ms for each of 3 questions`,
  'TS9B-KT2': `0 differences in >= ${COMPARISONS_MIN} comparisons`,
  'TS9B-KT3': `p95 <= ${LAG_P95_MAX_S} s from a save to its inclusion`,
  'TS9B-KT4': `<= ${BUILD_MAX_S} s for each rollup`,
};

/** The options that measure on the volume data, in this order: their parts and their KPI. */
export const VOLUME = {
  build: { stages: ['build.A', 'build.B', 'build.C'], kpi: 'TS9B-KT4', reading: buildReading },
  together: { stages: ['together'], label: 'TS9B together', row: togetherRow },
  answers: { stages: ['answers'], kpi: 'TS9B-KT1', reading: answersReading },
  lag: {
    stages: ['lag.steady', 'lag.rebuild', 'lag.burst'],
    kpi: 'TS9B-KT3',
    reading: lagReading,
  },
  check: { stages: ['check'], label: 'TS9B daily check', row: checkRow },
};
const ALL_STAGES = Object.values(VOLUME).flatMap((v) => v.stages);

/** The code whose speed is measured, and this tool: a change of it makes a stage worthless. */
export const MEASURED = [
  'packages/records/src/store/rollup',
  'packages/records/src/store/totals.ts',
  'packages/records/src/store/totals-sql.ts',
  'packages/records/src/rollup/constants.ts',
  'packages/server/src/jobs/totals-sync.ts',
  'packages/server/src/jobs/totals-check.ts',
  'tools/kpi/totals.mjs',
  HARNESS,
];

/** A hash of the measured files. Builders do not commit, so the commit would say nothing. */
export function codeHash(root = repoRoot, paths = MEASURED) {
  const hash = createHash('sha256');
  const add = (path) => {
    if (statSync(join(root, path)).isDirectory()) {
      for (const name of readdirSync(join(root, path)).sort()) add(`${path}/${name}`);
    } else {
      hash
        .update(`${path}\0`)
        .update(readFileSync(join(root, path)))
        .update('\0');
    }
  };
  for (const path of paths) add(path);
  return hash.digest('hex');
}

// ---------- the readings ----------

/** A reason for which there is no reading. */
export class NotMeasured extends Error {}

const n = (value) => Number(value).toLocaleString('en-US');
const round = (value, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits;
const percent = (share) => `${Math.round(share * 100)} %`;
const oneLine = (text) => String(text).replace(/\s+/g, ' ').replaceAll('|', '/').trim();

/** Throws when a stage is missing or was measured on fewer records than the data set has. */
function full(stages, names) {
  const missing = names.filter((name) => !stages[name]);
  if (missing.length > 0) {
    throw new NotMeasured(
      `${names.length - missing.length} of ${names.length} parts were measured (left: ${missing.join(', ')})`,
    );
  }
  for (const name of names) {
    const { records } = stages[name];
    if (!(records >= RECORDS)) {
      throw new NotMeasured(`${name} held ${n(records ?? 0)} of ${n(RECORDS)} records`);
    }
  }
}

/** Throws unless a sample has exactly its size and every number of it is one. */
function sample(what, values, size) {
  const good = (values ?? []).filter((v) => Number.isFinite(v)).length;
  if (good !== size || values.length !== size) {
    throw new NotMeasured(`${what}: ${n(good)} of ${n(size)} were timed`);
  }
  return p95(values);
}

/** TS9B-KT4: the slowest of the three builds. */
export function buildReading(stages) {
  full(stages, VOLUME.build.stages);
  const built = VOLUME.build.stages.map((name) => stages[name]);
  const value = Math.max(...built.map((b) => b.seconds));
  if (!Number.isFinite(value)) throw new NotMeasured('a build has no time');
  const parts = built.map(
    (b) =>
      `${b.rollup} ${b.seconds} s (${n(b.rows)} rows, ${round(b.rows / b.records, 4)} per member; batch ${b.batchMs} ms, job at work ${percent(b.worked)})`,
  );
  return {
    value,
    pass: value <= BUILD_MAX_S,
    said: `slowest build ${value} s; each of ${n(RECORDS)} records, one after the other: ${parts.join('; ')}`,
  };
}

/** TS9B-KT1: the worst p95 of the three questions. */
export function answersReading(stages) {
  full(stages, VOLUME.answers.stages);
  const { shapes } = stages.answers;
  if (shapes.length !== 3) throw new NotMeasured(`${shapes.length} of 3 questions were asked`);
  const each = shapes.map((s) => ({ name: s.name, p95: sample(s.name, s.ms, CALLS) }));
  const value = Math.max(...each.map((e) => e.p95));
  return {
    value,
    pass: value <= ANSWER_P95_MAX_MS,
    said: `worst p95 ${value} ms; ${CALLS} calls of each question over ${n(RECORDS)} records, all from stored totals and equal to the live answer: ${each.map((e) => `${e.name} p95 ${e.p95} ms`).join('; ')}`,
  };
}

/** What each part of the lag saves: one at a time, and before that as fast as it goes. */
export const LAG_SAVES = {
  'lag.steady': { paced: 300, burst: 0 },
  'lag.rebuild': { paced: 100, burst: 0 },
  'lag.burst': { paced: 100, burst: 10_000 },
};

/** TS9B-KT3: the worst p95 of the three parts; the burst's own saves count as a sample too. */
export function lagReading(stages) {
  full(stages, VOLUME.lag.stages);
  const seconds = {};
  for (const [name, { paced, burst }] of Object.entries(LAG_SAVES)) {
    const s = stages[name];
    const of = [sample(`${name}, saves`, s.paced, paced)];
    if (burst > 0) of.push(sample(`${name}, saves of the burst`, s.burst, burst));
    // To the millisecond: rounded further, 30.04 s would count as 30 and pass.
    seconds[name] = of.map((ms) => round(ms / 1000, 3));
  }
  if (!(stages['lag.rebuild'].rebuilds >= 1)) {
    throw new NotMeasured('lag.rebuild: no rollup was built anew during the saves');
  }
  const value = Math.max(...Object.values(seconds).flat());
  const [after, during] = seconds['lag.burst'];
  return {
    value,
    pass: value <= LAG_P95_MAX_S,
    said: `worst p95 ${value} s; 300 saves, one a second: ${seconds['lag.steady'][0]} s; 100 saves while a rollup was built anew: ${seconds['lag.rebuild'][0]} s; 100 saves after a burst of 10,000 in ${stages['lag.burst'].burstSeconds} s: ${after} s, the burst itself ${during} s; ${n(RECORDS)} records`,
  };
}

/** The row of `--together`: no target. */
export function togetherRow(stages) {
  full(stages, VOLUME.together.stages);
  const { seconds } = stages.together;
  const each = Object.entries(seconds).map(([name, s]) => `${name} ${s} s`);
  return {
    said: `three rollups at once: all live after ${Math.max(...Object.values(seconds))} s; ${each.join(', ')}; ${n(RECORDS)} records`,
    verdict: 'no target',
  };
}

/** The row of `--check`. What was not compared, failed or took too long is a finding, never "ok". */
export function checkRow(stages) {
  full(stages, VOLUME.check.stages);
  const { seconds, slices, unchecked } = stages.check;
  const longest = slices.reduce((a, b) => (b.ms > a.ms ? b : a), { ms: 0, rollup: '-' });
  const slow = [...new Set(slices.filter((s) => s.ms > SLICE_MAX_MS).map((s) => s.rollup))];
  const findings = [
    ...unchecked.map((u) => `rollup ${u.rollup} was not found right: ${u.why}`),
    ...slow.map((name) => {
      const worst = Math.max(...slices.filter((s) => s.rollup === name).map((s) => s.ms));
      return `a slice of rollup ${name} took ${round(worst / 1000)} s, over ${SLICE_MAX_MS / 1000} s`;
    }),
  ];
  if (slices.length === 0) findings.push('nothing was compared');
  return {
    said: `total ${seconds} s, longest slice ${round(longest.ms / 1000)} s (rollup ${longest.rollup}); ${slices.length} slices over 4 rollups of ${n(RECORDS)} records`,
    verdict: findings.length > 0 ? `finding: ${findings.join('; ')}` : 'no target; no finding',
  };
}

const ORACLE_LINE = /^TS9B-KT2: (\d+) comparisons, (\d+) differences, (\d+) live$/m;

/** TS9B-KT2 from the output of the slow oracle: its line, and the exit code of its run. */
export function exactnessReading(output, status) {
  const m = ORACLE_LINE.exec(output);
  if (!m) throw new NotMeasured(`the oracle printed no TS9B-KT2 line (exit ${status})`);
  const [comparisons, differences, live] = m.slice(1).map(Number);
  const said = `${n(differences)} differences in ${n(comparisons)} comparisons answered from stored totals (${n(live)} more answered live)`;
  // A difference counts, however many were compared.
  if (differences > 0) return { value: differences, pass: false, said };
  if (comparisons < COMPARISONS_MIN) {
    throw new NotMeasured(
      `${n(comparisons)} of at least ${n(COMPARISONS_MIN)} comparisons were answered from stored totals`,
    );
  }
  if (status !== 0) throw new NotMeasured(`the oracle failed (exit ${status}) after ${said}`);
  return { value: 0, pass: true, said };
}

// ---------- the stage file ----------

/** The stages of an earlier call, when they are of this data set, this step and this code. */
export function readStages(root, key) {
  try {
    const kept = JSON.parse(readFileSync(join(root, STAGE_FILE), 'utf8'));
    const same = ['step', 'marker', 'hash'].every((k) => kept[k] === key[k]);
    if (same && kept.stages && kept.recorded) return kept;
  } catch {
    // none, or cut off while it was written
  }
  return null;
}

function writeStages(root, kept) {
  const file = join(root, STAGE_FILE);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(kept)}\n`);
}

// ---------- the run ----------

export function parseArgs(argv) {
  const known = [...Object.keys(VOLUME), 'exactness', 'clean', 'gate'];
  const given = argv.map((a) => a.replace(/^--/, ''));
  const unknown = given.filter((a, i) => !known.includes(a) || !argv[i].startsWith('--'));
  if (unknown.length > 0) throw new Error(`unknown argument ${unknown.join(', ')}`);
  const has = (name) => given.includes(name);
  const volume = Object.keys(VOLUME).filter(has);
  const alone = has('exactness') || has('clean');
  return {
    volume: volume.length > 0 || alone ? volume : Object.keys(VOLUME),
    exactness: has('exactness'),
    clean: has('clean'),
    gate: has('gate'),
  };
}

/**
 * Runs the command; resolves to its exit code. `io` is what it does outside its files:
 * `databases()`, `freeBytes()`, `ready()` (`{ marker }` or `{ reason }`), `measure(stage)`
 * (`{ result }` or `{ reason }`), `oracle()` (`{ output, status }`), `clean()`, `hash()`, `log(line)`
 * and `stopped()` (the signal that ends the run, if any).
 */
export async function runTotals({ argv, root, env, io, now = () => new Date() }) {
  const args = parseArgs(argv);
  const step = stepTag(root, { K3_STEP: env.TS9B_STEP });
  const time = () => now().toISOString();
  let failed = false;
  let missed = false;

  const entry = (kpi, reading) => record(kpi, { ...reading, target: TARGETS[kpi] }, argv, root);
  const row = (label, said, verdict) => {
    logRow(root, `| ${time().slice(0, 10)} | ${step} | ${label} | ${oneLine(said)} | ${verdict} |`);
    io.log(`${label}: ${said}${verdict ? `; ${verdict}` : ''}`);
  };
  const started = (kpi) =>
    entry(kpi, { value: null, pass: false, detail: `not measured: started ${step} ${time()}` });
  const none = (kpi, why) => {
    failed = true;
    const text = `not measured: ${oneLine(why).replace(/^not measured: /, '')}`;
    entry(kpi, { value: null, pass: false, detail: `${text} (${step} ${time()})` });
    row(kpi, text, '');
  };
  /** What the last row of this step about `label` in docs/KPI_LOG.md says; undefined without one. */
  const lastSaid = (label) => {
    const file = join(root, 'docs', 'KPI_LOG.md');
    const lines = existsSync(file) ? readFileSync(file, 'utf8').split('\n') : [];
    return lines
      .findLast((line) => line.includes(`| ${step} | ${label} |`))
      ?.split('|')[4]
      .trim();
  };
  /** Writes a reading; its time is that of the measurement, not of the writing. */
  const write = (kpi, { value, pass, said }, at, withRow = true) => {
    if (!pass) missed = true;
    entry(kpi, { value, pass, detail: `${step} ${at}: ${said}` });
    if (withRow) row(kpi, said, pass ? 'target met' : 'target missed');
  };
  const clean = async () => {
    await io.clean();
    rmSync(join(root, STAGE_FILE), { force: true });
  };

  const asked = args.volume.map((name) => VOLUME[name]);
  for (const { kpi } of asked) if (kpi) started(kpi);

  if (args.exactness) {
    started('TS9B-KT2');
    const { output, status } = await io.oracle();
    try {
      write('TS9B-KT2', exactnessReading(output, status), time());
    } catch (e) {
      if (!(e instanceof NotMeasured)) throw e;
      none('TS9B-KT2', io.stopped() ? `stopped by ${io.stopped()}` : e.message);
    }
  }

  if (asked.length > 0 && !io.stopped()) await volume();
  // After a stop nothing more is done: the rollups and the stage file wait for the next call.
  if (args.clean && !io.stopped()) await clean();
  return failed || io.stopped() || (args.gate && missed) ? 1 : 0;

  async function volume() {
    /** Nothing can be measured: every KPI asked for says why. */
    const refuse = (why) => {
      failed = true;
      for (const { kpi } of asked) if (kpi) none(kpi, why);
    };
    let databases;
    try {
      databases = io.databases();
    } catch {
      return refuse('the database server cannot be reached');
    }
    if (!databases.includes(DATABASE)) {
      const free = io.freeBytes();
      if (free >= FREE_BYTES_MIN) {
        return refuse(`database ${DATABASE} is missing (pnpm kpi:k3 seeds it)`);
      }
      // It cannot be seeded either: K3 and the three KPIs say so, whichever part was asked for.
      const gb = (bytes) => Math.floor(bytes / 1024 ** 3);
      const why = `database ${DATABASE} is missing and ${gb(free)} GB are free, under the ${gb(FREE_BYTES_MIN)} GB its data set needs`;
      failed = true;
      for (const { kpi } of Object.values(VOLUME)) if (kpi) none(kpi, why);
      const k3Step = env.K3_STEP || step;
      recordNotMeasured(root, time().slice(0, 10), k3Step, why, argv);
      io.log(`K3: not measured: ${why}`);
      return;
    }
    const ready = await io.ready();
    if (ready.reason) return refuse(ready.reason);

    const key = { step, marker: ready.marker, hash: io.hash() };
    let kept = readStages(root, key);
    if (kept) io.log(`going on; measured already: ${Object.keys(kept.stages).join(', ')}`);
    else {
      // What other code built is no part of this measurement.
      await clean();
      kept = { ...key, stages: {}, recorded: {} };
      writeStages(root, kept);
    }

    let lost;
    for (const { stages, kpi, label, reading, row: rowOf } of asked) {
      // What an earlier call measured in full needs nothing of the part that failed now.
      let why = stages.every((name) => kept.stages[name]) ? undefined : lost;
      for (const name of stages) {
        if (why || kept.stages[name]) continue;
        const { result, reason } = await io.measure(name);
        if (result) {
          kept.stages[name] = { ...result, at: time() };
          writeStages(root, kept);
        } else {
          const done = stages.filter((s) => kept.stages[s]);
          why = `${name}: ${reason}${done.length > 0 ? `; measured before: ${done.join(', ')}` : ''}`;
          // The other parts need the same rollups, and a stop ends them all.
          if (io.stopped()) lost = `stopped by ${io.stopped()}`;
          else if (name.startsWith('build.')) lost = `the rollups were not built (${why})`;
        }
      }
      try {
        if (why) throw new NotMeasured(why);
        const id = kpi ?? label;
        const at = stages
          .map((s) => kept.stages[s].at)
          .sort()
          .at(-1);
        const read = (kpi ? reading : rowOf)(kept.stages);
        // A reading of an earlier call is written into the entry again. Its row is there already,
        // unless a call between the two could not measure: the last row is then "not measured".
        const withRow = !kept.recorded[id] || lastSaid(id) !== oneLine(read.said);
        if (kpi) write(kpi, read, at, withRow);
        else if (withRow) row(label, read.said, read.verdict);
        kept.recorded[id] = at;
        writeStages(root, kept);
      } catch (e) {
        if (!(e instanceof NotMeasured)) throw e;
        failed = true;
        if (kpi) none(kpi, e.message);
        else row(label, `not measured: ${e.message}`, '');
      }
    }
    if (!io.stopped() && ALL_STAGES.every((name) => kept.stages[name])) await clean();
  }
}

// ---------- outside ----------

/** What the harness printed after `prefix`, on the last such line; undefined without one. */
export function lineAfter(output, prefix) {
  return output
    .split('\n')
    .findLast((line) => line.startsWith(prefix))
    ?.slice(prefix.length);
}

/** The real `io`: child processes that end with this one, and the local database server. */
function realIo() {
  let child = null;
  let signal = null;
  for (const name of ['SIGTERM', 'SIGINT', 'SIGHUP']) {
    process.on(name, () => {
      signal ??= name;
      child?.kill('SIGTERM');
    });
  }
  /** Runs a command to its end; its output is kept, and shown but for the lines of the harness. */
  const run = (command, args, env = {}) =>
    new Promise((resolve) => {
      let output = '';
      if (signal) return resolve({ output, status: signal });
      child = spawn(command, args, {
        cwd: repoRoot,
        env: { ...process.env, ...env },
        // The pipe tells the harness when this process is gone.
        stdio: ['pipe', 'pipe', 'inherit'],
      });
      let rest = '';
      child.stdout.on('data', (chunk) => {
        output += chunk;
        const lines = (rest + chunk).split('\n');
        rest = lines.pop();
        for (const line of lines) if (line && !line.startsWith('TOTALS_')) console.log(line);
      });
      child.on('error', (e) => resolve({ output, status: e.message }));
      child.on('close', (code, by) => {
        child = null;
        resolve({ output, status: code ?? by });
      });
    });
  const harness = async (...args) => {
    const env = { TSX_TSCONFIG_PATH: join(repoRoot, 'tools/dev/tsconfig.json') };
    const { output, status } = await run(
      process.execPath,
      ['--import', 'tsx', HARNESS, ...args],
      env,
    );
    const reason = signal
      ? `stopped by ${signal}`
      : (lineAfter(output, 'TOTALS_REFUSED ') ?? `the harness ended without a result (${status})`);
    return { output, status, reason };
  };
  return {
    stopped: () => signal,
    log: (line) => console.log(`kpi:totals: ${line}`),
    databases: () => psql('select datname from pg_database').split('\n'),
    freeBytes() {
      const { bavail, bsize } = statfsSync(psql('show data_directory'));
      return bavail * bsize;
    },
    hash: () => codeHash(),
    async ready() {
      const k3 = await run(process.execPath, ['tools/kpi/k3-ready.mjs']);
      if (k3.status !== 0) {
        const said = lineAfter(k3.output, 'k3-ready: ') ?? 'k3-ready.mjs could not look';
        return { reason: `the data set is not ready (${said})` };
      }
      const { output, status, reason } = await harness('ready');
      const text = lineAfter(output, 'TOTALS_READY ');
      return status === 0 && text ? JSON.parse(text) : { reason };
    },
    async measure(stage) {
      console.log(`kpi:totals: measuring ${stage}`);
      const { output, status, reason } = await harness('part', stage);
      const text = lineAfter(output, 'TOTALS_RESULT ');
      return status === 0 && text ? { result: JSON.parse(text) } : { reason };
    },
    async clean() {
      if (!psql('select datname from pg_database').split('\n').includes(DATABASE)) return;
      const { status, reason } = await harness('clean');
      if (status !== 0) throw new Error(`the data set was not cleaned: ${reason}`);
    },
    // Vitest itself, not `pnpm exec`: a stop then reaches it.
    oracle: () =>
      run(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', ORACLE], {
        ERP_SLOW_TESTS: '1',
      }),
  };
}

/** The id of a process that runs this command already: a lost shell can leave one. */
function otherRun(root) {
  try {
    const pid = Number(readFileSync(join(root, PID_FILE), 'utf8'));
    const line = readFileSync(`/proc/${pid}/cmdline`, 'utf8');
    return pid !== process.pid && line.includes('kpi/totals.mjs') ? pid : null;
  } catch {
    return null;
  }
}

if (isMain(import.meta.url)) {
  const pid = otherRun(repoRoot);
  if (pid) {
    console.error(`kpi:totals: process ${pid} is measuring already; nothing was changed`);
    process.exit(1);
  }
  mkdirSync(join(repoRoot, '.tmp'), { recursive: true });
  writeFileSync(join(repoRoot, PID_FILE), String(process.pid));
  try {
    process.exitCode = await runTotals({
      argv: process.argv.slice(2),
      root: repoRoot,
      env: process.env,
      io: realIo(),
    });
  } catch (e) {
    console.error(`kpi:totals: ${e.message}`);
    process.exitCode = 1;
  } finally {
    rmSync(join(repoRoot, PID_FILE), { force: true });
  }
  if (existsSync(join(repoRoot, STAGE_FILE))) {
    console.log(`kpi:totals: ${STAGE_FILE} is kept; the next call goes on (--clean ends it)`);
  }
}
