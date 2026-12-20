// heldConn: one connection for many short reads, taking turns, closed when idle or failed.
import { withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import { heldConn } from './held-conn.ts';

const pidOf = async (c: { query: (t: string) => Promise<Record<string, unknown>[]> }) =>
  Number((await c.query('select pg_backend_pid() as pid'))[0]?.pid);
const alive = async (pid: number): Promise<boolean> =>
  withConn('migrator', 'tenant', async (c) => {
    const rows = await c.query('select 1 from pg_stat_activity where pid = $1', [pid]);
    return rows.length === 1;
  });
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

describe('heldConn', () => {
  it('runs one read after another on the same connection', async () => {
    const held = heldConn('migrator', 'tenant');
    try {
      const first = await held.run(pidOf);
      const second = await held.run(pidOf);
      expect(second).toBe(first);
      expect(await held.run(async (c) => (await c.query('select current_user as u'))[0]?.u)).toBe(
        'erp_migrator',
      );
    } finally {
      held.close();
    }
  });

  it('lets runs started together take turns: a transaction of one is never seen by the other', async () => {
    const held = heldConn('migrator', 'tenant');
    try {
      const order: string[] = [];
      const inTx = held.run(async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, ['x']);
        await sleep(50);
        const [row] = await c.query(`select current_setting('app.tenant_id', true) as v`);
        await c.query('commit');
        order.push('first');
        return row?.v;
      });
      const after = held.run(async (c) => {
        const [row] = await c.query(`select current_setting('app.tenant_id', true) as v`);
        order.push('second');
        return row?.v;
      });
      expect(await inTx).toBe('x');
      expect(await after).toBe('');
      expect(order).toEqual(['first', 'second']);
    } finally {
      held.close();
    }
  });

  it('closes the connection after the idle time, and the next run opens a new one', async () => {
    const held = heldConn('migrator', 'tenant', 100);
    try {
      const first = await held.run(pidOf);
      expect(await alive(first)).toBe(true);
      await sleep(400);
      let gone = false;
      for (let i = 0; i < 20 && !gone; i++) {
        gone = !(await alive(first));
        if (!gone) await sleep(100);
      }
      expect(gone).toBe(true);
      expect(await held.run(pidOf)).not.toBe(first);
    } finally {
      held.close();
    }
  });

  it('closes the connection when a run fails, rethrows, and the next run gets a fresh one', async () => {
    const held = heldConn('migrator', 'tenant');
    try {
      const first = await held.run(pidOf);
      await expect(
        held.run(async (c) => {
          await c.query('begin');
          await c.query('select 1 / 0');
        }),
      ).rejects.toThrow(/division by zero/);
      const next = await held.run(async (c) => {
        const [row] = await c.query(
          'select pg_backend_pid() as pid, now() = statement_timestamp() as fresh',
        );
        return { pid: Number(row?.pid), fresh: row?.fresh };
      });
      expect(next.pid).not.toBe(first);
      // Not inside the failed transaction: a new transaction's now() is this statement's time.
      expect(next.fresh).toBe(true);
    } finally {
      held.close();
    }
  });
});
