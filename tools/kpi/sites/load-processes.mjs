// The processes of KWS5 (./kws5.mjs) and KWS7 (./kws7.mjs): each on a core of its own, asked over
// an IPC channel and answering one question after the other, ended with the measurement.
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { Agent } from 'node:http';
import { createServer } from 'node:net';
import { availableParallelism, loadavg } from 'node:os';
import { createInterface } from 'node:readline';
import { setTimeout as wait } from 'node:timers/promises';
import { askOver } from './cache.mjs';
import { coresOf } from './load-plan.mjs';
import { closeServer } from './server-base.mjs';

/** How long an app may take to start. */
const START_MS = 60_000;

/** Whether a command that only tries whether there is one ends well. */
const has = (command, ...args) => spawnSync(command, args).status === 0;

/**
 * Refuses an environment that leads to any database but one of these measurements. Without the first
 * two addresses @erp/db takes the database of development (`commandEnv`), whatever else is set.
 */
function requireOwnDatabase(env, program) {
  const refuse = (why) => {
    throw new Error(`${program}: ${why}`);
  };
  if (!env.PLATFORM_DATABASE_URL && !env.MIGRATOR_PLATFORM_DATABASE_URL) {
    refuse('no database of its own in the environment');
  }
  for (const [name, value] of Object.entries(env)) {
    if (!name.includes('DATABASE_URL') || !value) continue;
    const own = /^\/erp_kws5_[a-z]+(_d[1-9])?$/.test(new URL(value).pathname);
    if (!own) refuse(`${name} is another database`);
  }
}

/** The core of each process by its name, or null where they cannot be kept apart. */
export function machineCores() {
  return has('taskset', '-c', '0', 'true') ? coresOf(availableParallelism()) : null;
}

/**
 * Starts a program of the repository in a process group of its own; `defer` ends the whole group.
 * `core`: where it runs; `tsx`: whether it reads TypeScript; `behind`: it gets only the time nobody
 * else wants; `program`: another one than Node, which cannot be asked. Gives `{ pid, output, ended,
 * ask }`: `ended` gives the exit code or the signal and never rejects, `ask(question)` its answer
 * (`answering` in the program) and rejects when it ends.
 */
export function startOn(
  defer,
  { root, env, args, core, tsx = true, behind = false, program = process.execPath },
) {
  requireOwnDatabase(env, args[0]);
  const [command, ...more] = [
    ...(behind ? ['chrt', '--idle', '0', 'nice', '-n', '19'] : []),
    ...(core === undefined ? [] : ['taskset', '-c', core]),
    program,
    ...(tsx ? ['--import', 'tsx'] : []),
    ...args,
  ];
  const child = spawn(command, more, {
    cwd: root,
    env,
    detached: true,
    // Only a program of ours takes the channel; another one would hand it on to its own children.
    stdio: ['ignore', 'pipe', 'pipe', ...(program === process.execPath ? ['ipc'] : [])],
  });
  const output = [];
  for (const stream of [child.stdout, child.stderr]) {
    createInterface({ input: stream }).on('line', (text) => {
      output.push(text);
      if (output.length > 200) output.shift();
    });
  }
  let over = null;
  const waiting = new Map();
  const broken = () =>
    new Error(`${args[0]} ended with ${over}\n${output.slice(-30).join('\n')}`.trimEnd());
  const ended = new Promise((done) => {
    const end = (how) => {
      over ??= String(how);
      for (const { reject } of waiting.values()) reject(broken());
      waiting.clear();
      done(how);
    };
    child.once('error', (error) => end(error.message));
    child.once('close', (code, signal) => end(code ?? signal));
  });
  child.on('message', ({ id, answer, error }) => {
    const asked = waiting.get(id);
    waiting.delete(id);
    if (error === undefined) asked?.resolve(answer);
    else asked?.reject(new Error(`${args[0]}: ${error}`));
  });
  defer(async () => {
    if (over !== null || child.pid === undefined) return;
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      // Nobody of it is left.
    }
    await ended;
  });
  let asked = 0;
  const ask = (question) => {
    const answer = new Promise((resolve, reject) => {
      if (over !== null) {
        reject(broken());
        return;
      }
      asked += 1;
      waiting.set(asked, { resolve, reject });
      // One that is going down does not hear it: its end says so, with its last words.
      child.send({ id: asked, question }, () => {});
    });
    // Whoever waits for something else first hears of it later all the same.
    answer.catch(() => {});
    return answer;
  };
  return { pid: child.pid, output, ended, ask };
}

/** The other side of `ask`: `answer(question)` for each question, side by side. */
export function answering(answer) {
  process.on('message', async ({ id, question }) => {
    try {
      process.send({ id, answer: await answer(question) });
    } catch (error) {
      process.send({ id, error: error.stack });
    }
  });
  // Whoever started it is gone.
  process.once('disconnect', () => process.exit(1));
}

/** Runs a program to its end and gives what it printed; throws with its last words when it fails. */
export async function runOn(defer, options) {
  const { output, ended } = startOn(defer, options);
  const how = await ended;
  if (how !== 0) {
    throw new Error(`${options.args[0]} ended with ${how}\n${output.slice(-30).join('\n')}`);
  }
  return output;
}

/** A port of this machine that is free now. */
export async function freePort() {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  await closeServer(server);
  return port;
}

/** Waits until `/api/health` of the app `started`, asked as `host`, says 200. */
export async function untilHealthy({ output, ended }, port, host) {
  const agent = new Agent();
  let over = null;
  void ended.then((how) => {
    over = `it ended with ${how}`;
  });
  let said = 'no answer';
  for (const until = Date.now() + START_MS; over === null && Date.now() < until; ) {
    try {
      const { status, body } = await askOver(agent, port, { host, path: '/api/health' });
      if (status === 200) return;
      said = body.toString('utf8');
    } catch {
      // It does not listen yet.
    }
    await wait(250);
  }
  throw new Error(`the app did not start: ${over ?? said}\n${output.slice(-30).join('\n')}`);
}

/**
 * Keeps every core awake as long as the measurement runs (./kws9-awake.mjs): one that sleeps takes
 * its time to wake, so the load would make the client app faster and hide what it costs.
 */
export function keepAwake(defer, options) {
  if (!has('chrt', '--idle', '0', 'nice', '-n', '19', 'true')) return false;
  for (let core = 0; core < availableParallelism(); core += 1) {
    const args = ['tools/kpi/sites/kws9-awake.mjs'];
    startOn(defer, { ...options, args, core: String(core), tsx: false, behind: true });
  }
  return true;
}

/** What the machine did in the last minute, before anything is started: 0 is nothing. */
export const loadBefore = () => Number((loadavg()[0] ?? Number.NaN).toFixed(2));

/** The times of each core so far; `busyOf` says what came between two of them. */
export function coreTimes() {
  return readFileSync('/proc/stat', 'utf8')
    .split('\n')
    .filter((line) => /^cpu\d/.test(line))
    .map((line) => {
      const times = line.split(/\s+/).slice(1).map(Number);
      const all = times.slice(0, 8).reduce((sum, n) => sum + n, 0);
      // Idle, waiting for a disk, and what keeps a core awake (`nice`): no work.
      return { all, idle: (times[3] ?? 0) + (times[4] ?? 0) + (times[1] ?? 0) };
    });
}

/** The busy share of each core in percent between two readings of `coreTimes`. */
export const busyOf = (before, after) =>
  after.map(({ all, idle }, core) => {
    const then = before[core] ?? { all: 0, idle: 0 };
    return Math.round(100 * (1 - (idle - then.idle) / Math.max(1, all - then.all)));
  });

/** The memory of a process in MB: now, and the most it ever had. */
export function memoryOf(pid) {
  const status = readFileSync(`/proc/${pid}/status`, 'utf8');
  const of = (name) => {
    const kb = new RegExp(`^${name}:\\s+(\\d+) kB$`, 'm').exec(status)?.[1];
    if (kb === undefined) throw new Error(`/proc says no ${name} of ${pid}`);
    return Math.round(Number(kb) / 1024);
  };
  return { now: of('VmRSS'), most: of('VmHWM') };
}

/** Whether `pid` runs on `core` alone, as the kernel says. */
export const runsOn = (pid, core) =>
  new RegExp(`^Cpus_allowed_list:\\s+${core}$`, 'm').test(
    readFileSync(`/proc/${pid}/status`, 'utf8'),
  );
