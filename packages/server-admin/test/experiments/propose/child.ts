// A process that a test of this folder starts and kills: a file of this folder that gets its input as
// JSON, writes `saved` on a line of its own when it is where the test wants it, and stays alive.
import { type ChildProcess, spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..', '..', '..');
const children: ChildProcess[] = [];

/** For `afterAll`: none outlives its test. */
export function killChildren(): void {
  for (const child of children) child.kill('SIGKILL');
}

/** Starts `file`; its connections to the database are named `app`. */
export function startChild(file: string, app: string, input: object) {
  const child = spawn(
    process.execPath,
    ['--import', 'tsx', join(here, file), JSON.stringify(input)],
    { cwd: root, env: { ...process.env, PGAPPNAME: app }, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  children.push(child);
  let said = '';
  let complaints = '';
  const closed = new Promise<void>((resolve) => child.on('close', () => resolve()));
  const saved = new Promise<void>((resolve, reject) => {
    // Its libraries may write lines of their own.
    child.stdout.on('data', (d) => {
      said += String(d);
      if (/^saved$/m.test(said)) resolve();
      else if (/^not saved: .*$/m.test(said)) reject(new Error(said));
    });
    child.stderr.on('data', (d) => {
      complaints += String(d);
    });
    child.on('close', () => reject(new Error(`ended: ${said}${complaints}`)));
  });
  // Not every test waits for it.
  saved.catch(() => {});
  const kill = () => {
    child.kill('SIGKILL');
    return closed;
  };
  return { saved, kill };
}
