// K4's request latency against a base commit (TPERFS04a, QPERF.3 of autobuild/SPEC.md): runs the
// upgrade rehearsal (`pnpm rehearse:upgrade`) of a base commit and of a head commit (or of this
// working tree) on this machine, one at a time and alternating, and says whether the head's
// median p95 is at "main's level on the same machine".
//
//   node tools/kpi/k4-compare.mjs --base <commit> [--head <commit>] [--rounds N] [--out FILE]
//                                 [--gate] [--keep] [--head-harness]
//   node tools/kpi/k4-compare.mjs --cause <result file> [<result file> …]
//
// A commit runs from a detached git worktree outside the repository (the system's temporary
// folder) with its own install; without `--head` the head is this working tree. The runs share
// the database `erp_rehearsal`, so they never overlap; before each the command waits (at most 5
// minutes) until the 1-minute load average is below 2. Each run's `K4_RESULT` line is read with
// `parseResult` of tools/kpi/k4.mjs; a run without one is a refusal (exit 1, no result file, a
// "no reading" row in docs/KPI_LOG.md). A run that missed K4's own target is kept, with
// `targetMet: false`. `--head-harness` copies this tree's tools/rehearse into each worktree, so
// an older tree reports `latencyBy` (where the time goes) too; it is refused for a commit whose
// tools/rehearse differs from the one at the plan commit of track TPERF. Writes the result file
// (default docs/acceptance/k4-vs-base.json) and one row of docs/KPI_LOG.md; never touches
// autobuild/kpi.json. Exits 0 once measured; with `--gate`, 1 unless the verdict is "at level".
// The worktrees are removed at the end unless `--keep`.
//
// `--cause` measures nothing and writes nothing: it pools the runs of result files of one base
// and one head commit and prints `K4_CAUSE {json}`, the cause the rule of `causeOf` names.
import { spawn, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { loadavg, tmpdir } from 'node:os';
import { dirname, isAbsolute, join, sep } from 'node:path';
import { stepTag as k3StepTag, logRow } from './k3.mjs';
import { k4Reading, MIN_REQUESTS, parseResult } from './k4.mjs';
import { isMain, repoRoot } from './lib.mjs';

export const MIN_ROUNDS = 3;
export const DEFAULT_ROUNDS = 3;
export const RESULT_FILE = join('docs', 'acceptance', 'k4-vs-base.json');
/** The spec's target: K4's p95 at most 0.6 s on the same machine (never loosened). */
export const LEVEL_MS = 600;
/** Above the level, "main's level" is the base's median p95 plus 10 %. */
export const LEVEL_FACTOR = 1.1;
/** The machine is quiet enough for a run below this 1-minute load average… */
export const QUIET_LOAD = 2;
/** …waited for at most this long, looking every `QUIET_POLL_MS`. */
export const QUIET_WAIT_MS = 5 * 60_000;
export const QUIET_POLL_MS = 5_000;
/** The commit that planned track TPERF: its tools/rehearse is the harness `--head-harness` copies onto. */
export const PLAN_GREP = '^autobuild: plan for erp-final-TPERF';
export const HARNESS_DIR = join('tools', 'rehearse');
const CAUSE_MARKER = 'K4_CAUSE ';

/** A reason the comparison cannot give a reading. */
export class Refusal extends Error {}

const round1 = (n) => Math.round(n * 10) / 10;
const finite = (n) => typeof n === 'number' && Number.isFinite(n);

/** The options of the command line; throws a Refusal on a missing or bad value. */
export function parseArgs(argv) {
  const opts = {
    base: null,
    head: null,
    rounds: DEFAULT_ROUNDS,
    out: RESULT_FILE,
    gate: false,
    keep: false,
    headHarness: false,
    cause: null,
  };
  const value = (name, raw) => {
    if (raw === undefined || raw === '' || raw.startsWith('--')) {
      throw new Refusal(`${name} needs a value`);
    }
    return raw;
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--base') opts.base = value('--base', argv[++i]);
    else if (arg === '--head') opts.head = value('--head', argv[++i]);
    else if (arg === '--out') opts.out = value('--out', argv[++i]);
    else if (arg === '--rounds') {
      const raw = value('--rounds', argv[++i]);
      opts.rounds = Number(raw);
      if (!Number.isInteger(opts.rounds) || opts.rounds < MIN_ROUNDS) {
        throw new Refusal(`--rounds must be a whole number of at least ${MIN_ROUNDS}`);
      }
    } else if (arg === '--gate') opts.gate = true;
    else if (arg === '--keep') opts.keep = true;
    else if (arg === '--head-harness') opts.headHarness = true;
    else if (arg === '--cause') {
      opts.cause = [];
      while (i + 1 < argv.length && !argv[i + 1].startsWith('--')) opts.cause.push(argv[++i]);
      if (opts.cause.length === 0) throw new Refusal('--cause needs at least one result file');
    } else throw new Refusal(`unknown argument ${arg}`);
  }
  if (opts.cause === null && !opts.base) throw new Refusal('--base <commit> is required');
  return opts;
}

/** The median of a non-empty list: the middle value, or the mean of the two middle values. */
export function median(values) {
  if (values.length === 0) throw new Error('the median of no values');
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * The order of the runs: `rounds` pairs whose order alternates, so drift of the machine falls
 * on both trees alike: base, head, head, base, base, head, …
 */
export function runOrder(rounds) {
  if (!Number.isInteger(rounds) || rounds < MIN_ROUNDS) {
    throw new Refusal(`at least ${MIN_ROUNDS} rounds are needed, got ${rounds}`);
  }
  const order = [];
  for (let i = 0; i < rounds; i += 1) {
    order.push(...(i % 2 === 0 ? ['base', 'head'] : ['head', 'base']));
  }
  return order;
}

/** The step a result belongs to: `K4_STEP`, else the current step of the state file, else `manual`. */
export function stepTag(root, env = process.env) {
  return k3StepTag(root, { K3_STEP: env.K4_STEP });
}

/** True when the rehearsal's result meets K4's own target (`k4Reading` of tools/kpi/k4.mjs). */
export function targetMetOf(r) {
  if (!Number.isInteger(r.total) || r.total < MIN_REQUESTS) return false;
  return k4Reading(r).pass;
}

/**
 * One run of a rehearsal's output: `{ p50Ms, p95Ms, maxMs, total, failed, targetMet, phases,
 * steady }` (`phases` and `steady` from `latencyBy`, `null` when the harness has none). Throws a
 * Refusal when the output holds no readable `K4_RESULT` line or no latency.
 */
export function runOf(output) {
  const r = parseResult(output);
  if (!r) throw new Refusal('the rehearsal printed no readable K4_RESULT line');
  const l = r.latencyMs;
  if (!finite(l?.p50) || !finite(l?.p95) || !finite(l?.max)) {
    throw new Refusal('the K4_RESULT line has no request latency');
  }
  return {
    p50Ms: l.p50,
    p95Ms: l.p95,
    maxMs: l.max,
    total: r.total,
    failed: r.failed,
    targetMet: targetMetOf(r),
    phases: r.latencyBy?.phases ?? null,
    steady: r.latencyBy?.steady ?? null,
  };
}

/** "Main's level on the same machine": 600 ms, or 1.1 times the base's median p95 above that. */
export function limitFor(baseMedianP95Ms) {
  return baseMedianP95Ms > LEVEL_MS ? Math.round(baseMedianP95Ms * LEVEL_FACTOR) : LEVEL_MS;
}

/** One tree's side of the result: its runs and their median p95. */
function side(runs) {
  return { runs, medianP95Ms: round1(median(runs.map((r) => r.p95Ms))) };
}

/** The object written to the result file. */
export function buildResult({ step, at, rounds, base, head }) {
  const b = side(base.runs);
  const h = side(head.runs);
  const limitMs = limitFor(b.medianP95Ms);
  const atLevel = head.runs.every((r) => r.targetMet) && h.medianP95Ms <= limitMs;
  return {
    step,
    at,
    rounds,
    levelMs: LEVEL_MS,
    base: { commit: base.commit, runs: b.runs, medianP95Ms: b.medianP95Ms },
    head: {
      commit: head.commit,
      worktree: head.commit === null,
      runs: h.runs,
      medianP95Ms: h.medianP95Ms,
    },
    limitMs,
    verdict: atLevel ? 'at level' : 'above level',
    specTargetMet: h.medianP95Ms <= LEVEL_MS,
  };
}

const p95List = (runs) => runs.map((r) => r.p95Ms).join(', ');

/** The docs/KPI_LOG.md row of a result. */
export function resultRow(result) {
  const date = result.at.slice(0, 10);
  const base = result.base.commit.slice(0, 7);
  return (
    `| ${date} | ${result.step} | K4 p95 | head median ${result.head.medianP95Ms} ms (${p95List(result.head.runs)}); ` +
    `base ${base} median ${result.base.medianP95Ms} ms (${p95List(result.base.runs)}) | ` +
    `${result.verdict}; limit ${result.limitMs} ms; 0.6 s ${result.specTargetMet ? 'met' : 'not met'}; ` +
    'node tools/kpi/k4-compare.mjs |'
  );
}

/** The docs/KPI_LOG.md row of a comparison that ended without a reading. */
export function noReadingRow(date, tag, reason) {
  const text = String(reason).replace(/\s+/g, ' ').replaceAll('|', '/').trim();
  return `| ${date} | ${tag} | K4 p95 | no reading: ${text} | |`;
}

/** The path of a commit's worktree: outside the repository, in the system's temporary folder. */
export function worktreeDir(role, shortSha, tmp = tmpdir()) {
  return join(tmp, `k4-${role}-${shortSha}`);
}

/** True when `link` resolves to a path inside `dir` (both by real path). */
export function resolvesInside(link, dir) {
  try {
    const real = realpathSync(link);
    const root = realpathSync(dir);
    return real.startsWith(root + sep);
  } catch {
    return false;
  }
}

/**
 * The refusal of `--head-harness` for a commit: `changed` lists the files of tools/rehearse that
 * differ between the plan commit and the commit; any is a refusal.
 */
export function harnessRefusal(sha, changed, plan) {
  if (changed.length === 0) return null;
  return new Refusal(
    `--head-harness: tools/rehearse of ${sha.slice(0, 7)} differs from the plan commit ${plan.slice(0, 7)} ` +
      `(${changed.slice(0, 5).join(', ')}${changed.length > 5 ? ', …' : ''}); its harness would not be the one copied`,
  );
}

/**
 * Waits until the 1-minute load average is below `below`, at most `maxMs`. Resolves to
 * `{ quiet, load, waitedMs }`; never throws (a busy machine is reported, the run goes on).
 */
export async function waitForQuiet({
  load = () => loadavg()[0],
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  now = () => Date.now(),
  below = QUIET_LOAD,
  maxMs = QUIET_WAIT_MS,
  everyMs = QUIET_POLL_MS,
} = {}) {
  const start = now();
  for (;;) {
    const current = load();
    const waitedMs = now() - start;
    if (current < below) return { quiet: true, load: current, waitedMs };
    if (waitedMs >= maxMs) return { quiet: false, load: current, waitedMs };
    await sleep(Math.min(everyMs, maxMs - waitedMs));
  }
}

// ---------------------------------------------------------------------------------------------
// The cause rule.

/** The numbers of one run the rule compares: steady p50 and p95, total p95. */
function numbersOf(run, where) {
  const s = run.steady;
  if (!finite(s?.p50) || !finite(s?.p95) || !finite(run.p95Ms)) {
    throw new Refusal(
      `${where}: a run without the steady latency (latencyBy); measure with --head-harness`,
    );
  }
  return { steadyP50Ms: s.p50, steadyP95Ms: s.p95, totalP95Ms: run.p95Ms };
}

/**
 * The runs of result files of one base and one head commit, pooled: `{ base, head, commits }`.
 * `files` are `{ name, result }`. Throws a Refusal for files of other commits.
 */
export function poolRuns(files) {
  if (files.length === 0) throw new Refusal('--cause needs at least one result file');
  const first = files[0].result;
  const commits = { base: first?.base?.commit, head: first?.head?.commit ?? null };
  const pooled = { base: [], head: [] };
  for (const { name, result } of files) {
    if (!Array.isArray(result?.base?.runs) || !Array.isArray(result?.head?.runs)) {
      throw new Refusal(`${name} is not a K4 comparison result`);
    }
    if (result.base.commit !== commits.base || (result.head.commit ?? null) !== commits.head) {
      throw new Refusal(
        `${name} compares ${String(result.head.commit).slice(0, 7)} with ${String(result.base.commit).slice(0, 7)}, ` +
          `not ${String(commits.head).slice(0, 7)} with ${String(commits.base).slice(0, 7)}`,
      );
    }
    for (const tree of ['base', 'head']) {
      result[tree].runs.forEach((run, i) => {
        pooled[tree].push(numbersOf(run, `${name} ${tree} run ${i + 1}`));
      });
    }
  }
  if (pooled.base.length === 0 || pooled.head.length === 0) {
    throw new Refusal('the result files hold no run of one of the trees');
  }
  return { ...pooled, commits };
}

const NUMBERS = ['steadyP50Ms', 'steadyP95Ms', 'totalP95Ms'];

/**
 * The cause of a slower head, from the pooled runs (`poolRuns`). With `n` head runs and the
 * medians over each tree's runs:
 * - `request-cost`: head's median steady p50 >= 1.2 x base's, or head's median steady p95 >=
 *   1.3 x base's, with at least `n - 1` head runs above base's median of that number;
 * - else `stall`: head's median total p95 >= 1.5 x base's, with at least `n - 1` head runs
 *   above base's median total p95;
 * - else `none`; `moreNeeded` when `none`, head's median total p95 > 1.2 x base's and the files
 *   hold fewer than 8 runs of either tree.
 * Also returns `above`: per number, how many head runs lie above base's median.
 */
export function causeOf({ base, head }) {
  const medians = { base: {}, head: {} };
  for (const tree of ['base', 'head']) {
    const runs = tree === 'base' ? base : head;
    for (const k of NUMBERS) medians[tree][k] = median(runs.map((r) => r[k]));
  }
  const n = head.length;
  const above = Object.fromEntries(
    NUMBERS.map((k) => [k, head.filter((r) => r[k] > medians.base[k]).length]),
  );
  const holds = (k, factor) => medians.head[k] >= factor * medians.base[k] && above[k] >= n - 1;
  let cause = 'none';
  if (holds('steadyP50Ms', 1.2) || holds('steadyP95Ms', 1.3)) cause = 'request-cost';
  else if (holds('totalP95Ms', 1.5)) cause = 'stall';
  const moreNeeded =
    cause === 'none' &&
    medians.head.totalP95Ms > 1.2 * medians.base.totalP95Ms &&
    (base.length < 8 || head.length < 8);
  const rounded = (m) => Object.fromEntries(NUMBERS.map((k) => [k, round1(m[k])]));
  return {
    line: {
      cause,
      medians: { base: rounded(medians.base), head: rounded(medians.head) },
      runs: { base: base.length, head: n },
      moreNeeded,
    },
    above,
  };
}

/** The `K4_CAUSE` line of result files: `files` are `{ name, result }`. */
export function causeLine(files) {
  const { line } = causeOf(poolRuns(files));
  return `${CAUSE_MARKER}${JSON.stringify(line)}`;
}

// ---------------------------------------------------------------------------------------------
// The command. Everything below touches git, the database or the file system.

function run(cmd, args, { cwd = repoRoot, capture = false } = {}) {
  return spawnSync(cmd, args, {
    cwd,
    encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'inherit'] : ['ignore', 'inherit', 'inherit'],
    maxBuffer: 64 * 1024 * 1024,
  });
}

function git(args, cwd = repoRoot) {
  const r = run('git', args, { cwd, capture: true });
  if (r.status !== 0)
    throw new Refusal(`\`git ${args.join(' ')}\` failed (${r.status ?? r.error?.message})`);
  return r.stdout.trim();
}

function planCommit() {
  const list = git(['log', '--reverse', '--format=%H', `--grep=${PLAN_GREP}`]);
  const first = list.split('\n').find(Boolean);
  if (!first) throw new Refusal('--head-harness: no plan commit of track TPERF in the history');
  return first;
}

function checkHarness(sha, plan) {
  const changed = git(['diff', '--name-only', plan, sha, '--', HARNESS_DIR])
    .split('\n')
    .filter(Boolean);
  const refusal = harnessRefusal(sha, changed, plan);
  if (refusal) throw refusal;
}

function dropWorktree(dir) {
  if (existsSync(dir)) {
    const r = run('git', ['worktree', 'remove', '--force', dir], { capture: true });
    if (r.status !== 0) rmSync(dir, { recursive: true, force: true });
  }
  run('git', ['worktree', 'prune']);
}

function storeLink(dir) {
  return join(dir, 'packages', 'records', 'node_modules', '@erp', 'db');
}

function prepareTree(dir, sha, harness) {
  let reuse = false;
  if (existsSync(dir)) {
    const head = run('git', ['rev-parse', 'HEAD'], { cwd: dir, capture: true });
    reuse = head.status === 0 && head.stdout.trim() === sha && resolvesInside(storeLink(dir), dir);
    if (!reuse) dropWorktree(dir);
  }
  if (reuse) console.error(`k4-compare: reusing the tree ${dir}`);
  else {
    run('git', ['worktree', 'prune']);
    git(['worktree', 'add', '--detach', dir, sha]);
    let r = run('pnpm', ['install', '--frozen-lockfile', '--offline'], { cwd: dir });
    if (r.status !== 0) {
      console.error('k4-compare: the offline install failed; installing from the registry');
      r = run('pnpm', ['install', '--frozen-lockfile'], { cwd: dir });
    }
    if (r.status !== 0)
      throw new Refusal(`the install of ${dir} failed (${r.status ?? r.error?.message})`);
    if (!resolvesInside(storeLink(dir), dir)) {
      throw new Refusal(
        `the tree's @erp/db does not resolve inside ${dir}; it would run this tree's code`,
      );
    }
  }
  if (harness) {
    const target = join(dir, HARNESS_DIR);
    rmSync(target, { recursive: true, force: true });
    cpSync(join(repoRoot, HARNESS_DIR), target, { recursive: true });
    console.error(`k4-compare: this tree's ${HARNESS_DIR} copied into ${dir}`);
  }
}

let current = null;

/** One `pnpm rehearse:upgrade` in `cwd`, its output passed through and kept in `logFile`. */
function rehearseOnce(cwd, logFile) {
  return new Promise((resolve) => {
    const child = spawn('pnpm', ['rehearse:upgrade'], {
      cwd,
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    current = child;
    let output = '';
    child.stdout.on('data', (chunk) => {
      output += chunk;
      process.stdout.write(chunk);
    });
    child.on('error', () => resolve({ status: -1, output }));
    child.on('exit', (code) => {
      current = null;
      mkdirSync(dirname(logFile), { recursive: true });
      writeFileSync(logFile, output);
      resolve({ status: code ?? 1, output });
    });
  });
}

const USAGE =
  'usage: node tools/kpi/k4-compare.mjs --base <commit> [--head <commit>] [--rounds N] [--out FILE] [--gate] [--keep] [--head-harness]\n' +
  '       node tools/kpi/k4-compare.mjs --cause <result file> [<result file> …]';

function cause(files) {
  try {
    const loaded = files.map((name) => {
      const path = isAbsolute(name) ? name : join(process.cwd(), name);
      let result;
      try {
        result = JSON.parse(readFileSync(path, 'utf8'));
      } catch (e) {
        throw new Refusal(`${name} cannot be read (${e.message})`);
      }
      return { name, result };
    });
    console.log(causeLine(loaded));
    return 0;
  } catch (e) {
    if (!(e instanceof Refusal)) throw e;
    console.error(`k4-compare: ${e.message}`);
    return 1;
  }
}

async function main() {
  const step = stepTag(repoRoot);
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`k4-compare: ${e.message}`);
    console.error(USAGE);
    return 1;
  }
  if (opts.cause) return cause(opts.cause);

  const dirs = [];
  const cleanup = () => {
    if (current) current.kill('SIGTERM');
    if (!opts.keep) for (const dir of dirs.splice(0)) dropWorktree(dir);
  };
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      cleanup();
      process.exit(1);
    });
  }
  try {
    const baseSha = git(['rev-parse', '--verify', `${opts.base}^{commit}`]);
    const headSha = opts.head ? git(['rev-parse', '--verify', `${opts.head}^{commit}`]) : null;
    const order = runOrder(opts.rounds);
    const plan = opts.headHarness ? planCommit() : null;
    if (plan) {
      checkHarness(baseSha, plan);
      if (headSha) checkHarness(headSha, plan);
    }
    const cwd = { base: worktreeDir('base', baseSha.slice(0, 8)), head: repoRoot };
    dirs.push(cwd.base);
    prepareTree(cwd.base, baseSha, opts.headHarness);
    if (headSha) {
      cwd.head = worktreeDir('head', headSha.slice(0, 8));
      dirs.push(cwd.head);
      prepareTree(cwd.head, headSha, opts.headHarness);
    }

    const runs = { base: [], head: [] };
    for (const [i, tree] of order.entries()) {
      const quiet = await waitForQuiet();
      console.error(
        `k4-compare: run ${i + 1} of ${order.length} (${tree}) after ${Math.round(quiet.waitedMs / 1000)} s; ` +
          `1-minute load ${quiet.load.toFixed(2)}${quiet.quiet ? '' : ` (still not below ${QUIET_LOAD} after 5 minutes)`}`,
      );
      const logFile = join(repoRoot, '.tmp', 'k4-compare', `run-${i + 1}-${tree}.log`);
      const { status, output } = await rehearseOnce(cwd[tree], logFile);
      let reading;
      try {
        reading = runOf(output);
      } catch (e) {
        throw new Refusal(
          `run ${i + 1} (${tree}): ${e.message} (\`pnpm rehearse:upgrade\` exited ${status}; output in ${logFile})`,
        );
      }
      runs[tree].push(reading);
      console.error(
        `k4-compare: run ${i + 1} (${tree}): p50 ${reading.p50Ms} ms, p95 ${reading.p95Ms} ms, max ${reading.maxMs} ms; ` +
          `${reading.failed} failed of ${reading.total}; target ${reading.targetMet ? 'met' : 'missed'}`,
      );
    }

    const result = buildResult({
      step,
      at: new Date().toISOString(),
      rounds: opts.rounds,
      base: { commit: baseSha, runs: runs.base },
      head: { commit: headSha, runs: runs.head },
    });
    const file = isAbsolute(opts.out) ? opts.out : join(repoRoot, opts.out);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
    logRow(repoRoot, resultRow(result));
    console.log(
      `K4 p95 vs ${baseSha.slice(0, 7)}: head median ${result.head.medianP95Ms} ms, base median ${result.base.medianP95Ms} ms; ` +
        `${result.verdict} (limit ${result.limitMs} ms); 0.6 s ${result.specTargetMet ? 'met' : 'not met'}`,
    );
    return opts.gate && result.verdict !== 'at level' ? 1 : 0;
  } catch (e) {
    if (!(e instanceof Refusal)) throw e;
    console.error(`k4-compare: no reading recorded: ${e.message}`);
    logRow(repoRoot, noReadingRow(new Date().toISOString().slice(0, 10), step, e.message));
    return 1;
  } finally {
    cleanup();
  }
}

if (isMain(import.meta.url)) {
  process.exitCode = await main();
}
