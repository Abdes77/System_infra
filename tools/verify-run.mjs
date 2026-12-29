// The runner of `pnpm verify` (tools/verify.mjs). Plain Node, no dependencies: verify runs before
// `node_modules` exists.
//
// A run is the ensure phase alone, then lanes that run beside each other; the phases of one lane
// run in turn. A phase that runs beside others is buffered and printed in one block under its
// label when it ends; a phase marked `stream` writes as it goes. A failing phase prints
// `verify: FAILED at "<label>"`; phases that fail within `settleMs` of the first failure are
// named too, then every phase still running is stopped with its whole process tree and reported
// as stopped, never as failed. `--only <phase>` runs ensure and that one phase the same way.
// `--only test --shard <n>/<count>` runs one of `count` parts of the test files, of equal time
// (tools/test/shard-split.mjs): GitHub runs the parts on machines of their own (docs/HOWTO.md, "Keep pnpm verify
// under its limit"). Without arguments verify is always the whole gate.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';

export const PHASE_NAMES = ['ensure', 'typecheck', 'lint', 'check', 'test'];

const seconds = (ms) => (ms / 1000).toFixed(1);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Reads the arguments of verify: none, or `--only <phase>` (also `--only=<phase>`), and with the
 * phase `test` also `--shard <n>/<count>` (one part of the test files).
 * Returns `{ only }`, `{ only, shard }` or `{ error }`.
 */
export function parseArgs(argv, names = PHASE_NAMES) {
  const given = {};
  for (let i = 0; i < argv.length; i++) {
    const [, name, inline] = /^--(only|shard)(?:=(.*))?$/s.exec(argv[i]) ?? [];
    if (!name) {
      return {
        error: `unknown argument "${argv[i]}"; usage: verify [--only <${names.join('|')}> [--shard <n>/<count>]]`,
      };
    }
    const value = inline ?? argv[++i];
    if (name in given) return { error: `--${name} is given more than once` };
    if (value === undefined || value === '') {
      return { error: name === 'only' ? '--only needs a phase name' : '--shard needs <n>/<count>' };
    }
    given[name] = value;
  }
  const { only = null, shard } = given;
  if (only !== null && !names.includes(only)) {
    return { error: `unknown phase "${only}"; one of ${names.join(', ')}` };
  }
  if (shard === undefined) return { only };
  if (only !== 'test') return { error: '--shard goes with --only test' };
  const [, n, count] = /^([1-9]\d*)\/([1-9]\d*)$/.exec(shard) ?? [];
  if (!n || Number(n) > Number(count)) {
    return { error: `"${shard}" is no shard; <n>/<count> with n from 1 to count` };
  }
  return { only, shard };
}

/**
 * The lanes for a machine of `cpus` CPUs. From three CPUs the tests run beside one lane of
 * typecheck, lint and check (the CPUs the tests leave free take it; TVSPS03). On two CPUs or fewer
 * every CPU is taken by the tests and PostgreSQL, so the phases run one after another, the tests
 * last (docs/DECISIONS.md, "TVSP close").
 */
export function lanesFor(cpus) {
  return cpus <= 2
    ? [['typecheck', 'lint', 'check', 'test']]
    : [['typecheck', 'lint', 'check'], ['test']];
}

/**
 * The run for `only` (null: everything). `phases` maps each name of PHASE_NAMES to
 * `{ label, command, args, stream }`; `lanes` lists the names after ensure, lane by lane.
 */
export function plan(phases, lanes, only = null) {
  for (const name of PHASE_NAMES) {
    if (!phases[name]) throw new Error(`verify: no phase "${name}"`);
  }
  const named = lanes.flat();
  const after = PHASE_NAMES.filter((n) => n !== 'ensure');
  if (named.length !== after.length || after.some((n) => !named.includes(n))) {
    throw new Error(`verify: the lanes must name ${after.join(', ')} once each`);
  }
  if (only === null) {
    return { ensure: phases.ensure, lanes: lanes.map((l) => l.map((n) => phases[n])) };
  }
  if (!PHASE_NAMES.includes(only)) throw new Error(`verify: unknown phase "${only}"`);
  return { ensure: phases.ensure, lanes: only === 'ensure' ? [] : [[phases[only]]] };
}

// --- process trees -----------------------------------------------------------------------------

/** The processes below `pid` by depth: [[children], [their children], …], from one `ps` listing. */
function levels(pid) {
  const r = spawnSync('ps', ['-A', '-o', 'pid=', '-o', 'ppid='], { encoding: 'utf8' });
  if (r.status !== 0 || !r.stdout) return [];
  const children = new Map();
  for (const line of r.stdout.split('\n')) {
    const [p, pp] = line.trim().split(/\s+/).map(Number);
    if (!Number.isInteger(p) || !Number.isInteger(pp)) continue;
    if (!children.has(pp)) children.set(pp, []);
    children.get(pp).push(p);
  }
  const out = [];
  const seen = new Set([pid]);
  let level = [pid];
  for (;;) {
    const next = level.flatMap((p) => children.get(p) ?? []).filter((p) => !seen.has(p));
    if (next.length === 0) return out;
    for (const p of next) seen.add(p);
    out.push(next);
    level = next;
  }
}

/** Every process below `pid` (children, their children, …). */
export const descendants = (pid) => levels(pid).flat();

/** True while `pid` exists, a zombie (ended, not yet reaped) included. */
function exists(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}

/** True while `pid` runs; a zombie (ended, not yet reaped) counts as gone. */
export function alive(pid) {
  if (!exists(pid)) return false;
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat.slice(stat.lastIndexOf(')') + 2, stat.lastIndexOf(')') + 3) !== 'Z';
  } catch {
    return existsSync(`/proc/${pid}`) || process.platform !== 'linux';
  }
}

function signal(pid, sig) {
  try {
    process.kill(pid, sig);
  } catch {}
}

/**
 * Sends `sig` to `pid` and everything below it, the deepest processes first, waiting up to a
 * second per level for them to end: a parent still running reaps its children, so no ended
 * process is left behind for the init process (which in a container may never reap it).
 */
async function signalTree(pid, sig, seen) {
  const order = [...levels(pid).reverse(), [pid]];
  for (const level of order) {
    for (const p of level) {
      seen.add(p);
      signal(p, sig);
    }
    const until = Date.now() + 1000;
    while (Date.now() < until && level.some(exists)) await sleep(20);
  }
}

/**
 * Stops the process tree of a phase started as the leader of its own process group: SIGTERM to
 * every descendant (also those that left the group) and to the group, SIGKILL to what still runs
 * after `graceMs`, and waits until none of them runs.
 */
export async function stopTree(pid, graceMs = 5000) {
  const seen = new Set([pid]);
  await signalTree(pid, 'SIGTERM', seen);
  signal(-pid, 'SIGTERM');
  const until = Date.now() + graceMs;
  while (Date.now() < until && [...seen].some(alive)) await sleep(50);
  for (const p of [...seen]) if (alive(p)) await signalTree(p, 'SIGKILL', seen);
  signal(-pid, 'SIGKILL');
  const hard = Date.now() + graceMs;
  while (Date.now() < hard && [...seen].some(alive)) await sleep(50);
}

// --- the run -----------------------------------------------------------------------------------

/**
 * Runs `{ ensure, lanes }` (from `plan`). Options: `cwd`, `env`, `out` and `err` (writable
 * streams), `inherit` (stream phases write straight to this process's terminal), `settleMs`,
 * `graceMs`. Resolves to `{ status, results }`; `results` holds `{ label, state, ms, code }`
 * with state ok, failed or stopped, in the order the phases ended.
 */
export function run(planned, options = {}) {
  const {
    cwd = process.cwd(),
    env = process.env,
    out = process.stdout,
    err = process.stderr,
    inherit = false,
    settleMs = 1000,
    graceMs = 5000,
  } = options;
  const started = Date.now();
  const results = [];
  const running = new Set();
  let firstFailure = null;
  let interrupted = false;
  let stopping = null;
  let stopTimer = null;

  const startPhase = (phase) =>
    new Promise((resolve) => {
      const t0 = Date.now();
      const chunks = [];
      const stdio = phase.stream && inherit ? 'inherit' : 'pipe';
      let child;
      const handle = { phase, stopped: false, pid: null };
      let exited = false;
      const finish = (code) => {
        if (exited) return;
        exited = true;
        running.delete(handle);
        const ms = Date.now() - t0;
        const state = code === 0 && !handle.stopped ? 'ok' : handle.stopped ? 'stopped' : 'failed';
        if (!phase.stream && chunks.length > 0) {
          const text = Buffer.concat(chunks).toString('utf8');
          out.write(`\n--- ${phase.label} ---\n${text}${text.endsWith('\n') ? '' : '\n'}`);
        }
        if (state === 'ok') out.write(`verify: ${phase.label} ok in ${seconds(ms)} s\n`);
        else if (state === 'stopped') {
          out.write(
            `verify: ${phase.label} stopped after ${seconds(ms)} s (another phase failed)\n`,
          );
        } else {
          err.write(`verify: FAILED at "${phase.label}"\n`);
          err.write(`verify: ${phase.label} exited with ${code} after ${seconds(ms)} s\n`);
        }
        results.push({ label: phase.label, state, ms, code });
        if (state === 'failed') onFailure(code);
        resolve(state);
      };
      if (!phase.stream || !inherit) out.write(`verify: ${phase.label} started\n`);
      else out.write(`\nverify: ${phase.label}\n`);
      try {
        child = spawn(phase.command, phase.args ?? [], {
          cwd,
          env,
          detached: process.platform !== 'win32',
          stdio: ['ignore', stdio, stdio],
        });
      } catch (e) {
        chunks.push(Buffer.from(`${e.message}\n`));
        finish(127);
        return;
      }
      handle.pid = child.pid;
      handle.child = child;
      running.add(handle);
      if (stdio === 'pipe') {
        const take = (target) => (chunk) => {
          if (phase.stream) target.write(chunk);
          else chunks.push(chunk);
        };
        child.stdout.on('data', take(out));
        child.stderr.on('data', take(err));
      }
      child.on('error', (e) => {
        chunks.push(Buffer.from(`${e.message}\n`));
        if (phase.stream) err.write(`${e.message}\n`);
        finish(127);
      });
      child.on('exit', (code, sig) => {
        const status = code ?? (sig ? 128 : 1);
        // The output pipes close when every process that holds them has ended; a stray
        // descendant that keeps them open is given a short while, then the phase ends anyway.
        if (stdio !== 'pipe') return finish(status);
        let done = false;
        const end = () => {
          if (done) return;
          done = true;
          finish(status);
        };
        child.on('close', end);
        setTimeout(() => {
          child.stdout?.destroy();
          child.stderr?.destroy();
          end();
        }, 10_000).unref();
      });
    });

  const stopAll = () => {
    if (stopping) return stopping;
    const handles = [...running];
    for (const h of handles) h.stopped = true;
    stopping = Promise.all(handles.filter((h) => h.pid).map((h) => stopTree(h.pid, graceMs)));
    return stopping;
  };

  function onFailure(code) {
    if (firstFailure !== null) return;
    firstFailure = code || 1;
    stopTimer = setTimeout(stopAll, settleMs);
  }

  const runLane = async (lane) => {
    for (const phase of lane) {
      if (firstFailure !== null || interrupted) return;
      const state = await startPhase(phase);
      if (state !== 'ok') return;
    }
  };

  const done = (async () => {
    const ensure = await startPhase(planned.ensure);
    if (ensure === 'ok') await Promise.all(planned.lanes.map(runLane));
    if (stopTimer) clearTimeout(stopTimer);
    await stopAll();
    const total = seconds(Date.now() - started);
    const failed = results.filter((r) => r.state === 'failed');
    if (failed.length === 0 && !interrupted) {
      out.write(`verify: ok in ${total} s\n`);
      return { status: 0, results };
    }
    if (failed.length === 0) {
      err.write(`verify: interrupted after ${total} s\n`);
      return { status: 130, results };
    }
    err.write(`verify: failed in ${total} s at ${failed.map((r) => `"${r.label}"`).join(', ')}\n`);
    return { status: firstFailure, results };
  })();
  done.stop = () => {
    interrupted = true;
    return stopAll();
  };
  return done;
}

/**
 * The whole command: reads `argv`, empties `reportDir`, runs ensure and the lanes (or ensure and
 * the one phase of `--only`; with `--shard`, one part of the tests) and resolves to the exit
 * status. An unknown argument is refused before anything runs.
 */
export async function main(argv, { phases, lanes, reportDir, signals = false, ...options }) {
  const err = options.err ?? process.stderr;
  const args = parseArgs(argv);
  if (args.error) {
    err.write(`verify: ${args.error}\n`);
    return 2;
  }
  const { test } = phases;
  const sharded = args.shard && {
    ...phases,
    test: {
      ...test,
      label: `${test.label} --shard=${args.shard}`,
      args: [...(test.args ?? []), `--shard=${args.shard}`],
    },
  };
  const planned = plan(sharded || phases, lanes, args.only);
  if (reportDir) {
    rmSync(reportDir, { recursive: true, force: true });
    mkdirSync(reportDir, { recursive: true });
  }
  const running = run(planned, options);
  if (signals) {
    for (const [sig, status] of [
      ['SIGINT', 130],
      ['SIGTERM', 143],
      ['SIGHUP', 129],
    ]) {
      process.on(sig, () => {
        err.write(`verify: ${sig}, stopping every phase\n`);
        running.stop().then(() => process.exit(status));
      });
    }
  }
  const { status } = await running;
  return status;
}
