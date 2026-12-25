// withPlatformLock: one lock by name on the platform database, on a connection of its own.
// The holders of other processes are played by plain connections (`withConn`); two real processes
// are in packages/server/test/page-fields-lock.test.ts.
import { randomUUID } from 'node:crypto';
import { createServer, type Server, type Socket } from 'node:net';
import { describe, expect, it, vi } from 'vitest';
import {
  type HeldPlatformLock,
  isDbUnavailable,
  PlatformLockError,
  type PlatformLockResult,
  platformApi,
  type SqlRunner,
  withPlatformLock,
} from '../src/index.ts';
import {
  PLATFORM_LOCK_HOLD_MS,
  PLATFORM_LOCK_PLACES,
  platformLockWaitMs,
} from '../src/platform-lock.ts';
import { withConn } from '../src/testing.ts';

const BUSY = { got: false, why: 'busy' };
const newName = (): string => `platform-lock-test:${randomUUID()}`;

/** Who has or waits for the locks of `names` in the database. */
const BACKENDS = `select l.pid, l.granted from pg_locks l
  join unnest($1::text[]) n on ((l.classid::int8 << 32) | l.objid::int8) = hashtextextended(n, 0)
 where l.locktype = 'advisory' and l.objsubid = 1`;
const backends = (
  names: string[],
  conn?: SqlRunner,
): Promise<{ pid: number; granted: boolean }[]> =>
  conn
    ? conn.query(BACKENDS, [names])
    : withConn('client', 'platform', (c) => c.query(BACKENDS, [names]));

const kill = (name: string): Promise<void> =>
  withConn('client', 'platform', async (c) => {
    const [holder] = await backends([name], c);
    const [row] = await c.query('select pg_terminate_backend($1, 5000) as ended', [holder?.pid]);
    expect(row?.ended).toBe(true);
  });

/** Holds `name` as another process would, while `fn` runs. */
const heldElsewhere = (name: string, fn: () => Promise<void>): Promise<void> =>
  withConn('client', 'platform', async (c) => {
    await c.query('begin');
    await c.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [name]);
    await fn();
    await c.query('commit');
  });

/** Takes `name` and keeps it until `done()`; `held` once `run` was called. */
function hold(name: string, opts: { waitMs?: number; holdMs?: number } = {}) {
  let done!: () => void;
  const until = new Promise<void>((resolve) => {
    done = resolve;
  });
  let began!: (held: HeldPlatformLock) => void;
  const held = new Promise<HeldPlatformLock>((resolve) => {
    began = resolve;
  });
  const result: Promise<PlatformLockResult<string>> = withPlatformLock(
    name,
    async (lock) => {
      began(lock);
      await until;
      return 'done';
    },
    opts,
  );
  return { held, done, result };
}

const free = (name: string, waitMs = 2000) =>
  withPlatformLock(name, async () => 'free', { waitMs });
const FREE = { got: true, value: 'free' };

describe('the wait', () => {
  it('is busy after waitMs, without calling run, and got once the lock is free', async () => {
    const name = newName();
    const run = vi.fn(async () => 'ran');
    await heldElsewhere(name, async () => {
      const from = performance.now();
      expect(await withPlatformLock(name, run, { waitMs: 400 })).toEqual(BUSY);
      const took = performance.now() - from;
      expect(took).toBeGreaterThanOrEqual(395);
      expect(took).toBeLessThan(2000);
      expect(run).not.toHaveBeenCalled();
      // It left nothing that waits in the database either.
      await vi.waitFor(async () => expect(await backends([name])).toHaveLength(1));
    });
    expect(await withPlatformLock(name, run, { waitMs: 2000 })).toEqual({
      got: true,
      value: 'ran',
    });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('gets the lock while it waits, as soon as the holder is done', async () => {
    const name = newName();
    let second: Promise<unknown> = Promise.resolve();
    await heldElsewhere(name, async () => {
      second = free(name, 5000);
      await vi.waitFor(async () => expect(await backends([name])).toHaveLength(2));
    });
    expect(await second).toEqual(FREE);
  });

  it('is 10 s when nobody says how long, and never over 30 s; the hold is 45 s', () => {
    expect(platformLockWaitMs()).toBe(10_000);
    expect(platformLockWaitMs(60_000)).toBe(30_000);
    expect(platformLockWaitMs(Number.POSITIVE_INFINITY)).toBe(30_000);
    expect(platformLockWaitMs(-1)).toBe(0);
    expect(() => platformLockWaitMs(Number.NaN)).toThrow(TypeError);
    expect(PLATFORM_LOCK_HOLD_MS).toBe(45_000);
  });

  it('two names do not wait for each other', async () => {
    const one = hold(newName());
    await one.held;
    const other = hold(newName(), { waitMs: 2000 });
    await other.held;
    other.done();
    one.done();
    expect(await other.result).toEqual({ got: true, value: 'done' });
    expect(await one.result).toEqual({ got: true, value: 'done' });
  });

  it('a call inside a call for the same name is busy after its wait', async () => {
    const name = newName();
    const inner = vi.fn(async () => 'inner');
    const outer = await withPlatformLock(name, () =>
      withPlatformLock(name, inner, { waitMs: 200 }),
    );
    expect(outer).toEqual({ got: true, value: BUSY });
    expect(inner).not.toHaveBeenCalled();
  });
});

describe('the places of one process', () => {
  it('has at most so many connections; one over that waits and is busy; the platform API answers', async () => {
    const names = Array.from({ length: PLATFORM_LOCK_PLACES }, newName);
    const holders = names.map((name) => hold(name));
    const locks = await Promise.all(holders.map((h) => h.held));
    const over = newName();
    const run = vi.fn(async () => 'ran');
    const waiting = withPlatformLock(over, run, { waitMs: 300 });
    // Every place is taken, and code under the locks reads the platform many times at once.
    await Promise.all(Array.from({ length: 12 }, () => platformApi().plans_public()));
    expect(await backends([...names, over])).toHaveLength(PLATFORM_LOCK_PLACES);
    expect(await waiting).toEqual(BUSY);
    expect(run).not.toHaveBeenCalled();
    expect(await Promise.all(locks.map((lock) => lock.stands()))).toEqual(names.map(() => true));

    const next = withPlatformLock(over, run, { waitMs: 5000 });
    holders[0]?.done();
    expect(await next).toEqual({ got: true, value: 'ran' });
    for (const h of holders) h.done();
    await Promise.all(holders.map((h) => h.result));
    expect(await backends([...names, over])).toEqual([]);
  });

  it('callers of one name take one place together, so they cannot keep other names out', async () => {
    const name = newName();
    const first = hold(name);
    await first.held;
    const more = Array.from({ length: PLATFORM_LOCK_PLACES * 2 }, () => free(name, 5000));
    expect(await free(newName())).toEqual(FREE);
    expect(await backends([name])).toHaveLength(1);
    first.done();
    expect(await Promise.all(more)).toEqual(more.map(() => FREE));
    await first.result;
  });
});

describe('the places after the hold', () => {
  it('are free again although no run has returned', async () => {
    const names = Array.from({ length: PLATFORM_LOCK_PLACES }, newName);
    const holders = names.map((name) => hold(name, { holdMs: 300 }));
    const locks = await Promise.all(holders.map((h) => h.held));
    await Promise.all(
      locks.map((lock) => new Promise((done) => lock.signal.addEventListener('abort', done))),
    );
    // Every run still hangs. Neither another name nor one of theirs is kept out of this process.
    expect(await free(newName(), 1000)).toEqual(FREE);
    expect(await free(names[0] as string, 1000)).toEqual(FREE);
    expect(await backends(names)).toEqual([]);
    for (const h of holders) h.done();
    expect(await Promise.all(holders.map((h) => h.result))).toEqual(
      holders.map(() => ({ got: true, value: 'done' })),
    );
    // A place given back twice is not counted twice: the bound still holds.
    const again = Array.from({ length: PLATFORM_LOCK_PLACES }, () => hold(newName()));
    await Promise.all(again.map((h) => h.held));
    expect(await free(newName(), 200)).toEqual(BUSY);
    for (const h of again) h.done();
    await Promise.all(again.map((h) => h.result));
  });
});

describe('the hold', () => {
  it('stands while held, and only with the time asked for left', async () => {
    const name = newName();
    const it = hold(name, { holdMs: 5000 });
    const lock = await it.held;
    expect(await lock.stands()).toBe(true);
    expect(await lock.stands(3000)).toBe(true);
    expect(await lock.stands(5001)).toBe(false);
    it.done();
    await it.result;
    // A handle kept beyond the end says so too.
    expect(await lock.stands()).toBe(false);
  });

  it('ends: signal aborts, the lock is free, run goes on and its value still comes', async () => {
    const name = newName();
    const it = hold(name, { holdMs: 1000 });
    const lock = await it.held;
    expect(lock.signal.aborted).toBe(false);
    // Another process gets it although `run` has not returned.
    await heldElsewhere(name, async () => {
      expect(lock.signal.aborted).toBe(true);
      expect((lock.signal.reason as Error).name).toBe('TimeoutError');
      expect(await lock.stands()).toBe(false);
    });
    it.done();
    expect(await it.result).toEqual({ got: true, value: 'done' });
  });

  it('a connection that ended: stands is false, and the value of run still comes', async () => {
    const name = newName();
    const it = hold(name);
    const lock = await it.held;
    expect(await lock.stands()).toBe(true);
    await kill(name);
    expect(await lock.stands()).toBe(false);
    // The driver opens no second connection that would answer in its place.
    expect(await lock.stands()).toBe(false);
    it.done();
    expect(await it.result).toEqual({ got: true, value: 'done' });
    expect(await free(name)).toEqual(FREE);
  });

  it('what run throws comes out unchanged, and the lock is free', async () => {
    const name = newName();
    const mine = new Error('mine');
    await expect(withPlatformLock(name, () => Promise.reject(mine))).rejects.toBe(mine);
    expect(await backends([name])).toEqual([]);
    const thrown = withPlatformLock(name, () => {
      throw mine;
    });
    await expect(thrown).rejects.toBe(mine);
    expect(await backends([name])).toEqual([]);
    expect(await free(name)).toEqual(FREE);
  });
});

describe('a database that cannot be reached', () => {
  const at = (url: string) => ({ PLATFORM_DATABASE_URL: url, TENANT_DATABASE_URL: url });
  const local = process.env.CLIENT_PLATFORM_DATABASE_URL as string;

  /** The error of a try with `url`, after the checks every one of them must pass. */
  async function refused(url: string, waitMs = 2000): Promise<PlatformLockError> {
    const name = newName();
    const run = vi.fn(async () => 'ran');
    const error = await withPlatformLock(name, run, { waitMs, env: at(url) }).then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(run).not.toHaveBeenCalled();
    expect(error).toBeInstanceOf(PlatformLockError);
    const e = error as PlatformLockError;
    const all = [
      e.stack,
      String(e.cause),
      ...Object.getOwnPropertyNames(e).map((key) => String((e as never)[key])),
    ].join('\n');
    for (const secret of [name, url, 's3cret', 'erp_client_local', 'postgres://']) {
      expect(all).not.toContain(secret);
    }
    return e;
  }

  it('throws when it refuses, in any way, and says nothing of the URL, password or name', async () => {
    const closed = await refused('postgres://erp_client:s3cret@127.0.0.1:1/erp_test');
    expect(closed.code).toBe('ECONNREFUSED');
    expect(isDbUnavailable(closed)).toBe(true);
    const password = await refused(local.replace('erp_client_local', 's3cret'));
    expect(password.code).toBe('28P01');
    const missing = await refused(local.replace(/[^/]+$/, 'erp_no_such_database'));
    expect(missing.code).toBe('3D000');
    await refused('postgres://erp_client:s3cret@[broken/erp_test');
  });

  it('throws after the wait when it takes the connection and never answers', async () => {
    const sockets = new Set<Socket>();
    const server: Server = createServer((socket) => {
      sockets.add(socket);
      socket.on('error', () => {});
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    try {
      const { port } = server.address() as { port: number };
      const from = performance.now();
      const e = await refused(`postgres://erp_client:s3cret@127.0.0.1:${port}/erp_test`, 300);
      expect(performance.now() - from).toBeLessThan(2000);
      expect(e.code).toBe('CONNECT_TIMEOUT');
      expect(isDbUnavailable(e)).toBe(true);
    } finally {
      for (const socket of sockets) socket.destroy();
      await new Promise((done) => server.close(done));
    }
  });

  it('throws, not busy, when it lets the connection in and answers no statement', async () => {
    // What a pooler does whose database is gone or whose every connection is taken: the client is
    // let in, and its first statement waits.
    const sockets = new Set<Socket>();
    const int32 = (n: number): Buffer => {
      const b = Buffer.alloc(4);
      b.writeInt32BE(n);
      return b;
    };
    const server: Server = createServer((socket) => {
      sockets.add(socket);
      socket.on('error', () => {});
      let greeted = false;
      socket.on('data', (data) => {
        if (greeted) return;
        // An SSLRequest is refused, the start-up packet is answered: authenticated, ready.
        if (data.length === 8 && data.readInt32BE(4) === 80877103) return void socket.write('N');
        greeted = true;
        socket.write(
          Buffer.concat([
            Buffer.from('R'),
            int32(8),
            int32(0),
            Buffer.from('K'),
            int32(12),
            int32(1),
            int32(1),
            Buffer.from('Z'),
            int32(5),
            Buffer.from('I'),
          ]),
        );
      });
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    try {
      const { port } = server.address() as { port: number };
      const from = performance.now();
      const e = await refused(`postgres://erp_client:s3cret@127.0.0.1:${port}/erp_test`, 400);
      expect(performance.now() - from).toBeLessThan(2000);
      expect(isDbUnavailable(e)).toBe(true);
    } finally {
      for (const socket of sockets) socket.destroy();
      await new Promise((done) => server.close(done));
    }
  });

  it('gives its place back each time', async () => {
    for (let i = 0; i <= PLATFORM_LOCK_PLACES; i += 1) {
      await refused('postgres://erp_client:s3cret@127.0.0.1:1/erp_test');
    }
    expect(await free(newName())).toEqual(FREE);
  });
});

describe('the roles', () => {
  it('client and admin exclude each other', async () => {
    const name = newName();
    // The other role on a plain connection, so that the places of this process play no part.
    await withConn('client', 'platform', async (c) => {
      await c.query('begin');
      await c.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [name]);
      const run = async () => 'ran';
      expect(await withPlatformLock(name, run, { role: 'admin', waitMs: 200 })).toEqual(BUSY);
      await c.query('commit');
      expect(await withPlatformLock(name, run, { role: 'admin' })).toEqual({
        got: true,
        value: 'ran',
      });
    });
  });

  it('dispatch is refused before any connection', async () => {
    const run = vi.fn(async () => 'ran');
    await expect(withPlatformLock(newName(), run, { role: 'dispatch' })).rejects.toThrow(
      /platform database: the role "dispatch" reaches no tenant or platform data/,
    );
    expect(run).not.toHaveBeenCalled();
  });
});
