// The shipped runner (src/process/host.ts) for the tests of this package, whose reading processes
// may also read this folder: entries and what is loaded before them stand here.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { childRunner } from '../src/process/host.ts';
import type { ReaderRunner } from '../src/types.ts';

const HERE = fileURLToPath(new URL('.', import.meta.url));

export interface NodeRunner extends ReaderRunner {
  /** Of every process it started, in their order. */
  readonly pids: number[];
}

/** `flags` go behind the runner's own, so they win. `entry` takes the place of the given one. */
export function nodeRunner(options: { flags?: string[]; entry?: URL } = {}): NodeRunner {
  const pids: number[] = [];
  const flags = [`--allow-fs-read=${HERE}`, ...(options.flags ?? [])];
  const runner = childRunner({ ...options, flags });
  return {
    pids,
    start(input) {
      const child = runner.start(input);
      pids.push(child.pid);
      return child;
    },
  };
}

/** Neither running nor waiting to be buried: in a container nobody may bury an orphan. */
export function runs(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return !/^\d+ \(.*\) [ZX] /.test(readFileSync(`/proc/${pid}/stat`, 'utf8'));
  } catch (error) {
    // Alive, but there is no /proc to say more.
    return (error as NodeJS.ErrnoException).code === 'ENOENT' && !existsSync('/proc');
  }
}
