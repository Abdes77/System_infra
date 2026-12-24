// The processes of a local stack (tools/dev/stack.mjs, tools/dev/regions-stack.mjs): started from
// the repository root, waited for, and stopped together. When one of them ends by itself the others
// are stopped too. Only processes started here are ever signalled.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { root, sleep } from './lib.mjs';

/** How long a stopping child may take after SIGTERM (a worker lets its jobs end for 25 s). */
const STOP_GRACE_MS = 30_000;

/**
 * - `ended()`: called once when a process ended by itself, after the others were told to stop.
 * - `line(name, text)`: gets every line the processes write; without it they write to the
 *   terminal themselves.
 * - `log(text)`: gets the line that names a process which ended by itself.
 */
export function processGroup({ ended = () => {}, line, log = console.error } = {}) {
  /** The processes that run, each with the promise of its end. */
  const alive = new Map();
  let stopped;

  function launch(name, command, args, env) {
    if (stopped) throw new Error('the stack is stopping');
    const child = spawn(command, args, {
      cwd: root,
      env,
      stdio: ['ignore', line ? 'pipe' : 'inherit', line ? 'pipe' : 'inherit'],
    });
    if (line) {
      for (const stream of [child.stdout, child.stderr])
        createInterface({ input: stream }).on('line', (text) => line(name, text));
    }
    /** Resolves to how the process ended: its code, the signal, or why it did not start. */
    const end = new Promise((done) => {
      child.once('error', (error) => done(error.code ?? error.name));
      child.once('exit', (code, signal) => done(signal ?? code));
    });
    alive.set(child, end);
    // `end` only resolves.
    void end.then(() => alive.delete(child));
    return { child, end };
  }

  /** Starts a process that runs until the stack stops. */
  function start(name, command, args, env) {
    const { child, end } = launch(name, command, args, env);
    void end.then((how) => {
      if (stopped) return;
      log(`dev:stack: ${name} stopped (${how})`);
      void stop();
      ended();
    });
    return child;
  }

  /** Runs a process to its end; rejects unless it ends with code 0. */
  async function run(name, command, args, env) {
    const how = await launch(name, command, args, env).end;
    if (how !== 0) throw new Error(`${name} failed (${how})`);
  }

  /** Resolves once `path` on a local port answers something below 500. */
  async function ready(port, path) {
    for (let i = 0; i < 240 && !stopped; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}${path}`);
        if (res.status < 500) return;
      } catch {
        // not listening yet
      }
      await sleep(500);
    }
    throw new Error(`nothing answered on port ${port}`);
  }

  /** Stops every process: SIGTERM, then SIGKILL after 30 seconds; resolves when none is left. */
  function stop() {
    if (stopped) return stopped;
    const signalAll = (signal) => {
      for (const child of alive.keys()) child.kill(signal);
    };
    const kill = setTimeout(() => signalAll('SIGKILL'), STOP_GRACE_MS);
    stopped = Promise.all(alive.values()).then(() => clearTimeout(kill));
    signalAll('SIGTERM');
    return stopped;
  }

  return { start, run, ready, stop };
}
