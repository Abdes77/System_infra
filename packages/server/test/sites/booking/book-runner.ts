// The process of ./book-worker.ts, as kill.test.ts starts it: it sends one booking to an app of its own and is
// killed with SIGKILL on the way.
import { fork } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Where the process dies; ./book-worker.ts says by which statement it knows the place. */
export const SEAMS = [
  'in the change of the entry',
  'after the entry',
  'after the time is held',
  'after the record',
  'after the booking',
  'in the last change',
  'after the last change',
] as const;
export type Seam = (typeof SEAMS)[number];

export interface Order {
  host: string;
  fields: Record<string, string>;
  cookie: string;
  ip: string;
  killAt: Seam;
}

const root = fileURLToPath(new URL('../../../../..', import.meta.url));
const file = fileURLToPath(new URL('./book-worker.ts', import.meta.url));

/** Sends the booking in a process that is dead when this is done; throws when it was not killed. */
export async function dieWith(order: Order): Promise<void> {
  const child = fork(file, [], {
    cwd: root,
    env: { ...process.env, TSX_TSCONFIG_PATH: join(root, 'tools/dev/tsconfig.json') },
    execArgv: ['--import', 'tsx'],
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream?.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8');
    });
  }
  const ended = new Promise<NodeJS.Signals | null>((resolve) => {
    child.once('exit', (_code, signal) => resolve(signal));
  });
  child.send(order);
  const signal = await ended;
  if (signal !== 'SIGKILL') throw new Error(`not killed (${signal}):\n${output}`);
}
