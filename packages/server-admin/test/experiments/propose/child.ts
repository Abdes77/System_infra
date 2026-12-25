// A process that a test of this folder starts and kills: a file of this folder that gets its input as
// JSON, writes `saved` on a line of its own when it is where the test wants it, and stays alive.
import { type ChildProcess, spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { authDb, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';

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

/** How many connections named `app` there are, or how many of them wait for a lock. */
async function connections(app: string, waiting: boolean): Promise<number> {
  const rows = await authDb('admin').query(
    `select 1 from pg_stat_activity
      where application_name = $1 and ($2::boolean is false or wait_event_type = 'Lock')`,
    [app, waiting],
  );
  return rows.length;
}

async function until(what: string, holds: () => Promise<boolean>): Promise<void> {
  const end = performance.now() + 60_000;
  while (!(await holds())) {
    if (performance.now() > end) throw new Error(`not seen in a minute: ${what}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}

/**
 * Starts `file` while the transaction of `hold` has the row that `locks` (from and where) finds, and
 * kills the process when it waits for it; answers when its connections are gone too.
 */
export async function killWhileItWaits(
  file: string,
  input: object,
  hold: (work: (tx: SqlRunner) => Promise<void>) => Promise<void>,
  [locks, params]: readonly [locks: string, params: readonly unknown[]],
): Promise<void> {
  const app = `tab4-${newId()}`;
  await hold(async (tx) => {
    const rows = await tx.query(`select 1 from ${locks} for update`, params);
    if (rows.length !== 1) throw new Error(`${rows.length} rows to wait for`);
    const child = startChild(file, app, input);
    await until('the wait for the row', async () => (await connections(app, true)) === 1);
    await child.kill();
  });
  await until('the end of its connection', async () => (await connections(app, false)) === 0);
}
