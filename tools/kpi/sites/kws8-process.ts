// KWS8 (./kws8.mjs): the processes a worker starts, arms, kills and starts again, and how it holds a
// change still in the database to kill its process there.
import { type ChildProcess, fork } from 'node:child_process';
import type postgres from 'postgres';
import { type Hold, LOCK_CLASS } from './kws8-database.ts';
import { type Arm, type FromChild, LAST_WORDS, type ToChild } from './kws8-seams.ts';

type Ran = { job: string; outcome: string }[];
/** What the worker does when a process waits at a seam; false: nothing, ask about the next one. */
export type OnAsk = (seam: string, of: string | null) => Promise<boolean>;

/** One process, from its start to its end. */
export class Process {
  /** Resolves when it is dead, with the signal that ended it. */
  readonly ended: Promise<NodeJS.Signals | null>;
  /** The seam it said it killed itself at. */
  diedAt: string | null = null;
  port = 0;
  onAsk: OnAsk = async () => false;
  #output = '';
  #ran: { resolve: (ran: Ran | null) => void; reject: (error: Error) => void } | null = null;
  #over = false;
  #expected = false;

  private constructor(
    readonly child: ChildProcess,
    failed: (error: Error) => void,
  ) {
    for (const stream of [child.stdout, child.stderr]) {
      stream?.on('data', (chunk: Buffer) => {
        this.#output = (this.#output + chunk.toString('utf8')).slice(-4_000);
      });
    }
    child.on('message', (message: FromChild) => {
      if ('at' in message) void this.#answer(message, failed);
      else if ('ran' in message) this.#run()?.resolve(message.ran);
      else if ('broke' in message) this.#run()?.reject(new Error(message.broke));
    });
    this.ended = new Promise((resolve) => {
      // `close`, not `exit`: its last words have arrived.
      child.once('close', (_code, signal) => {
        this.#over = true;
        this.diedAt = new RegExp(`^${LAST_WORDS} (\\w+)$`, 'm').exec(this.#output)?.[1] ?? null;
        if (signal !== 'SIGKILL' || (this.diedAt === null && !this.#expected)) {
          failed(new Error(`a process ended by itself (${signal}):\n${this.#output}`));
        }
        this.#run()?.resolve(null);
        resolve(signal);
      });
    });
  }

  static async start(
    entry: string,
    bundle: string,
    failed: (error: Error) => void,
  ): Promise<Process> {
    const child = fork(entry, [bundle], {
      execArgv: [],
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    const one = new Process(child, failed);
    await new Promise<void>((ready, never) => {
      child.on('message', (message: FromChild) => {
        if (!('ready' in message)) return;
        one.port = message.port ?? 0;
        ready();
      });
      void one.ended.then(() => never(new Error(`a process did not start:\n${one.#output}`)));
    });
    return one;
  }

  #run() {
    const ran = this.#ran;
    this.#ran = null;
    return ran;
  }
  async #answer(
    { at, of, ask }: Extract<FromChild, { at: string }>,
    failed: (error: Error) => void,
  ): Promise<void> {
    try {
      const done = await this.onAsk(at, of);
      this.#tell({ go: ask, again: !done });
    } catch (error) {
      failed(error as Error);
      this.#tell({ go: ask, again: false });
    }
  }
  #tell(message: ToChild): void {
    if (this.#over || !this.child.connected) return;
    // A process that dies meanwhile says so by its end.
    this.child.send(message, () => {});
  }

  get over(): boolean {
    return this.#over;
  }
  /** It is running what was due, and has not said that it is done. */
  get running(): boolean {
    return this.#ran !== null;
  }
  arm(arms: readonly Arm[]): void {
    this.#tell({ arm: [...arms] });
  }
  /** Runs what is due for the workspace; null: it died over it. */
  run(tenantId: string, passes: number): Promise<Ran | null> {
    if (this.#over) return Promise.resolve(null);
    const ran = new Promise<Ran | null>((resolve, reject) => {
      this.#ran = { resolve, reject };
    });
    this.#tell({ run: tenantId, passes });
    return ran;
  }
  async kill(): Promise<void> {
    this.#expected = true;
    this.child.kill('SIGKILL');
    await this.ended;
  }
}

const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
let locks = 0;

/** What has to become of the change, once its process is dead. */
const ENDS: Record<Hold, 'aborted' | 'committed'> = {
  row: 'aborted',
  commit: 'committed',
  done: 'committed',
};

/**
 * Kills `victims()` when a change of this site stands still at `point`: the change waits for a lock
 * held here, which is given back when the processes are dead. Gives up when `over` says so; whether
 * they were killed there. Afterwards the database is asked what became of the change: killed before
 * its commit it is rolled back, after it committed, or this was not the seam it is called.
 */
export async function killHeld(
  sql: postgres.Sql,
  siteId: string,
  point: Hold,
  victims: () => Process[],
  over: () => boolean,
): Promise<boolean> {
  // One number for each hold; the workers' are apart by their process.
  const lock = (process.pid % 20_000) * 100_000 + (++locks % 100_000);
  const own = await sql.reserve();
  try {
    await own`select pg_advisory_lock(${LOCK_CLASS}, ${lock})`;
    await own`insert into kws8.hold (site_id, point, lock) values (${siteId}, ${point}, ${lock})`;
    let change: string | null = null;
    while (change === null && !over()) {
      const [row] = await own`
        select x.transactionid::text as change from pg_locks w
          join pg_locks x on x.pid = w.pid and x.locktype = 'transactionid' and x.granted
         where w.locktype = 'advisory' and not w.granted and w.classid = ${LOCK_CLASS}
           and w.objid = ${lock} and w.objsubid = 2
           and w.database = (select oid from pg_database where datname = current_database())
         limit 1`;
      if (row) {
        change = row.change as string;
        await Promise.all(victims().map((one) => one.kill()));
      } else await pause(3);
    }
    // First the row: nobody else stands still once the lock is free.
    await own`delete from kws8.hold where site_id = ${siteId} and point = ${point}`;
    await own`select pg_advisory_unlock(${LOCK_CLASS}, ${lock})`;
    if (change === null) return false;
    for (let tries = 0; ; tries++) {
      const [row] = await own`select pg_xact_status(${change}::text::xid8) as status`;
      if (row?.status === ENDS[point]) return true;
      if (row?.status !== 'in progress' || tries > 1_000) {
        throw new Error(`killed at "${point}", and its change is ${row?.status}`);
      }
      await pause(3);
    }
  } finally {
    own.release();
  }
}
