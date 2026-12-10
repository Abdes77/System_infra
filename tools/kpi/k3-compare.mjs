// K3 against a base commit: times this tree and a base commit (by default the start of the
// track) on the same perf database, interleaved, and says whether this tree's grouped total is
// "not worse" than the base's. `autobuild/CHAIN.md` and `autobuild/SPEC.md` ask a track for K3
// "not worse than `main`"; this command is that comparison.
//
//   node tools/kpi/k3-compare.mjs --base <commit> [--rounds N] [--max-worse PCT] [--list-max MS] [--keep]
//
// It does not seed, migrate or run online steps: `pnpm kpi:k3` does that and runs first. It
// refuses (exit 1, no result file, a "no reading" row in docs/KPI_LOG.md) when the data set is
// not seeded, when `RECORD_INDEX=off`, or when a row of `tenant.record_index_fields` is not ready
// (checked before the first and after the last run), when a run prints no `K3_RESULT` line or
// one without the read condition. The base tree is a detached git worktree outside the
// repository with its own install, so it times its own code; both trees run their own
// `tools/perf/k3-run.ts` against `erp_perf`. Runs alternate (base, branch, branch, base, …).
// Writes docs/acceptance/k3-vs-base.json and one row of docs/KPI_LOG.md; never touches
// autobuild/kpi.json. Exits 0 for "not worse", 1 for "worse" or a refusal. Removes the worktree
// at the end unless `--keep`.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { logRow, stepTag, TOTAL_MAX_MS } from './k3.mjs';
import { isMain, repoRoot } from './lib.mjs';

export const MIN_ROUNDS = 3;
export const DEFAULT_ROUNDS = 3;
export const DEFAULT_MAX_WORSE_PCT = 5;
export const RESULT_FILE = join('docs', 'acceptance', 'k3-vs-base.json');
const MARKER = 'K3_RESULT ';
const CHECK_MARKER = 'K3_COMPARE_CHECK ';

/** A reason the comparison cannot give a reading. */
export class Refusal extends Error {}

const round1 = (n) => Math.round(n * 10) / 10;
const finite = (n) => typeof n === 'number' && Number.isFinite(n);

/** The options of the command line; throws a Refusal on a missing or bad value. */
export function parseArgs(argv) {
  const opts = {
    base: null,
    rounds: DEFAULT_ROUNDS,
    maxWorse: DEFAULT_MAX_WORSE_PCT,
    listMax: null,
    keep: false,
  };
  const number = (name, raw) => {
    const n = Number(raw);
    if (raw === undefined || raw === '' || !Number.isFinite(n)) {
      throw new Refusal(`${name} needs a number`);
    }
    return n;
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--base') {
      opts.base = argv[++i] ?? null;
      if (!opts.base || opts.base.startsWith('--')) throw new Refusal('--base needs a commit');
    } else if (arg === '--rounds') opts.rounds = number('--rounds', argv[++i]);
    else if (arg === '--max-worse') opts.maxWorse = number('--max-worse', argv[++i]);
    else if (arg === '--list-max') opts.listMax = number('--list-max', argv[++i]);
    else if (arg === '--keep') opts.keep = true;
    else throw new Refusal(`unknown argument ${arg}`);
  }
  if (!opts.base) throw new Refusal('--base <commit> is required');
  if (!Number.isInteger(opts.rounds) || opts.rounds < MIN_ROUNDS) {
    throw new Refusal(`--rounds must be a whole number of at least ${MIN_ROUNDS}`);
  }
  if (opts.maxWorse < 0) throw new Refusal('--max-worse must not be negative');
  if (opts.listMax !== null && opts.listMax <= 0) throw new Refusal('--list-max must be positive');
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
 * on both trees alike: base, branch, branch, base, base, branch, …
 */
export function runOrder(rounds) {
  if (!Number.isInteger(rounds) || rounds < MIN_ROUNDS) {
    throw new Refusal(`at least ${MIN_ROUNDS} rounds are needed, got ${rounds}`);
  }
  const order = [];
  for (let i = 0; i < rounds; i += 1) {
    order.push(...(i % 2 === 0 ? ['base', 'branch'] : ['branch', 'base']));
  }
  return order;
}

/**
 * The reading of one run's output: `{ totalMs, listP95Ms }`. Throws a Refusal when there is no
 * `K3_RESULT` line, when it cannot be read, or when the read condition was not applied.
 */
export function parseRun(output) {
  const line = output.split('\n').find((l) => l.startsWith(MARKER));
  if (!line)
    throw new Refusal('the harness printed no K3_RESULT line (it refused the measurement)');
  let r;
  try {
    r = JSON.parse(line.slice(MARKER.length));
  } catch (e) {
    throw new Refusal(`the K3_RESULT line cannot be read (${e.message})`);
  }
  if (!finite(r?.totalMs) || !finite(r?.listP95Ms)) {
    throw new Refusal('the K3_RESULT line cannot be read (a number is missing)');
  }
  if (r.conditionApplied !== true)
    throw new Refusal('the run was timed WITHOUT the read condition');
  return { totalMs: r.totalMs, listP95Ms: r.listP95Ms };
}

/** One tree's side of the result: its readings in run order and their medians. */
export function side(readings) {
  return {
    readings: readings.map(({ totalMs, listP95Ms }) => ({ totalMs, listP95Ms })),
    medianTotalMs: round1(median(readings.map((r) => r.totalMs))),
    medianListP95Ms: round1(median(readings.map((r) => r.listP95Ms))),
  };
}

/**
 * The verdict: "not worse" when `branch / base <= 1 + maxWorse / 100` (compared as
 * `branch * 100 <= base * (100 + maxWorse)`, so the edge is exact) and, when `listMax` is set,
 * the branch's median list p95 is at most `listMax`; else "worse".
 */
export function judge({ baseTotalMs, branchTotalMs, branchListP95Ms, maxWorse, listMax = null }) {
  const ratio = branchTotalMs / baseTotalMs;
  const totalOk = branchTotalMs * 100 <= baseTotalMs * (100 + maxWorse);
  const listOk = listMax === null || branchListP95Ms <= listMax;
  return {
    ratio: Math.round(ratio * 1000) / 1000,
    verdict: totalOk && listOk ? 'not worse' : 'worse',
  };
}

/** The object written to docs/acceptance/k3-vs-base.json. */
export function buildResult({ step, date, base, branch, maxWorse, listMax = null }) {
  const b = side(base.readings);
  const r = side(branch.readings);
  const { ratio, verdict } = judge({
    baseTotalMs: b.medianTotalMs,
    branchTotalMs: r.medianTotalMs,
    branchListP95Ms: r.medianListP95Ms,
    maxWorse,
    listMax,
  });
  return {
    step,
    date,
    base: { commit: base.commit, ...b },
    branch: { commit: branch.commit, dirty: branch.dirty, ...r },
    ratio,
    maxWorsePct: maxWorse,
    listMaxMs: listMax,
    absoluteTotalMaxMs: TOTAL_MAX_MS,
    absoluteMet: r.medianTotalMs <= TOTAL_MAX_MS,
    verdict,
  };
}

/** The docs/KPI_LOG.md row of a result. */
export function resultRow(result) {
  const short = result.base.commit.slice(0, 8);
  const rounds = result.branch.readings.length;
  return `| ${result.date} | ${result.step} | K3 vs base | branch median total ${result.branch.medianTotalMs} ms, base ${result.base.medianTotalMs} ms (ratio ${result.ratio}); list p95 median ${result.branch.medianListP95Ms} ms | ${result.verdict} than ${short}; ${rounds} rounds each; absolute ${result.absoluteTotalMaxMs} ms ${result.absoluteMet ? 'met' : 'not met'} |`;
}

/** The docs/KPI_LOG.md row of a comparison that ended without a reading. */
export function noReadingRow(date, tag, reason) {
  const text = String(reason).replace(/\s+/g, ' ').replaceAll('|', '/').trim();
  return `| ${date} | ${tag} | K3 vs base | no reading: ${text} | |`;
}

/** The path of the base worktree: outside the repository, in the system's temporary folder. */
export function baseDir(shortSha, tmp = tmpdir()) {
  return join(tmp, `k3-base-${shortSha}`);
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

// The check of the perf data set, run with tsx so it can use the perf environment of
// tools/perf/model.ts. As the migrator, inside one transaction, it reads the state rows of the
// record index tenant by tenant (the rows are protected by `app.tenant_id`).
const CHECK_SCRIPT = `
import { pathToFileURL } from 'node:url';
const root = process.argv[1];
const model = await import(pathToFileURL(root + '/tools/perf/model.ts').href);
const { connect } = await import(pathToFileURL(root + '/packages/db/src/migrate.ts').href);
model.usePerfEnv();
const state = await model.readMarker();
const out = { seeded: state !== null, tenants: 0, rows: 0, notReady: 0, bigIndexed: 0, expected: model.INDEXED_KEYS.length };
if (state) {
  const sql = connect(model.migratorUrl());
  try {
    const indexed = model.INDEXED_KEYS.map((k) => state.fields[k]);
    await sql.begin(async (tx) => {
      for (const tenantId of [state.bigTenantId, ...state.smallTenantIds]) {
        await tx.unsafe("select set_config('app.tenant_id', $1, true)", [tenantId]);
        const rows = await tx.unsafe(
          'select count(*)::int as n, count(*) filter (where not ready)::int as not_ready from tenant.record_index_fields',
        );
        out.tenants += 1;
        out.rows += rows[0].n;
        out.notReady += rows[0].not_ready;
        if (tenantId === state.bigTenantId) {
          const big = await tx.unsafe(
            'select count(*)::int as n from tenant.record_index_fields where type_id = $1::uuid and ready and field_id = any($2::uuid[])',
            [state.typeId, indexed],
          );
          out.bigIndexed = big[0].n;
        }
      }
    });
  } finally {
    await sql.end({ timeout: 5 });
  }
}
console.log(${JSON.stringify(CHECK_MARKER)} + JSON.stringify(out));
`;

function checkDataSet(when) {
  if (process.env.RECORD_INDEX === 'off') {
    throw new Refusal('RECORD_INDEX=off: a reading without the record index is not measured');
  }
  const r = run(
    process.execPath,
    ['--import', 'tsx', '--input-type=module', '--eval', CHECK_SCRIPT, repoRoot],
    { capture: true },
  );
  const line = (r.stdout ?? '').split('\n').find((l) => l.startsWith(CHECK_MARKER));
  if (r.status !== 0 || !line) {
    throw new Refusal(
      `the check of the perf data set ${when} failed (${r.status ?? r.error?.message})`,
    );
  }
  const c = JSON.parse(line.slice(CHECK_MARKER.length));
  if (!c.seeded)
    throw new Refusal(
      'the data set is not seeded (no marker row in erp_perf); run `pnpm kpi:k3` first',
    );
  if (c.notReady > 0 || c.bigIndexed !== c.expected) {
    throw new Refusal(
      `the record index is not ready ${when} (${c.notReady} of ${c.rows} state rows not ready; ${c.bigIndexed} of ${c.expected} indexed fields of the K3 type ready)`,
    );
  }
  console.error(
    `k3-compare: record index ready ${when}: ${c.rows} state rows over ${c.tenants} tenants`,
  );
}

function dropWorktree(dir) {
  if (!existsSync(dir)) {
    run('git', ['worktree', 'prune']);
    return;
  }
  const r = run('git', ['worktree', 'remove', '--force', dir], { capture: true });
  if (r.status !== 0) rmSync(dir, { recursive: true, force: true });
  run('git', ['worktree', 'prune']);
}

function storeLink(dir) {
  return join(dir, 'packages', 'records', 'node_modules', '@erp', 'db');
}

function prepareBase(dir, sha) {
  if (existsSync(dir)) {
    const head = run('git', ['rev-parse', 'HEAD'], { cwd: dir, capture: true });
    if (head.status === 0 && head.stdout.trim() === sha && resolvesInside(storeLink(dir), dir)) {
      console.error(`k3-compare: reusing the base tree ${dir}`);
      return;
    }
    dropWorktree(dir);
  }
  run('git', ['worktree', 'prune']);
  git(['worktree', 'add', '--detach', dir, sha]);
  let r = run('pnpm', ['install', '--frozen-lockfile', '--offline'], { cwd: dir });
  if (r.status !== 0) {
    console.error('k3-compare: the offline install failed; installing from the registry');
    r = run('pnpm', ['install', '--frozen-lockfile'], { cwd: dir });
  }
  if (r.status !== 0)
    throw new Refusal(`the install of the base tree failed (${r.status ?? r.error?.message})`);
  if (!resolvesInside(storeLink(dir), dir)) {
    throw new Refusal(
      `the base tree's @erp/db does not resolve inside ${dir}; it would time this tree's code`,
    );
  }
}

function timeOnce(cwd) {
  const r = run('pnpm', ['exec', 'tsx', 'tools/perf/k3-run.ts'], { cwd, capture: true });
  if (r.status !== 0) {
    throw new Refusal(
      `\`pnpm exec tsx tools/perf/k3-run.ts\` in ${cwd} failed (${r.status ?? r.error?.message})`,
    );
  }
  return parseRun(r.stdout ?? '');
}

function main() {
  const date = new Date().toISOString().slice(0, 10);
  const step = stepTag(repoRoot);
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`k3-compare: ${e.message}`);
    console.error(
      'usage: node tools/kpi/k3-compare.mjs --base <commit> [--rounds N] [--max-worse PCT] [--list-max MS] [--keep]',
    );
    return 1;
  }
  let dir = null;
  const cleanup = () => {
    if (dir && !opts.keep) dropWorktree(dir);
    dir = null;
  };
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      cleanup();
      process.exit(1);
    });
  }
  try {
    const baseSha = git(['rev-parse', '--verify', `${opts.base}^{commit}`]);
    const branchSha = git(['rev-parse', 'HEAD']);
    const dirty = git(['status', '--porcelain']) !== '';
    const short = baseSha.slice(0, 8);
    const order = runOrder(opts.rounds);

    checkDataSet('before the first run');
    dir = baseDir(short);
    prepareBase(dir, baseSha);

    const readings = { base: [], branch: [] };
    order.forEach((tree, i) => {
      const reading = timeOnce(tree === 'base' ? dir : repoRoot);
      readings[tree].push(reading);
      console.error(
        `k3-compare: run ${i + 1} of ${order.length} (${tree}): grouped total ${reading.totalMs} ms, list p95 ${reading.listP95Ms} ms`,
      );
    });
    checkDataSet('after the last run');

    const result = buildResult({
      step,
      date,
      base: { commit: baseSha, readings: readings.base },
      branch: { commit: branchSha, dirty, readings: readings.branch },
      maxWorse: opts.maxWorse,
      listMax: opts.listMax,
    });
    const file = join(repoRoot, RESULT_FILE);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
    logRow(repoRoot, resultRow(result));
    console.log(
      `K3 vs ${short}: branch median total ${result.branch.medianTotalMs} ms, base ${result.base.medianTotalMs} ms (ratio ${result.ratio}); list p95 median ${result.branch.medianListP95Ms} ms; ${result.verdict}; absolute ${TOTAL_MAX_MS} ms ${result.absoluteMet ? 'met' : 'not met'}`,
    );
    return result.verdict === 'not worse' ? 0 : 1;
  } catch (e) {
    if (!(e instanceof Refusal)) throw e;
    console.error(`k3-compare: no reading recorded: ${e.message}`);
    logRow(repoRoot, noReadingRow(date, step, e.message));
    return 1;
  } finally {
    cleanup();
  }
}

if (isMain(import.meta.url)) {
  process.exitCode = main();
}
