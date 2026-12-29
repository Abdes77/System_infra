// The one file of the package that starts a process, and one of the two that the checks
// `script-sandbox` and `egress-only` allow (docs/DECISIONS.md, track TIMPU1, the OWNER line of
// 22 December 2026). It starts the entry of the reading process as a child process of Node and
// makes no call of its own. Nothing of a document, of a tenant or of this process's environment
// goes into the program, its arguments, its folder or its environment: a document goes through
// standard input only.
//
// What holds the child, and what does not (docs/design/part-40-documents.md, D14):
// - Node's permission model refuses it writing to files, reading others, processes, workers and
//   `process.binding`. Node says of it that it gives no guarantee against malicious code, and it
//   does not see what opens files by itself. Of that, SQLite and the flags of V8 (which can name a
//   log file) are closed by flags of their own. Native code is allowed, because the canvas is
//   native; the runtime holds none of it. A link that lies in a folder the child may read is
//   followed wherever it leads; JavaScript cannot make one. So of the package's own `node_modules`,
//   where the links of the development packages lie too, the child may read only the entries of the
//   packages it needs (`readablePaths`), not the folder.
// - `eval` and `new Function` are refused; Node's own module for running text as code is not.
// - The entry closes the ways to connect, to signal another process, the functions of the canvas
//   that open files by path, and the loading of other native code (a compiler on the disk quoted
//   the caller's environment in its errors). All this in JavaScript only: code that gets around it,
//   or that takes over the canvas's native code, has the rights of the caller's user, its files and
//   keys included. Datagrams, questions for the address of a host, listening and the raw handles
//   stay open, and through these every server that this machine reaches.
// - Memory: `--max-old-space-size` bounds the heap of JavaScript only, not buffers, typed arrays or
//   the canvas. For these this process looks at the child's resident memory and ends it at a mark
//   under `maxMemory`: 471 of 512 MB. That is no true bound. For each millisecond that this process
//   is held and looks too late, a child takes about 4 MB more. Measured: at most 492 MB while
//   nothing held it on purpose, 645 MB while it was held for 50 ms at a time. Nobody looks once
//   this process is gone.
// - A child ends with its caller: at once when the caller exits, and when the caller is killed as
//   soon as the child sees its standard input close. One that is busy sees nothing; the clocks it
//   counts itself end it a second after the caller's would (clock.ts, with what they do not reach).
import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ReaderProcess, ReaderRunner } from '../types.ts';

const ENTRY = new URL('./entry.ts', import.meta.url);
const PACKAGE = realpathSync(fileURLToPath(new URL('../..', import.meta.url)));
/** What of the package's own folder the child reads, beside the packages it needs. */
const OWN = ['src', 'package.json'];
const MB = 1_048_576;
/** The most heap: under the 512 MB of the default `maxMemory`. */
const HEAP_MB = 384;
/** The longest time between two looks at the memory. */
const WATCH_MS = 25;
/** The next look comes before a child that takes so much a millisecond is at the mark. It is twice
 * the most that was measured. */
const PER_MS = 8 * MB;
/** What a process of Node takes with nothing to do, with some room. */
const EMPTY = 100 * MB;

interface Manifest {
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

/** Where a package's import of `name` finds it, as Node looks for it: upwards. With links this is
 * the link, not where it leads. */
function findPackage(from: string, name: string): string | null {
  for (let dir = from; ; dir = dirname(dir)) {
    const at = join(dir, 'node_modules', name);
    if (existsSync(join(at, 'package.json'))) return at;
    if (dir === dirname(dir)) return null;
  }
}

/**
 * What the child may read, for the package in the folder `own` (another one only in the tests):
 * - `OWN`;
 * - the entry of each package it needs itself, by the path where its import finds it: the link
 *   `node_modules/<name>` or `node_modules/<scope>/<name>`. Never the folder these lie in, nor a
 *   scope's folder: the links of the development packages lie there too, and Node follows them;
 * - for each package that it or one of its dependencies needs, the `node_modules` folder around it in
 *   the store, which holds that package and the links to what it needs.
 *
 * In an install without links a package is a real folder in the `node_modules` of `own`, or of a
 * folder above it, together with everybody else's. Then only the package's own folder is added, and
 * that of each package it needs: the same packages as with links.
 *
 * Node takes the path of a folder, or of a link to one, for that entry and all below it, and the path
 * of a file for that file alone. A neighbour whose name begins the same is not allowed by it.
 */
export function readablePaths(own = PACKAGE): string[] {
  const paths = new Set(OWN.map((name) => join(own, name)));
  const seen = new Set<string>();
  const queue = [own];
  for (let from = queue.pop(); from !== undefined; from = queue.pop()) {
    if (seen.has(from)) continue;
    seen.add(from);
    const manifest = JSON.parse(readFileSync(join(from, 'package.json'), 'utf8')) as Manifest;
    const needs = { ...manifest.peerDependencies, ...manifest.optionalDependencies };
    for (const name of Object.keys({ ...needs, ...manifest.dependencies })) {
      const at = findPackage(from, name);
      // Left out on purpose (`tesseract.js`, pnpm-workspace.yaml), or optional.
      if (at === null) continue;
      if (from === own) paths.add(at);
      const found = realpathSync(at);
      const around = found.match(/^(.*\/node_modules)\/(?:@[^/]+\/)?[^/]+$/)?.[1];
      paths.add(around === undefined || isShared(around, own) ? found : around);
      queue.push(found);
    }
  }
  return [...paths];
}

/** Whether this `node_modules` lies in `own` or in a folder above it, so that it is not the folder
 * of one package and what that needs. */
function isShared(around: string, own: string): boolean {
  return join(own, '/').startsWith(join(dirname(around), '/'));
}

let readable: string[] | undefined;

const alive = new Set<ChildProcess>();
const endAll = (): void => {
  for (const child of alive) child.kill('SIGKILL');
};

export interface ChildReader extends ReaderProcess {
  readonly pid: number;
}
export interface ChildRunner extends ReaderRunner {
  start(input: { entry: URL; maxMemory: number }): ChildReader;
}

/**
 * For the tests of this package; everybody else gets `processRunner` (runner.ts). `flags` go behind
 * the runner's own, so they win. `entry` is started in place of the package's own.
 */
export function childRunner(options: { flags?: string[]; entry?: URL } = {}): ChildRunner {
  return {
    start({ entry, maxMemory }) {
      if (entry.href !== ENTRY.href) throw new Error('not the entry of the reading process');
      if (!Number.isSafeInteger(maxMemory) || maxMemory <= 0) {
        throw new RangeError('maxMemory is a whole number of bytes above 0');
      }
      // Without /proc (not Linux) nothing would hold the child to `maxMemory`.
      if (residentBytes(process.pid) === null) {
        throw new Error('the memory of a reading process cannot be read on this machine');
      }
      readable ??= readablePaths();
      const heap = Math.max(16, Math.min(HEAP_MB, Math.floor((maxMemory / MB) * 0.75)));
      const child = spawn(
        process.execPath,
        [
          '--permission',
          '--allow-addons',
          ...readable.map((path) => `--allow-fs-read=${path}`),
          '--disallow-code-generation-from-strings',
          `--max-old-space-size=${heap}`,
          '--no-warnings',
          '--no-experimental-sqlite',
          '--freeze-flags-after-init',
          ...(options.flags ?? []),
          realpathSync(fileURLToPath(options.entry ?? ENTRY)),
        ],
        { cwd: PACKAGE, env: {}, stdio: 'pipe' },
      );
      if (child.pid === undefined) {
        child.on('error', () => {}); // it says the same, later
        throw new Error('the reading process did not start');
      }
      return watch(child, child.pid, maxMemory);
    },
  };
}

/** Resident memory; null when there is no /proc or the process is gone. */
function residentBytes(pid: number): number | null {
  try {
    const status = readFileSync(`/proc/${pid}/status`, 'utf8');
    const kB = status.match(/^VmRSS:\s+(\d+) kB$/m)?.[1];
    return kB === undefined ? null : Number(kB) * 1_024;
  } catch {
    return null;
  }
}

function watch(child: ChildProcess, pid: number, maxMemory: number): ChildReader {
  const { stdin, stdout, stderr } = child;
  if (!stdin || !stdout || !stderr) throw new Error('the reading process has no pipes');
  let outOfMemory = false;
  let said = '';
  let ended: { reason: 'ended' | 'memory' } | null = null;
  let onEnd: ((end: { reason: 'ended' | 'memory' }) => void) | null = null;

  if (alive.size === 0) process.on('exit', endAll);
  alive.add(child);
  const kill = (): void => {
    child.kill('SIGKILL');
    // The end is told when the pipes are closed. A paused one with bytes in it never closes, nor one
    // that somebody else holds: a process that native code taken over by a document has started.
    for (const pipe of [stdin, stdout, stderr]) pipe.destroy();
  };
  const mark = maxMemory - Math.max(0, (maxMemory - EMPTY) / 10);
  let watcher: ReturnType<typeof setTimeout>;
  const look = (): void => {
    const bytes = residentBytes(pid);
    if (bytes !== null && bytes < mark) {
      watcher = setTimeout(look, Math.min(WATCH_MS, Math.floor((mark - bytes) / PER_MS)));
      return;
    }
    // One whose memory cannot be read is not left running; mostly it has just ended by itself.
    if (bytes !== null) outOfMemory = true;
    child.kill('SIGKILL');
  };
  watcher = setTimeout(look, WATCH_MS);
  const finish = (): void => {
    if (ended) return;
    clearTimeout(watcher);
    alive.delete(child);
    if (alive.size === 0) process.off('exit', endAll);
    ended = { reason: outOfMemory ? 'memory' : 'ended' };
    onEnd?.(ended);
  };

  // V8 ends the process itself at the heap limit and says so here.
  stderr.on('data', (chunk: Buffer) => {
    said = (said + chunk.toString('latin1')).slice(-4_096);
    if (/heap out of memory|Allocation failed/.test(said)) outOfMemory = true;
  });
  stdin.on('error', () => {}); // told by the callback of `write`
  stdout.on('error', () => {});
  child.on('error', () => {}); // of a signal that could not be sent; `close` tells the end
  child.on('close', finish);

  return {
    pid,
    send: (bytes) =>
      new Promise((sent, failed) => {
        stdin.write(bytes, (error) => (error ? failed(error) : sent()));
      }),
    onData: (listener) => {
      stdout.on('data', listener);
    },
    pause: () => {
      stdout.pause();
    },
    resume: () => {
      stdout.resume();
    },
    onEnd: (listener) => {
      onEnd = listener;
      if (ended) listener(ended);
    },
    kill,
  };
}
