// The process under test of db-limits.test.ts: `setDbLimits` works once per process, so each
// scenario runs in one of its own (`node --import tsx db-limits.child.ts <scenario> <config>`). It
// answers one line of JSON; the test beside it counts the connections in `pg_stat_activity` meanwhile.
import type { AsyncLocalStorage } from 'node:async_hooks';
import { type AddressInfo, connect, createServer } from 'node:net';
import { connectionPlaces, dbLimits, type Places } from '../src/db-limits.ts';
import {
  authDb,
  isDbUnavailable,
  pingDb,
  platformApi,
  reportingState,
  setDbLimits,
  TenantBusyError,
} from '../src/index.ts';
import { dropReportingState } from '../src/reporting.ts';
import { endTenantPools, openTenantPool, tenantDbFor, tenantStatement } from '../src/tenant-db.ts';
import { setTenantWorkWaitMs } from '../src/tenant-work.ts';

export interface ChildConfig {
  /** A tenant in each of the three databases, by database id. */
  tenants: Record<'la' | 'lb' | 'lc', string>;
  /** Registry databases with a sealed credential: dedicated, restore, and one that is refused. */
  dedicated: string;
  restore: string;
  refused: string;
}
const { tenants, dedicated, restore, refused } = JSON.parse(process.argv[3] ?? '{}') as ChildConfig;
const ids = [tenants.la, tenants.lb, tenants.lc] as [string, string, string];

/** A result of a type the driver does not know: it reads such types on a connection of its own. */
const FOREIGN_TYPE = 'select null::tenant.files[] as files, pg_sleep(0.01)';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const read = <T>(
  tenantId: string,
  fn: (tx: { query(text: string): Promise<Record<string, unknown>[]> }) => Promise<T>,
) => tenantDbFor(tenantId, 'client').read(fn);
const statement = async (databaseId: string, text: string) =>
  tenantStatement(
    await openTenantPool(databaseId, 'client'),
    databaseId,
    'client',
    undefined,
    text,
  );

interface Outcome {
  ok: boolean;
  ms: number;
  name?: string;
  code?: string;
  message?: string;
  unavailable?: boolean;
}
async function outcomeOf(run: () => Promise<unknown>): Promise<Outcome> {
  const started = performance.now();
  try {
    await run();
    return { ok: true, ms: performance.now() - started };
  } catch (error) {
    const { name, code, message } = error as Error & { code?: string };
    const ms = performance.now() - started;
    return { ok: false, ms, name, code, message, unavailable: isDbUnavailable(error) };
  }
}
const typeError = (run: () => unknown): boolean => {
  try {
    run();
    return false;
  } catch (error) {
    return error instanceof TypeError;
  }
};
/** A transaction that keeps its connection until `release()`. */
async function hold(tenantId: string) {
  let release = () => {};
  const until = new Promise<void>((resolve) => {
    release = resolve;
  });
  let begun = () => {};
  const started = new Promise<void>((resolve) => {
    begun = resolve;
  });
  const done = read(tenantId, async () => {
    begun();
    await until;
  });
  await Promise.race([started, done]);
  return { release, done };
}

const scenarios: Record<string, () => Promise<unknown>> = {
  /** Without a call: fourteen statements at once on a pool of each kind and on the platform's. */
  async none() {
    const burst = (run: () => Promise<unknown>) => Promise.all(Array.from({ length: 14 }, run));
    await burst(() => statement('la', 'select pg_sleep(0.3)'));
    await burst(() => statement(dedicated, 'select pg_sleep(0.3)'));
    await burst(() => statement(restore, 'select pg_sleep(0.3)'));
    await burst(() => authDb('client').query('select pg_sleep(0.3)'));
    const [row] = await read(ids[0], (tx) => tx.query('show statement_timeout'));
    return { limits: dbLimits(), timeout: row?.statement_timeout };
  },

  async sixty() {
    setDbLimits({ tenantConnections: 3, platformConnections: 2, statementMs: 20_000 });
    // A loaded machine may need more than 2 s for all of them; the wait has a case of its own.
    setTenantWorkWaitMs(30_000);
    const settled = await Promise.allSettled(
      Array.from({ length: 60 }, (_, i) =>
        read(ids[i % 3] as string, async (tx) => {
          await tx.query(FOREIGN_TYPE);
        }),
      ),
    );
    // More databases than connections, and statements outside a transaction beside them.
    const mixed = await Promise.allSettled(
      Array.from({ length: 40 }, (_, i) =>
        [
          () => read(ids[i % 3] as string, (tx) => tx.query('select 1')),
          () => statement(dedicated, 'select 1'),
          () => statement(restore, 'select 1'),
          () => authDb('client').query(FOREIGN_TYPE),
        ][i % 4]?.(),
      ),
    );
    await sleep(500);
    const failed = [...settled, ...mixed].filter((r) => r.status === 'rejected');
    return { done: settled.length + mixed.length, failed: failed.map((r) => String(r.reason)) };
  },

  async nested() {
    setDbLimits({ tenantConnections: 3 });
    // Whoever waited in a circle would fail with "busy" at the end of this.
    setTenantWorkWaitMs(20_000);
    const three = await Promise.all(
      ids.map((tenantId, i) =>
        outcomeOf(() =>
          read(tenantId, async (tx) => {
            await tx.query('select pg_sleep(0.05)');
            // The same tenant, then one of another database.
            await read(tenantId, (inner) => inner.query('select pg_sleep(0.05)'));
            await read(ids[(i + 1) % 3] as string, (inner) => inner.query('select 1'));
            await tx.query('select 1');
          }),
        ),
      ),
    );
    const other = await hold(ids[1]);
    let inInner: Outcome | undefined;
    const around = await outcomeOf(() =>
      read(ids[0], (outer) =>
        read(ids[0], async (inner) => {
          inInner = await outcomeOf(() => read(ids[2], (tx) => tx.query('select 1')));
          await inner.query('select 1');
          await outer.query('select 1');
        }),
      ),
    );
    other.release();
    await other.done;
    // With a connection left it runs: the rule is about waiting only.
    const free = await outcomeOf(() =>
      read(ids[0], () => read(ids[1], () => read(ids[2], (tx) => tx.query('select 1')))),
    );
    // What an ended transaction left behind is no inner one any more.
    let later: Promise<Outcome> | undefined;
    await read(ids[0], async () => {
      later = sleep(100).then(() => outcomeOf(() => read(ids[1], (tx) => tx.query('select 1'))));
    });
    const both = await Promise.all([hold(ids[0]), hold(ids[2])]);
    await sleep(300);
    for (const one of both) one.release();
    return { three, inInner, around, free, later: await later };
  },

  async one() {
    setDbLimits({ tenantConnections: 1 });
    setTenantWorkWaitMs(20_000);
    let inner: Outcome | undefined;
    const outer = await Promise.all(
      ids.map((tenantId, i) =>
        outcomeOf(() =>
          read(tenantId, async (tx) => {
            if (i === 0) inner = await outcomeOf(() => read(ids[1], (x) => x.query('select 1')));
            await tx.query('select 1');
          }),
        ),
      ),
    );
    return { inner, outer };
  },

  async statement() {
    setDbLimits({ tenantConnections: 2, platformConnections: 1, statementMs: 2000 });
    const pid = 'select pg_backend_pid() as pid, pg_sleep(0.01)';
    const db = authDb('client');
    const pidOf = async (rows: Promise<Record<string, unknown>[]>) => (await rows)[0]?.pid;
    await read(ids[0], (tx) => tx.query('select 1'));
    await db.query('select 1');

    const tenantBefore = await pidOf(read(ids[0], (tx) => tx.query(pid)));
    const tenant = await outcomeOf(() => read(ids[0], (tx) => tx.query('select pg_sleep(5)')));
    const tenantAfter = await pidOf(read(ids[0], (tx) => tx.query(pid)));
    const single = await outcomeOf(() => statement('la', 'select pg_sleep(5)'));

    const platformBefore = await pidOf(db.query(pid));
    const platform = await outcomeOf(() => db.query('select pg_sleep(5)'));
    const platformAfter = await pidOf(db.query(pid));
    const transaction = await outcomeOf(() =>
      db.transaction(async (tx) => {
        await tx.query('select 1');
        await tx.query('select pg_sleep(5)');
      }),
    );
    // Inside a transaction left open `now()` would stand still.
    const clock = 'select clock_timestamp()::text as at, now()::text as now';
    const moves = async () => {
      const [first] = await db.query(clock);
      await sleep(5);
      const [second] = await db.query(clock);
      return first?.now !== second?.now;
    };
    const open = !(await moves());
    const rolledBack = await outcomeOf(() =>
      db.transaction(async (tx) => {
        await tx.query('select 1 / 0').catch(() => {});
        return 'not to be answered';
      }),
    );
    const openLater = !(await moves());
    // The one connection is in use: a call that only waits ends as well.
    const busy = db.transaction(async () => {
      await sleep(3000);
    });
    const waited = await outcomeOf(() => db.query('select 1'));
    await busy;

    const [own] = await read(ids[0], (tx) => tx.query('show statement_timeout'));
    process.env.TENANT_STATEMENT_TIMEOUT_MS = '700';
    const [env] = await read(ids[0], (tx) => tx.query('show statement_timeout'));
    delete process.env.TENANT_STATEMENT_TIMEOUT_MS;
    const [migrator] = await tenantDbFor(ids[0], 'migrator').read((tx) =>
      tx.query('show statement_timeout'),
    );
    return {
      tenant,
      sameTenantConnection: tenantBefore === tenantAfter,
      single,
      platform,
      samePlatformConnection: platformBefore === platformAfter,
      transaction,
      open,
      rolledBack,
      openLater,
      waited,
      timeouts: [own, env, migrator].map((row) => row?.statement_timeout),
    };
  },

  /** Calls with a limit of their own (the door, the ping) while the one connection is in use. */
  async ownLimit() {
    setDbLimits({ platformConnections: 1, statementMs: 500 });
    const api = platformApi('client');
    const key = `own-limit-${process.pid}-${Date.now()}`;
    const busy = authDb('client').transaction(() => sleep(3000));
    await sleep(100);
    const longer = await outcomeOf(() => api.door_count(key, 60, 5000));
    const shorter = await outcomeOf(() => api.door_count(key, 60, 200));
    const without = await outcomeOf(() => api.door_count(key, 60));
    const ping = await outcomeOf(() => pingDb('client'));
    await busy;
    return { longer, shorter, without, ping, count: (await api.door_count(key, 60, 5000))?.count };
  },

  /** A database that takes the connection and never answers: the others must not wait for it. */
  async hung() {
    const server = createServer(() => {});
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', resolve);
    });
    const { port } = server.address() as AddressInfo;
    const id = 'LC';
    process.env[`CLIENT_TENANT_DATABASE_URL_${id}`] = `postgres://nobody@127.0.0.1:${port}/none`;
    setDbLimits({ tenantConnections: 3, statementMs: 1000 });
    // Longer than a connection may take to open, much shorter than the driver's own 30 s.
    setTenantWorkWaitMs(10_000);
    await read(ids[0], (tx) => tx.query('select 1'));
    const stuck = [1, 2].map(() => outcomeOf(() => read(ids[2], (tx) => tx.query('select 1'))));
    await sleep(200);
    const other = await outcomeOf(() => read(ids[0], (tx) => tx.query('select 1')));
    return { stuck: await Promise.all(stuck), other };
  },

  /** The checks of three reporting copies at once: they ask on connections of the same few. */
  async copies() {
    for (const id of ['LA', 'LB', 'LC']) {
      const url = new URL(process.env[`CLIENT_TENANT_DATABASE_URL_${id}`] as string);
      url.searchParams.set('application_name', `copy-${id.toLowerCase()}`);
      process.env[`REPORTING_TENANT_DATABASE_URL_${id}`] = url.toString();
    }
    setDbLimits({ tenantConnections: 2, statementMs: 5000 });
    setTenantWorkWaitMs(20_000);
    const databases = ['la', 'lb', 'lc'];
    const usable: boolean[] = [];
    // The first check proves the copy with a connection for its role, which does not count
    // (`setDbLimits`): one after the other, so that there is one of those at most.
    for (const id of databases) usable.push((await reportingState(id)).usable);
    for (let i = 0; i < 40; i += 1) {
      for (const id of databases) dropReportingState(id);
      const states = await Promise.all(databases.map((id) => reportingState(id)));
      usable.push(...states.map((state) => state.usable));
    }
    return { checks: usable.length, usable: usable.filter(Boolean).length };
  },

  /**
   * A copy that goes silent, and a check of it that gives up while its question to the copy still
   * waits for a connection: nobody may ask it later, on a connection that then never comes back.
   */
  async givenUp() {
    const id = 'lb';
    const real = new URL(process.env[`CLIENT_TENANT_DATABASE_URL_${id.toUpperCase()}`] as string);
    let silent = false;
    let later = 0;
    const server = createServer((from) => {
      if (silent) later += 1;
      const to = connect(Number(real.port || 5432), real.hostname);
      for (const socket of [from, to]) socket.on('error', () => {});
      from.on('data', (data) => {
        if (!silent) to.write(data);
      });
      to.on('data', (data) => from.write(data));
      from.on('close', () => to.destroy());
      to.on('close', () => from.destroy());
    });
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', resolve);
    });
    server.unref();
    const url = new URL(real);
    url.hostname = '127.0.0.1';
    url.port = String((server.address() as AddressInfo).port);
    process.env[`REPORTING_TENANT_DATABASE_URL_${id.toUpperCase()}`] = url.toString();
    // No `statementMs`: nothing else ends a question to a silent copy.
    setDbLimits({ tenantConnections: 2 });
    setTenantWorkWaitMs(20_000);
    const { usable } = await reportingState(id);
    dropReportingState(id);
    await read(ids[0], (tx) => tx.query('select 1'));
    // In this order for the one connection of the outer ones: a transaction, the check's question to
    // the database itself, a transaction until the check has given up, its question to the copy.
    const first = await hold(ids[0]);
    const check = reportingState(id);
    await sleep(200);
    const second = hold(ids[0]);
    await sleep(200);
    silent = true;
    first.release();
    const { reason } = await check;
    const holding = await second;
    holding.release();
    await Promise.all([first.done, holding.done]);
    const after = await Promise.race([
      outcomeOf(() => read(ids[0], (tx) => tx.query('select 1'))),
      sleep(8000).then(() => 'no connection came free'),
    ]);
    return { usable, reason, later, after };
  },

  /** Statements that end just when their cancel leaves; none may hit the statement after it. */
  async cancels() {
    setDbLimits({ platformConnections: 1, statementMs: 100 });
    const db = authDb('client');
    let limited = 0;
    let passed = 0;
    const hit: string[] = [];
    for (let i = 0; i < 60; i += 1) {
      const seconds = 0.09 + (i % 12) / 1000;
      const first = await outcomeOf(() => db.query(`select pg_sleep(${seconds})`));
      if (first.unavailable) limited += 1;
      const next = await outcomeOf(() => db.query('select pg_sleep(0.005)'));
      if (next.ok) passed += 1;
      // On a busy machine it may pass the 100 ms itself; the server's "cancelled" is what counts.
      else if (!next.unavailable) hit.push(`${next.code} ${next.message}`);
    }
    return { limited, passed, hit };
  },

  async setter() {
    const wrong = [0, -1, 1.5, Number.NaN, '3', null].map((value) =>
      typeError(() => setDbLimits({ tenantConnections: value as number })),
    );
    const unknown = typeError(() => setDbLimits({ connections: 3 } as never));
    const none = typeError(() => setDbLimits(null as never));
    setDbLimits({ tenantConnections: 3 });
    const twice = typeError(() => setDbLimits({ tenantConnections: 3 }));
    // Another copy of the module, as an online step loads one.
    // @ts-expect-error: the query makes a module of its own, which the compiler does not know.
    const loaded = await import('../src/db-limits.ts?copy');
    const copy = loaded as typeof import('../src/db-limits.ts');
    return {
      wrong,
      unknown,
      none,
      twice,
      isCopy: copy.setDbLimits !== setDbLimits,
      shared: copy.dbLimits(),
      copyTwice: typeError(() => copy.setDbLimits({ tenantConnections: 5 })),
    };
  },

  async late() {
    await platformApi('client').tenant_runtime(ids[0]);
    const platform = typeError(() => setDbLimits({ tenantConnections: 3 }));
    return { platform, limits: dbLimits() };
  },

  /** The slots alone, with stand-ins for connections that take their time to close. */
  async slots() {
    const cap = 3;
    setDbLimits({ tenantConnections: cap });
    // Whoever waited in a circle would fail with "busy" at the end of this.
    setTenantWorkWaitMs(20_000);
    let open = 0;
    let most = 0;
    let closeMs = () => Math.random() * 15;
    const pool = (size: number) =>
      connectionPlaces(size, () => {
        open += 1;
        most = Math.max(most, open);
        let ending: Promise<void> | undefined;
        return {
          end() {
            ending ??= sleep(closeMs()).then(() => {
              open -= 1;
            });
            return ending;
          },
        };
      });
    type Pool = Places<{ end(): Promise<void> }>;
    const pools: Pool[] = [pool(10), pool(10), pool(3), pool(2), pool(2)];
    const any = () => pools[Math.floor(Math.random() * pools.length)] as Pool;
    const refusedAt: number[] = [];
    const other: string[] = [];
    const work = async (depth: number): Promise<void> => {
      let place: Awaited<ReturnType<Pool['take']>['taken']>;
      try {
        place = await any().take().taken;
      } catch (error) {
        const { message } = error as Error;
        if (/inside another one/.test(message)) refusedAt.push(depth);
        else if (!/has ended/.test(message)) other.push(message);
        return;
      }
      try {
        await place.run(async () => {
          await sleep(Math.random() * 4);
          for (let i = 0; i < 2 && depth < 4 && Math.random() < 0.5; i += 1) await work(depth + 1);
          if (Math.random() < 0.1) throw new Error('of the caller');
        });
      } catch {
        // The connection comes back all the same.
      } finally {
        place.release();
        place.release();
      }
    };
    const all = Array.from({ length: 400 }, () => work(1));
    // A pool ends now and then, as one with a refused password does, and another takes its turn.
    for (let i = 0; i < 20; i += 1) {
      await sleep(20);
      const at = i % pools.length;
      void pools[at]?.end(5);
      pools[at] = pool([10, 10, 3, 2, 2][at] as number);
    }
    await Promise.all(all);
    // Nothing is lost: all three can be held at once, two by outer ones and one inside.
    // (On the two large pools: a pool of two keeps its second connection for inner ones as well.)
    const [large, larger] = pools as [Pool, Pool];
    const [first, second] = await Promise.all([large.take().taken, larger.take().taken]);
    const third = await first.run(() => any().take().taken);
    for (const place of [third, second, first]) place.release();

    // A connection that does not close in time: "busy", and its slot comes back once it has.
    await Promise.all(pools.map((one) => one.end(5)));
    const [slow, next] = [pool(10), pool(10)];
    const both = await Promise.all([slow.take().taken, slow.take().taken]);
    await both[0].run(async () => (await slow.take().taken).release());
    for (const place of both) place.release();
    closeMs = () => 600;
    setTenantWorkWaitMs(100);
    const late = await outcomeOf(() => next.take().taken);
    const openThen = open;
    await sleep(700);
    const back = await outcomeOf(async () => (await next.take().taken).release());
    await Promise.all([slow.end(5), next.end(5)]);

    // Work that starts its successor from inside, each once the one before has ended.
    const { holders } = (globalThis as Record<symbol, unknown>)[Symbol.for('erp.db.limits')] as {
      holders: AsyncLocalStorage<{ parent?: unknown }>;
    };
    const again = pool(10);
    let chain = 0;
    const link = async (left: number): Promise<void> => {
      const place = await again.take().taken;
      const following = place.run(async () => {
        await sleep(1);
        if (left > 0) return link(left - 1);
        for (let at = holders.getStore(); at; at = at.parent as typeof at) chain += 1;
      });
      place.release();
      await following;
    };
    await link(20);
    await again.end(5);
    return {
      most,
      refusedAt: [...new Set(refusedAt)].sort(),
      other,
      late,
      openThen,
      back,
      chain,
      open,
    };
  },

  /** The wait, the order, and that every way a transaction can end gives its connection back. */
  async waits() {
    setDbLimits({ tenantConnections: 2 });
    // Where each tenant lives is known from here on, so they arrive in the order they are started.
    for (const tenantId of ids) await read(tenantId, (tx) => tx.query('select 1'));
    setTenantWorkWaitMs(400);
    const holder = await hold(ids[0]);
    const busy = await outcomeOf(() => read(ids[1], (tx) => tx.query('select 1')));
    const isBusy = await read(ids[1], (tx) => tx.query('select 1')).then(
      () => false,
      (error) => error instanceof TenantBusyError,
    );
    setTenantWorkWaitMs(20_000);
    const order: number[] = [];
    const line = [1, 2, 3, 4, 5].map((n) =>
      read(ids[n % 3] as string, async () => {
        order.push(n);
      }),
    );
    // The pools end while five transactions wait: they run all the same.
    await sleep(100);
    const ended = endTenantPools();
    holder.release();
    await holder.done;
    await ended;
    await Promise.all(line);

    process.env.TENANT_POOL_MAX = '1';
    let evicted = 0;
    for (let i = 0; i < 9; i += 1) {
      await statement(['la', 'lb', 'lc'][i % 3] as string, 'select 1');
      evicted += 1;
    }
    delete process.env.TENANT_POOL_MAX;

    const bad: (string | undefined)[] = [];
    for (let i = 0; i < 4; i += 1) {
      bad.push((await outcomeOf(() => statement(refused, 'select 1'))).code);
      bad.push(
        (
          await outcomeOf(() =>
            read(ids[0], async () => {
              throw Object.assign(new Error('of the caller'), { code: 'CALLER' });
            }),
          )
        ).code,
      );
      bad.push((await outcomeOf(() => read(ids[1], (tx) => tx.query('select 1 / 0')))).code);
      await outcomeOf(() =>
        read(ids[2], (tx) => tx.query('select pg_terminate_backend(pg_backend_pid())')),
      );
    }
    // Both connections are there: an outer and an inner one, and no tenant is left on either.
    const [after] = await read(ids[0], () => read(ids[1], (tx) => tx.query('select 1 as one')));
    const left = await statement('la', `select current_setting('app.tenant_id', true) as v`);
    return {
      busy,
      isBusy,
      order,
      evicted,
      bad,
      after: after?.one,
      left: left[0]?.v ?? '',
    };
  },
};

const name = process.argv[2] ?? '';
const answer = await scenarios[name]?.();
await endTenantPools();
process.stdout.write(`${JSON.stringify({ answer })}\n`, () => process.exit(0));
