// KWS11 (./kws11.mjs): real transactions that stop behind a statement of theirs until they are let
// go, and the question whether another one waits for them, which PostgreSQL answers.
import { AsyncLocalStorage } from 'node:async_hooks';
import type { SqlRunner } from '../../../packages/db/src/index.ts';

interface Driver {
  unsafe(text: string): Promise<readonly { pid: number }[]>;
}

/** One of the two of a race. */
export class Party {
  /** The process of PostgreSQL its open transaction runs in. */
  pid: number | null = null;
  /** How many statements it has had answered. */
  done = 0;
  last = '';
  over = false;
  readonly stopped: Promise<void>;
  readonly ended: Promise<unknown>;
  error: unknown;
  #stop!: () => void;
  #go!: () => void;
  readonly #free: Promise<void>;

  /** `at`: behind which statement it stops, from 1; null: nowhere. */
  constructor(
    run: () => Promise<unknown>,
    readonly at: number | null,
  ) {
    this.stopped = new Promise((done) => {
      this.#stop = done;
    });
    this.#free = new Promise((done) => {
      this.#go = done;
    });
    this.ended = parties
      .run(this, run)
      .catch((error: unknown) => {
        this.error = error ?? new Error('failed without a word');
      })
      .finally(() => {
        this.over = true;
      });
  }
  async statement(tx: Driver, text: string): Promise<void> {
    let pid = pids.get(tx);
    if (pid === undefined) {
      [{ pid } = { pid: 0 }] = await tx.unsafe('select pg_backend_pid() as pid');
      pids.set(tx, pid);
    }
    this.pid = pid;
    this.done += 1;
    this.last = text.trim().replace(/\s+/g, ' ').slice(0, 90);
    if (this.done !== this.at) return;
    this.#stop();
    await this.#free;
  }
  release(): void {
    this.#go();
  }
}

const parties = new AsyncLocalStorage<Party>();
const pids = new WeakMap<object, number>();

/** From now on a `Party` hears of its statements (./kws11-plant.ts puts the call there). */
export function watchStatements(): void {
  Object.assign(globalThis, {
    kws11Statement: (tx: Driver, text: string) => parties.getStore()?.statement(tx, text),
  });
}

/** Waits until the party has ended, or PostgreSQL says that it waits for another transaction. */
export async function endedOrWaits(conn: SqlRunner, party: Party): Promise<'ended' | 'waits'> {
  for (;;) {
    if (party.over) return 'ended';
    if (party.pid !== null) {
      const [row] = await conn.query<{ waits: boolean }>(
        'select cardinality(pg_blocking_pids($1::int)) > 0 as waits',
        [party.pid],
      );
      if (row?.waits && !party.over) return 'waits';
    }
    await new Promise((done) => setTimeout(done, 2));
  }
}
