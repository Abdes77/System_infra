// The one `ReaderRunner` there is, for tests only: the reading process as a child process of Node
// with Node's permission model. The pattern is packages/script-sandbox/src/local.ts. It is not
// exported from `src/testing`, which other packages import: nothing the package ships starts a
// process (docs/DECISIONS.md, track TIMPU1).
//
// What it does not do: Node's permission model refuses no socket (`node:net`), and without /proc
// (not Linux) only the heap limit holds, not `maxMemory`.
import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ReaderProcess, ReaderRunner } from '../src/types.ts';

const PACKAGE = realpathSync(fileURLToPath(new URL('..', import.meta.url)));
const MB = 1_048_576;
/** The most heap: under the 512 MB of the default `maxMemory`. */
const HEAP_MB = 384;
const WATCH_MS = 25;
/** Bytes of a page of memory, the unit of /proc/<pid>/statm on x64 and most of arm64. */
const PAGE = 4_096;

interface Manifest {
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

/** The folder a package's import of `name` finds, as Node looks for it: upwards, by real path. */
function findPackage(from: string, name: string): string | null {
  for (let dir = from; ; dir = dirname(dir)) {
    const at = join(dir, 'node_modules', name);
    if (existsSync(join(at, 'package.json'))) return realpathSync(at);
    if (dir === dirname(dir)) return null;
  }
}

/** The package's folder, and the `node_modules` folder around each package that it or one of its
 * dependencies needs. */
function readableFolders(): string[] {
  const folders = new Set([PACKAGE]);
  const seen = new Set<string>();
  const queue = [PACKAGE];
  for (let at = queue.pop(); at !== undefined; at = queue.pop()) {
    if (seen.has(at)) continue;
    seen.add(at);
    const manifest = JSON.parse(readFileSync(join(at, 'package.json'), 'utf8')) as Manifest;
    const needs = { ...manifest.peerDependencies, ...manifest.optionalDependencies };
    for (const name of Object.keys({ ...needs, ...manifest.dependencies })) {
      const found = findPackage(at, name);
      // Left out on purpose (`tesseract.js`, pnpm-workspace.yaml), or optional.
      if (found === null) continue;
      folders.add(found.slice(0, -name.length - 1));
      queue.push(found);
    }
  }
  return [...folders];
}

let folders: string[] | undefined;

// Children end with this process: at once when it exits, and when it is killed they see their
// standard input close (one in an endless loop does not; its caller's clocks are gone too).
const alive = new Set<ChildProcess>();
const endAll = (): void => {
  for (const child of alive) child.kill('SIGKILL');
};

export interface NodeRunner extends ReaderRunner {
  /** Of every process it started, in their order. */
  readonly pids: number[];
}

/** `flags` go behind the runner's own, so they win. `entry` takes the place of the given one. */
export function nodeRunner(options: { flags?: string[]; entry?: URL } = {}): NodeRunner {
  const pids: number[] = [];
  return {
    pids,
    start({ entry, maxMemory }) {
      folders ??= readableFolders();
      const heap = Math.max(16, Math.min(HEAP_MB, Math.floor((maxMemory / MB) * 0.75)));
      const child = spawn(
        process.execPath,
        [
          '--permission',
          '--allow-addons',
          ...folders.map((folder) => `--allow-fs-read=${folder}`),
          '--disallow-code-generation-from-strings',
          `--max-old-space-size=${heap}`,
          '--no-warnings',
          ...(options.flags ?? []),
          realpathSync(fileURLToPath(options.entry ?? entry)),
        ],
        { cwd: PACKAGE, env: {}, stdio: 'pipe' },
      );
      if (child.pid !== undefined) pids.push(child.pid);
      return watch(child, maxMemory);
    },
  };
}

/** Pages of resident memory; null when there is no /proc or the process is gone. */
function residentBytes(pid: number): number | null {
  try {
    return Number(readFileSync(`/proc/${pid}/statm`, 'utf8').split(' ')[1]) * PAGE;
  } catch {
    return null;
  }
}

function watch(child: ChildProcess, maxMemory: number): ReaderProcess {
  const { stdin, stdout, stderr, pid } = child;
  if (!stdin || !stdout || !stderr) throw new Error('the reading process has no pipes');
  let outOfMemory = false;
  let said = '';
  let ended: { reason: 'ended' | 'memory' } | null = null;
  let onEnd: ((end: { reason: 'ended' | 'memory' }) => void) | null = null;

  if (alive.size === 0) process.on('exit', endAll);
  alive.add(child);
  const kill = (): void => {
    child.kill('SIGKILL');
    // The end is told when the pipes are closed, and a paused one with bytes in it never closes.
    stdout.destroy();
  };
  const watcher = setInterval(() => {
    const bytes = pid === undefined ? null : residentBytes(pid);
    if (bytes === null || bytes < maxMemory) return;
    outOfMemory = true;
    child.kill('SIGKILL');
  }, WATCH_MS);
  const finish = (): void => {
    if (ended) return;
    clearInterval(watcher);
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
  child.on('error', finish); // it did not start
  child.on('close', finish);

  return {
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
