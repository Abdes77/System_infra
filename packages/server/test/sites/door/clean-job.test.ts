// The job `door-clean` (TWS18S09, Q45.1806): the cron route calls every job once per tenant and
// minute; the process memory lets one run through in 30 s, a run deletes 10,000 rows a statement
// until one deletes fewer, and it stops at its time so that the next minute goes on. Every case
// but the last has a memory, a clock and a table of its own.
import { randomUUID } from 'node:crypto';
import { pollUntil, withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import { type Budget, jobs } from '../../../src/cron.ts';
import { FX_FETCH_JOB } from '../../../src/money/fx-fetch.ts';
import {
  DOOR_CLEAN_JOB,
  type DoorCleanMemory,
  doorCleanJob,
  doorCleanMemory,
} from '../../../src/sites/door/clean-job.ts';

const T0 = Date.parse('2026-12-23T10:00:00.000Z');

/** A table with `rows` expired rows; a statement on it takes `ms`. */
function world(rows: number, ms = 10) {
  let clock = T0;
  const calls: number[] = [];
  const lines: string[] = [];
  const state = { rows, fail: null as unknown };
  const platform = {
    async door_clean(limit: number) {
      calls.push(limit);
      await Promise.resolve();
      clock += ms;
      if (state.fail) throw state.fail;
      const gone = Math.min(limit, state.rows);
      state.rows -= gone;
      return gone;
    },
  };
  const process = (memory: DoorCleanMemory = doorCleanMemory()) =>
    doorCleanJob({ now: () => new Date(clock), platform, memory, log: (l) => lines.push(l) });
  /** A cron call that starts now and may use `total` ms. */
  const budget = (total = 50_000): Budget => {
    const started = clock;
    const remainingMs = () => Math.max(0, total - (clock - started));
    return { remainingMs, expired: () => remainingMs() === 0 };
  };
  return {
    calls,
    lines,
    state,
    process,
    budget,
    at: (t: number) => {
      clock = t;
    },
    now: () => clock,
  };
}

describe('doorCleanJob', () => {
  it('is on the cron list, and the fetch of the rates stays its last entry', () => {
    expect(DOOR_CLEAN_JOB).toBe('door-clean');
    const names = jobs.map((j) => j.name);
    expect(names.filter((n) => n === DOOR_CLEAN_JOB)).toHaveLength(1);
    expect(names.at(-1)).toBe(FX_FETCH_JOB);
  });

  it('works once when it is called for 200 tenants in a minute, and again 59 s later', async () => {
    const w = world(3);
    const job = w.process();
    const minute = async () => {
      const budget = w.budget();
      for (let i = 0; i < 200; i++) await job.run(randomUUID(), budget);
    };
    await minute();
    expect(w.calls).toEqual([10_000]);
    expect(w.state.rows).toBe(0);
    w.at(T0 + 59_000);
    await minute();
    expect(w.calls).toHaveLength(2);
    expect(w.lines).toEqual([]);
  });

  it('works once when the calls overlap, and not again before 30 s', async () => {
    const w = world(25_000);
    const job = w.process();
    await Promise.all(Array.from({ length: 20 }, () => job.run(randomUUID(), w.budget())));
    // 10,000, 10,000 and 5,000 rows: the third deletes fewer than it might, so nothing is left.
    expect(w.calls).toHaveLength(3);
    w.at(T0 + 29_999);
    await job.run(randomUUID(), w.budget());
    expect(w.calls).toHaveLength(3);
    w.at(T0 + 30_000);
    await job.run(randomUUID(), w.budget());
    expect(w.calls).toHaveLength(4);
  });

  it('stops after 10 s of work and goes on in the next minute', async () => {
    const w = world(1_000_000, 1_000);
    const job = w.process();
    await job.run(randomUUID(), w.budget());
    expect(w.calls).toHaveLength(10);
    expect(w.now()).toBe(T0 + 10_000);
    expect(w.state.rows).toBe(900_000);
    w.at(T0 + 60_000);
    await job.run(randomUUID(), w.budget());
    expect(w.state.rows).toBe(800_000);
  });

  it('stops with under 5 s of the call left, and leaves the turn to the next call when it starts so', async () => {
    const w = world(1_000_000, 1_000);
    const job = w.process();
    await job.run(randomUUID(), w.budget(4_999));
    expect(w.calls).toHaveLength(0);
    // 8 s left: 7, 6, 5, and with 4 it stops.
    await job.run(randomUUID(), w.budget(8_000));
    expect(w.calls).toHaveLength(4);
  });

  it('names a failure on one line without its text, and tries again the next minute', async () => {
    const w = world(5);
    const job = w.process();
    const key = 'door:contact:trust-here:0123456789abcdef';
    w.state.fail = Object.assign(new Error(`canceling statement\nKey (key)=(${key})`), {
      code: '57014',
      detail: key,
    });
    await job.run(randomUUID(), w.budget());
    await job.run(randomUUID(), w.budget());
    expect(w.lines).toEqual(['door.clean_failed 57014']);
    for (const [minute, fail, line] of [
      [1, new TypeError(key), 'door.clean_failed TypeError'],
      [2, Object.assign(new Error(key), { code: key }), 'door.clean_failed Error'],
      [3, key, 'door.clean_failed error'],
    ] as const) {
      w.at(T0 + minute * 60_000);
      w.state.fail = fail;
      await job.run(randomUUID(), w.budget());
      expect(w.lines.at(-1)).toBe(line);
    }
    expect(w.lines).toHaveLength(4);
    w.state.fail = null;
    w.at(T0 + 4 * 60_000);
    await job.run(randomUUID(), w.budget());
    expect(w.state.rows).toBe(0);
  });

  it('goes on when the clock was set back', async () => {
    const w = world(1);
    const job = w.process();
    await job.run(randomUUID(), w.budget());
    w.at(T0 - 3_600_000);
    await job.run(randomUUID(), w.budget());
    expect(w.calls).toHaveLength(2);
  });

  it('empties the real table of what is past its end and leaves the rest', async () => {
    const [old, live] = [`door:clean-job:${randomUUID()}`, `door:clean-job:${randomUUID()}`];
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.door_marks (key, count, expires_at)
         values ($1, 1, now() - interval '1 day'), ($2, 1, now() + interval '1 minute')`,
        [old, live],
      ),
    );
    const lines: string[] = [];
    // The table is shared by the run: a clean of a test beside this one (the door's CF-8 case of
    // isolation/client-functions.test.ts, a cron call) may hold `old` for a moment, and the job
    // then skips it by design. So a next run, with a fresh memory, takes it.
    const left = await pollUntil(async () => {
      const job = doorCleanJob({ memory: doorCleanMemory(), log: (l) => lines.push(l) });
      await job.run(randomUUID(), { remainingMs: () => 50_000, expired: () => false });
      const rows = await withConn('migrator', 'platform', (c) =>
        c.query('select key from platform.door_marks where key = any($1::text[])', [[old, live]]),
      );
      return rows.some((r) => r.key === old) ? null : rows;
    });
    expect(left).toEqual([{ key: live }]);
    expect(lines).toEqual([]);
  });
});
