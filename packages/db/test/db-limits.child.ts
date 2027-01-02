// The process under test of db-limits.test.ts: `setDbLimits` works once per process, so each
// scenario runs in one of its own (`node --import tsx db-limits.child.ts <scenario> <config>`). It
// answers one line of JSON; the test beside it counts the connections in `pg_stat_activity` meanwhile.
import type { AsyncLocalStorage } from 'node:async_hooks';
import { type AddressInfo, connect, createServer } from 'node:net';
import postgres from 'postgres';
import { connectionPlaces, dbLimits, type Places } from '../src/db-limits.ts';
import {
  assertSafeDbRole,
  authDb,
  hostChanges,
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

/** One read of a tenant, which has to be answered by its own database. */
const ask = (tenantId: string): Promise<Outcome> =>
  outcomeOf(async () => {
    const [row] = await read(tenantId, (tx) =>
      tx.query(
        `select current_setting('app.tenant_id') as tenant, current_setting('application_name') as app`,
      ),
    );
    const own = ['la', 'lb', 'lc'][ids.indexOf(tenantId)];
    if (row?.tenant !== tenantId || row.app !== own) throw new Error('the answer of another one');
  });
/** How many ended in which way: `ok`, or the code of the error. */
const ends = (of: Outcome[]): Record<string, number> => {
  const counts: Record<string, number> = {};
  for (const { ok, code, message } of of) {
    const how = ok ? 'ok' : (code ?? message ?? '');
    counts[how] = (counts[how] ?? 0) + 1;
  }
  return counts;
};
const times = (of: Outcome[]): number[] => of.map(({ ms }) => ms).sort((a, b) => a - b);
/** Each as it ended, or `HANGS` when it has not 12 s from now. */
const ended = (of: Promise<Outcome>[]): Promise<Outcome[]> => {
  const late = sleep(12_000).then((): Outcome => ({ ok: false, ms: 12_000, code: 'HANGS' }));
  return Promise.all(of.map((one) => Promise.race([one, late])));
};

/** The new connections that silent ways took, all together, and the most that were open at once. */
const unheard = { asked: 0, open: 0, atOnce: 0 };

/**
 * Leads the database `id` (or the one of the variable `name`) over a way of its own that can go silent:
 * nothing gets through then, in neither direction, and no connection ends. After `speak` new
 * connections get through again.
 */
async function wayTo(id: string, name = `CLIENT_TENANT_DATABASE_URL_${id.toUpperCase()}`) {
  const url = new URL(process.env[name] as string);
  const to = { host: url.hostname, port: Number(url.port || 5432) };
  let silent = false;
  let times = 0;
  // `allowHalfOpen`: a dead way answers a close as little as anything else.
  const server = createServer({ allowHalfOpen: true }, (near) => {
    near.on('error', () => {});
    near.on('end', () => {
      if (!silent && from === times) near.end();
    });
    const from = times;
    if (silent) {
      unheard.asked += 1;
      unheard.open += 1;
      // A little later: the end of the last one may be read after this one was taken.
      setTimeout(() => {
        unheard.atOnce = Math.max(unheard.atOnce, unheard.open);
      }, 100);
      near.resume();
      near.on('end', () => {
        unheard.open -= 1;
      });
      return;
    }
    const far = connect(to);
    far.on('error', () => near.destroy());
    near.on('data', (data) => {
      if (!silent && from === times) far.write(data);
    });
    far.on('data', (data) => {
      if (!silent && from === times) near.write(data);
    });
    near.on('close', () => far.destroy());
    far.on('close', () => near.destroy());
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  server.unref();
  url.hostname = '127.0.0.1';
  url.port = String((server.address() as AddressInfo).port);
  process.env[name] = url.toString();
  return {
    silence() {
      silent = true;
      times += 1;
    },
    speak() {
      silent = false;
    },
  };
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

  /**
   * One database of three goes silent while all are read, with the limits of the website server, and
   * answers again later: what was open stays dead, a new connection gets through.
   */
  async silent() {
    const way = await wayTo('lc');
    setDbLimits({ tenantConnections: 3, platformConnections: 2, statementMs: 2000 });
    for (let i = 0; i < 3; i += 1) await Promise.all(ids.map(ask));

    const healthy: Promise<Outcome>[] = [];
    const gone: Promise<Outcome>[] = [];
    const load = async (seconds: number) => {
      const until = performance.now() + seconds * 1000;
      for (let i = 0; performance.now() < until; i += 1) {
        healthy.push(ask(ids[i % 2] as string));
        if (i % 2 === 0) gone.push(ask(ids[2]));
        await sleep(20);
      }
    };
    way.silence();
    await load(7);
    way.speak();
    const spoke = performance.now();
    let again = 0;
    while (again === 0 && performance.now() - spoke < 15_000) {
      if ((await ask(ids[2])).ok) again = performance.now() - spoke;
      else await sleep(20);
    }
    const [others, silent] = [await ended(healthy), await ended(gone)];
    return {
      others: ends(others),
      slowest: times(others).at(-1),
      silent: ends(silent),
      middle: times(silent)[Math.floor(silent.length / 2)],
      again,
    };
  },

  /** Two of three databases are silent from the start: what the third gets once that was noticed. */
  async twoSilent() {
    for (const id of ['lb', 'lc']) (await wayTo(id)).silence();
    setDbLimits({ tenantConnections: 3, platformConnections: 2, statementMs: 2000 });
    await ask(ids[0]);
    const gone = [ask(ids[1]), ask(ids[2])];
    await sleep(2500);
    Object.assign(unheard, { asked: 0, atOnce: 0 });
    const healthy: Promise<Outcome>[] = [];
    const until = performance.now() + 9000;
    for (let i = 0; performance.now() < until; i += 1) {
      healthy.push(ask(ids[0]));
      const at = (i % 2) + 1;
      if (i % 3 === 0) gone.push(ask(ids[at] as string));
      if (i % 3 === 1) gone.push(outcomeOf(() => statement(at === 1 ? 'lb' : 'lc', 'select 1')));
      await sleep(20);
    }
    const others = await ended(healthy);
    return {
      others: ends(others),
      slowest: times(others).at(-1),
      silent: ends(await ended(gone)),
      asked: unheard.asked,
      atOnce: unheard.atOnce,
    };
  },

  /**
   * A database goes silent while it has both connections the outer ones may have: how the others
   * fare that come from a moment later on. First in the middle of a transaction and as another
   * one ends, then in the middle of a transaction and of a statement outside one.
   */
  async midway() {
    const way = await wayTo('lc');
    setDbLimits({ tenantConnections: 3, platformConnections: 2, statementMs: 2000 });
    const healthy: Promise<Outcome>[] = [];
    const gone: Promise<Outcome>[] = [];
    let runs = 0;
    for (const round of ['commit', 'statement']) {
      way.speak();
      for (let i = 0; i < 3; i += 1) await Promise.all(ids.map(ask));
      let begun = 0;
      let go = () => {};
      const silenced = new Promise<void>((resolve) => {
        go = resolve;
      });
      const transaction = (last: boolean) =>
        outcomeOf(() =>
          read(ids[2], async (tx) => {
            runs += 1;
            await tx.query('select 1');
            begun += 1;
            await silenced;
            if (last) await tx.query('select 1');
          }),
        );
      gone.push(transaction(true));
      while (begun < 1) await sleep(5);
      if (round === 'commit') {
        gone.push(transaction(false));
        while (begun < 2) await sleep(5);
      } else {
        gone.push(outcomeOf(() => statement('lc', 'select pg_sleep(1)')));
        await sleep(200);
      }
      way.silence();
      go();
      await sleep(400);
      const until = performance.now() + 5000;
      for (let i = 0; performance.now() < until; i += 1) {
        healthy.push(ask(ids[i % 2] as string));
        await sleep(20);
      }
    }
    const [others, silent] = [await ended(healthy), await ended(gone)];
    return {
      others: ends(others),
      slowest: times(others).at(-1),
      silent: ends(silent),
      retry: silent.filter(({ unavailable }) => unavailable).length,
      longest: times(silent).at(-1),
      runs,
    };
  },

  /**
   * A slow database that lives: each of its statements takes 1.9 s of the 2 s it may. It is never
   * taken for a silent one, and each transaction runs once.
   */
  async slow() {
    setDbLimits({ tenantConnections: 3, platformConnections: 2, statementMs: 2000 });
    await Promise.all(ids.map(ask));
    let runs = 0;
    const slow: Promise<Outcome>[] = [];
    const healthy: Promise<Outcome>[] = [];
    for (let round = 0; round < 3; round += 1) {
      slow.push(
        outcomeOf(() =>
          read(ids[2], async (tx) => {
            runs += 1;
            await tx.query('select pg_sleep(1.9)');
            await tx.query('select pg_sleep(1.9)');
          }),
        ),
        outcomeOf(() => statement('lc', 'select pg_sleep(1.9)')),
      );
      const until = performance.now() + 4200;
      while (performance.now() < until) {
        healthy.push(ask(ids[healthy.length % 2] as string));
        await sleep(20);
      }
    }
    const [others, late] = [await ended(healthy), await ended(slow)];
    return { others: ends(others), slowest: times(others).at(-1), slow: ends(late), runs };
  },

  /** The open connections of a database die, a new one gets through: the database is not silent. */
  async oneDead() {
    const way = await wayTo('la');
    setDbLimits({ tenantConnections: 3, platformConnections: 2, statementMs: 2000 });
    await ask(ids[0]);
    way.silence();
    way.speak();
    const all = Array.from({ length: 100 }, async (_, i) => {
      await sleep(i * 20);
      return ask(ids[0]);
    });
    return ends(await ended(all));
  },

  /**
   * A database dies under a statement outside a transaction, on a connection nobody used before: what
   * those are told who come in the next moment, whose question is not sent at all.
   */
  async deadStatement() {
    const way = await wayTo('lc');
    setDbLimits({ tenantConnections: 3, platformConnections: 2, statementMs: 2000 });
    await ask(ids[0]);
    const first = outcomeOf(() => statement('lc', 'select pg_sleep(1)'));
    await sleep(500);
    way.silence();
    const { code, unavailable } = await first;
    const next: Outcome[] = [];
    for (let i = 0; i < 60; i += 1) {
      next.push(await outcomeOf(() => read(ids[2], (tx) => tx.query('select 1'))));
      await sleep(20);
    }
    return {
      first: { code, unavailable },
      next: ends(next),
      lost: next.filter((o) => !o.unavailable),
    };
  },

  /**
   * The platform's database goes silent while it is asked, and answers again after 9 s: by then the
   * connections that were open are given up, and the new ones got no answer either.
   */
  async platformBack() {
    const way = await wayTo('platform', 'CLIENT_PLATFORM_DATABASE_URL');
    setDbLimits({ tenantConnections: 3, platformConnections: 2, statementMs: 2000 });
    const switchOf = () => outcomeOf(() => platformApi('client').site_switch());
    await Promise.all([switchOf(), switchOf()]);
    way.silence();
    const during: Promise<Outcome>[] = [];
    for (let i = 0; i < 90; i += 1) {
      during.push(switchOf());
      await sleep(100);
    }
    const silent = await ended(during);
    way.speak();
    const spoke = performance.now();
    let again = 0;
    while (again === 0 && performance.now() - spoke < 35_000) {
      if ((await switchOf()).ok) again = performance.now() - spoke;
      else await sleep(20);
    }
    return { silent: ends(silent), again };
  },

  /**
   * A server goes silent before it told the types of a statement's parameters, for each connection of
   * the platform and of a tenant's database; when it answers again every connection has to be back.
   */
  async untold() {
    const platform = await wayTo('platform', 'CLIENT_PLATFORM_DATABASE_URL');
    const tenant = await wayTo('lc');
    setDbLimits({ tenantConnections: 3, platformConnections: 2, statementMs: 2000 });
    const platformOne = () =>
      outcomeOf(() => authDb('client').query('select $1::int as n, $2::text as t', [1, null]));
    const tenantOne = () =>
      outcomeOf(async () =>
        tenantStatement(
          await openTenantPool('lc', 'client'),
          'lc',
          'client',
          undefined,
          'select $1::int as n, $2::text as t',
          [1, null],
        ),
      );
    const before = [await platformOne(), await tenantOne()];
    const rounds: Record<string, unknown>[] = [];
    for (let round = 0; round < 2; round += 1) {
      await Promise.all([platformOne(), platformOne(), tenantOne(), tenantOne(), tenantOne()]);
      platform.silence();
      tenant.silence();
      const silent = await ended([
        ...Array.from({ length: 2 }, platformOne),
        ...Array.from({ length: 3 }, tenantOne),
      ]);
      platform.speak();
      tenant.speak();
      // One question at a time tests a database that was silent, and each finds one dead connection.
      const spoke = performance.now();
      const back = async (all: () => Promise<Outcome>[]): Promise<number> => {
        while (performance.now() - spoke < 15_000) {
          if ((await ended(all())).every(({ ok }) => ok)) return performance.now() - spoke;
          await sleep(20);
        }
        return 0;
      };
      const [platformBack, tenantBack] = await Promise.all([
        back(() => Array.from({ length: 2 }, platformOne)),
        back(() => Array.from({ length: 3 }, tenantOne)),
      ]);
      rounds.push({ silent: ends(silent), platformBack, tenantBack });
    }
    return { before: ends(before), rounds };
  },

  /**
   * A workspace is made within the limits, of a signup that paid for an offer with two versions. Somebody
   * holds the version's row: once for less than the limit, once for more.
   */
  async provision() {
    setDbLimits({ platformConnections: 2, statementMs: 2000 });
    const api = platformApi('client');
    const url = process.env.MIGRATOR_PLATFORM_DATABASE_URL as string;
    const holder = postgres(url, { max: 1, onnotice: () => {} });
    const watch = postgres(url, { max: 1, onnotice: () => {} });
    const run = Date.now().toString(36);
    const [old, now] = [crypto.randomUUID(), crypto.randomUUID()];
    for (const [id, offered] of [
      [old, false],
      [now, true],
    ] as const) {
      await watch.unsafe(
        `insert into platform.trial_offers
           (id, scope, code, plan_key, days, card_required, family, offered, created_by)
         values ($1::uuid, 'campaign', $2, 'testing', 14, true, $3::uuid, $4, $1::uuid)`,
        [id, `limits-${run}`, old, offered],
      );
    }
    const signup = async (status: string) => {
      const id = crypto.randomUUID();
      const subdomain = `p${id.replaceAll('-', '').slice(-20)}`;
      await watch.unsafe(
        `insert into platform.signups
           (id, email, user_id, company_name, subdomain, plan_key, seats, status, trial_offer_id, created_at)
         values ($1::uuid, $2, $1::uuid, 'Limits', $3, 'testing', 1, $4, $5::uuid, now())`,
        [id, `${subdomain}@limits.test`, subdomain, status, old],
      );
      return { id, host: `${subdomain}.limits.test` };
    };
    const make = (s: { id: string; host: string }, tenantId: string = crypto.randomUUID()) =>
      outcomeOf(() => api.provision_tenant(s.id, tenantId, crypto.randomUUID(), s.host));
    /** How many connections have the lock of the offer's family. */
    const locked = async () =>
      (
        await watch.unsafe(
          `select count(*)::int as n from pg_locks l
            where l.locktype = 'advisory' and l.granted
              and l.database = (select oid from pg_database where datname = current_database())
              and ((l.classid::bigint << 32) | l.objid::bigint)
                  = hashtextextended('platform.trial_offers:family:' || $1::uuid, 0)`,
          [old],
        )
      )[0]?.n as number;
    const stored = async (s: { id: string }) =>
      (
        await watch.unsafe(
          `select s.status, s.tenant_id is not null as made,
                  (select array_agg(o.uses order by o.offered)
                     from platform.trial_offers o where o.family = $2::uuid) as uses
             from platform.signups s where s.id = $1::uuid`,
          [s.id, old],
        )
      )[0];
    const whileHeld = async (s: { id: string; host: string }, ms: number) =>
      holder.begin(async (tx) => {
        await tx.unsafe('select 1 from platform.trial_offers where id = $1::uuid for update', [
          old,
        ]);
        const making = make(s);
        await sleep(ms);
        return { making, held: await locked() };
      });

    const changes = hostChanges();
    const unknown = await make({ id: crypto.randomUUID(), host: 'nobody.limits.test' });
    const unpaid = await make(await signup('started'));
    const [short, long] = [await signup('paid'), await signup('paid')];
    const first = await whileHeld(short, 700);
    const made = await first.making;
    const afterFirst = await stored(short);
    const second = await whileHeld(long, 2600);
    const { ok, unavailable, ms } = await second.making;
    await sleep(200);
    const afterSecond = { ...(await stored(long)), locked: await locked() };
    const again = await make(long);
    const answer = {
      refused: [unknown, unpaid].map(({ name, code }) => `${name} ${code}`),
      short: { ok: made.ok, held: first.held, stored: afterFirst },
      long: { ok, unavailable, inTime: ms < 2500, held: second.held, stored: afterSecond },
      again: { ok: again.ok, stored: await stored(long) },
      changes: hostChanges() - changes,
    };
    await Promise.all([holder.end({ timeout: 5 }), watch.end({ timeout: 5 })]);
    return answer;
  },

  /** The door counts two strangers whose rows somebody holds, again and again, while pages ask. */
  async door() {
    setDbLimits({ platformConnections: 2, statementMs: 2000 });
    const api = platformApi('client');
    const keys = ['a', 'b'].map((one) => `door-share-${process.pid}-${Date.now()}-${one}`);
    const count = (key: string) => outcomeOf(() => api.door_count(key, 60, 1500));
    for (const key of keys) await count(key);

    const url = process.env.MIGRATOR_PLATFORM_DATABASE_URL as string;
    const holder = postgres(url, { max: 1, onnotice: () => {} });
    const asked: Outcome[] = [];
    const counts: Outcome[] = [];
    await holder.begin(async (tx) => {
      await tx.unsafe('select 1 from platform.door_marks where key = any($1::text[]) for update', [
        keys,
      ]);
      const until = performance.now() + 5000;
      const strangers = keys.map(async (key) => {
        while (performance.now() < until) counts.push(await count(key));
      });
      while (performance.now() < until) {
        asked.push(await outcomeOf(() => api.site_switch()));
        await sleep(20);
      }
      await Promise.all(strangers);
    });
    await holder.end({ timeout: 5 });
    return {
      asked: ends(asked),
      slowest: times(asked).at(-1),
      counts: ends(counts),
      longest: times(counts).at(-1),
      later: ends(await Promise.all([...keys, ...keys].map(count))),
      used: await api.door_use(crypto.randomUUID(), new Date(Date.now() + 60_000), 1500),
    };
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
   * The role check with one database that refuses the connection, two that never answer and, last in
   * the order, one whose role is unsafe: two at once, so the last waits for its turn.
   */
  async roleCheckBehind() {
    setDbLimits({ tenantConnections: 2, platformConnections: 2, statementMs: 2_000 });
    console.error = () => {};
    const named = (role: string, id: string) => `${role}_TENANT_DATABASE_URL_${id}`;
    const url = new URL(process.env[named('CLIENT', 'LA')] as string);
    const listening = (server: ReturnType<typeof createServer>) =>
      new Promise<number>((resolve) =>
        server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)),
      );
    const shut = createServer();
    const nobody = await listening(shut);
    await new Promise((resolve) => shut.close(resolve));
    const held: { destroy(): void }[] = [];
    const silent = createServer((near) => {
      held.push(near);
      near.on('error', () => {});
    });
    const quiet = await listening(silent);
    url.host = `127.0.0.1:${nobody}`;
    process.env[named('CLIENT', 'Z1')] = url.toString();
    url.host = `127.0.0.1:${quiet}`;
    for (const id of ['Z2', 'Z3']) {
      url.searchParams.set('application_name', id);
      process.env[named('CLIENT', id)] = url.toString();
    }
    // The owner of the tenant tables is no role for an app.
    process.env[named('CLIENT', 'Z4')] = process.env[named('MIGRATOR', 'LA')];
    const { ok, name, ms } = await outcomeOf(() => assertSafeDbRole('client'));
    for (const near of held) near.destroy();
    silent.close();
    return { ok, name, inTime: ms < 9_000 };
  },

  /** The role check of eight more databases, each behind a way that takes its time. */
  async roleCheck() {
    setDbLimits({ tenantConnections: 2, platformConnections: 2, statementMs: 2_000 });
    // The database whose credential is refused is one line of the check.
    console.error = () => {};
    const LA = 'CLIENT_TENANT_DATABASE_URL_LA';
    const url = new URL(process.env[LA] as string);
    const to = { host: url.hostname, port: Number(url.port || 5432) };
    const seen = { asked: 0, open: 0, atOnce: 0 };
    const server = createServer((near) => {
      seen.asked += 1;
      seen.open += 1;
      seen.atOnce = Math.max(seen.atOnce, seen.open);
      near.on('error', () => {});
      near.on('close', () => {
        seen.open -= 1;
      });
      setTimeout(() => {
        const far = connect(to);
        far.on('error', () => near.destroy());
        near.pipe(far).pipe(near);
      }, 50);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    url.host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
    for (let i = 1; i <= 8; i += 1) {
      url.searchParams.set('application_name', `w${i}`);
      process.env[`CLIENT_TENANT_DATABASE_URL_W${i}`] = url.toString();
    }
    const { ok, message } = await outcomeOf(() => assertSafeDbRole('client'));
    server.close();
    return { ok, message, asked: seen.asked, atOnce: seen.atOnce };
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

  /**
   * The slots alone, with databases that fall silent and speak again: whoever comes, gives up at
   * any moment, gives back twice or says nothing of the answer, nothing is lost or given twice.
   */
  async silentSlots() {
    setDbLimits({ tenantConnections: 3, statementMs: 2000 });
    setTenantWorkWaitMs(300);
    interface Fake {
      of: number;
      busy: boolean;
      ended: boolean;
      end(): Promise<void>;
    }
    const wrong = new Set<string>();
    const silent = [false, false, false, false];
    const pools = silent.map((_, of) =>
      connectionPlaces(of === 3 ? 2 : 10, (): Fake => {
        const fake: Fake = {
          of,
          busy: false,
          ended: false,
          async end() {
            fake.ended = true;
            await sleep(Math.random() * 5);
          },
        };
        return fake;
      }),
    );
    const state = (globalThis as Record<symbol, unknown>)[Symbol.for('erp.db.limits')] as {
      slots: { use: string | null }[];
      inner: unknown[];
      outer: unknown[];
      testing: object | null;
    };
    let holding = 0;
    let served = 0;
    let told = 0;
    const work = async (depth: number): Promise<void> => {
      const of = Math.floor(Math.random() * pools.length);
      const { taken, withdraw } = (pools[of] as Places<Fake>).take();
      const early = Math.random();
      if (early < 0.05) withdraw();
      else if (early < 0.15) setTimeout(withdraw, Math.random() * 20);
      let place: Awaited<typeof taken>;
      try {
        place = await taken;
      } catch (error) {
        if ((error as Error).message === 'nothing came') told += 1;
        return;
      }
      holding += 1;
      if (holding > 3) wrong.add('more than three at once');
      if (!silent[of] && Math.random() < 0.2) place.renew();
      const { connection } = place;
      if (connection.of !== of) wrong.add('the connection of another database');
      if (connection.busy) wrong.add('a connection given twice');
      if (connection.ended) wrong.add('a connection that has ended');
      connection.busy = true;
      try {
        await place.run(async () => {
          await sleep(Math.random() * 4);
          if (silent[of]) {
            // The way of sharingPool: a used connection first gives way to a new one.
            if (!place.fresh) place.renew();
            await sleep(Math.random() * 10);
            if (Math.random() < 0.9) place.silent(new Error('nothing came'));
            return;
          }
          if (Math.random() < 0.9) place.heard();
          served += 1;
          if (depth < 3 && Math.random() < 0.3) await work(depth + 1);
        });
      } finally {
        connection.busy = false;
        holding -= 1;
        place.release();
        place.release();
        if (Math.random() < 0.1) place.silent(new Error('nothing came'));
      }
    };
    const all: Promise<void>[] = [];
    for (let round = 0; round < 60; round += 1) {
      if (round % 6 === 0) for (const i of [1, 2, 3]) silent[i] = Math.random() < 0.5;
      for (let i = 0; i < 12; i += 1) all.push(work(1));
      await sleep(100);
    }
    await Promise.all(all);
    silent.fill(false);
    await sleep(1100);
    // Each can be had again, two at once by outer ones and a third inside.
    const back: string[] = [];
    for (const pool of pools) {
      const first = await pool.take().taken;
      first.heard();
      const inside = await first.run(() => pool.take().taken);
      inside.heard();
      for (const place of [inside, first]) place.release();
      back.push('ok');
    }

    // The first test of a database still has its slot when a second one starts: it does not end
    // that one, so no other silent database is asked beside it.
    const [one, another] = pools as [Places<Fake>, Places<Fake>];
    const hush = async (pool: Places<Fake>) => {
      const place = await pool.take().taken;
      place.renew();
      place.silent(new Error('nothing came'));
      place.release();
    };
    await hush(another);
    await hush(one);
    await sleep(1100);
    const firstTest = await one.take().taken;
    firstTest.heard();
    await hush(one);
    await sleep(1100);
    const secondTest = one.take().taken;
    firstTest.release();
    const second = await secondTest;
    const beside = (await outcomeOf(() => another.take().taken)).message;
    second.heard();
    second.release();
    const afterIt = await another.take().taken;
    afterIt.heard();
    afterIt.release();
    return {
      beside,
      wrong: [...wrong],
      served: served > 100,
      told: told > 50,
      back,
      testing: state.testing,
      waiting: state.inner.length + state.outer.length,
      used: state.slots.filter(({ use }) => use !== null).length,
      slots: state.slots.length,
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
