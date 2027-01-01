// TS6CS08: the worker and the drain pass serve the databases of the registry. The platform, the
// tenant database `main` and the tenant database `y` are this file's own
// (fixtures/registry-databases.ts); no variable names `y`, so everything reaches it through its
// sealed credentials. `openQueue` and `queueDatabases` are the real ones with a note of their
// calls; only the cases on a fake clock take a queue that does nothing. What must never be
// connected to stands behind a server that counts connections (`trap`).
import type { Change, Json } from '@erp/db';
import type { Queue } from '@erp/db/queue';
import type { TestTenant } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DrainOptions, StartWorkerOptions, WorkerHandle } from '../src/index.ts';
import {
  createRegistryDatabases,
  type RegistryDatabases,
  type Trap,
  Y,
} from './fixtures/registry-databases.ts';

const seen = vi.hoisted(() => ({
  /** Every call of `openQueue`, in order. */
  begun: [] as { id: string; oneTenant: boolean }[],
  /** The calls of `queueDatabases` without an answer. */
  asking: 0,
  /** When set, `openQueue` answers this queue instead of a real one. */
  queueOf: null as ((databaseId: string) => Promise<unknown>) | null,
}));

vi.mock('@erp/db/queue', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db/queue')>();
  return {
    ...real,
    async openQueue(...args: Parameters<typeof real.openQueue>) {
      const id = args[0]?.databaseId ?? 'main';
      seen.begun.push({ id, oneTenant: args[0]?.oneTenant ?? false });
      return seen.queueOf ? ((await seen.queueOf(id)) as Queue) : real.openQueue(...args);
    },
    async queueDatabases(...args: Parameters<typeof real.queueDatabases>) {
      seen.asking++;
      try {
        return await real.queueDatabases(...args);
      } finally {
        seen.asking--;
      }
    },
  };
});

const REFRESH_MS = 30;
const REOPEN_MS = 40;
const QUEUES = ['interactive'] as const;

let at: RegistryDatabases;
let jobs: typeof import('../src/index.ts');
let db: typeof import('@erp/db');
let testing: typeof import('@erp/db/testing');
let registry: typeof import('../../db/src/registry.ts');
let newId: typeof import('@erp/db/id').newId;
let inMain: TestTenant;

const runs: { tag: string; database: string }[] = [];
const lines: string[] = [];
const workers: WorkerHandle[] = [];

const realTimeout = globalThis.setTimeout;
const sleep = (ms: number) => new Promise<void>((resolve) => realTimeout(resolve, ms));

async function until(what: string, probe: () => boolean | Promise<boolean>): Promise<void> {
  const end = performance.now() + 4_000;
  while (!(await probe())) {
    if (performance.now() > end) throw new Error(`${what}: not in time\n${lines.join('\n')}`);
    await sleep(10);
  }
}

const start = async (options: Partial<StartWorkerOptions> = {}): Promise<WorkerHandle> => {
  const worker = await jobs.startWorker({
    role: 'client',
    kind: 'worker',
    queues: QUEUES,
    dispatch: true,
    build: null,
    superviseIntervalSeconds: 1,
    stopGraceMs: 1_000,
    refreshMs: REFRESH_MS,
    reopenMs: REOPEN_MS,
    ...options,
  });
  workers.push(worker);
  return worker;
};

/** One pass as the cron route runs it; no worker's heartbeat or note counts unless one is named. */
const drain = (options: Partial<DrainOptions> = {}) =>
  jobs.drainOnce({
    budgetMs: 10_000,
    role: 'client',
    kind: 'worker',
    queues: QUEUES,
    dispatch: true,
    workerIds: [],
    ...options,
  });

/** Queues a job in the tenant that notes the database it ran in. */
async function enqueue(tenant: TestTenant, tag: string, job = 'regtest.run'): Promise<void> {
  const change: Change<string> = {
    actor: { userId: null, staffId: newId(), requestId: newId() },
    action: 'regtest.queue',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => jobs.enqueueJob(tx, job, { tag } as Json),
    audit: () => ({}),
    events: () => [{ topic: 'regtest.queued', payload: {} }],
  };
  await db.commitChange(db.getTenantDb(tenant.tenantId), change);
}

const ran = (tag: string) => runs.filter((r) => r.tag === tag).map((r) => r.database);
const tenantIn = (database: string) =>
  testing.createTestTenant({ planKey: 'regtest', ...(database === 'main' ? {} : { database }) });
const begun = (id: string) => seen.begun.filter((b) => b.id === id).length;
const linesOf = (event: string, id: string) =>
  lines.filter((l) => l.startsWith(`${event} `) && l.includes(`"databaseId":"${id}"`)).length;
const opened = (id: string) => linesOf('worker.database_opened', id);
const closed = (id: string) => linesOf('worker.database_closed', id);
const listErrors = (event = 'worker.error') =>
  lines.filter((l) => l.startsWith(`${event} `) && l.includes('"step":"databases"'));

/** The connections of the dispatcher to `y`: those of lanes and passes. */
const connections = (): number =>
  Number(
    at.psql(
      `select count(*) from pg_stat_activity
        where datname = '${at.names.y}' and usename = 'erp_dispatch'`,
    ),
  );

const cursorName = 'jobs.serves:worker';
const setNote = (note: unknown) =>
  db
    .platformApi()
    .job_cursor_set(cursorName, typeof note === 'string' ? note : JSON.stringify(note));
const noteNow = async () => jobs.parseServesNote(await db.platformApi().job_cursor_get(cursorName));

beforeAll(async () => {
  at = await createRegistryDatabases();
  testing = await import('@erp/db/testing');
  db = await import('@erp/db');
  registry = await import('../../db/src/registry.ts');
  newId = (await import('@erp/db/id')).newId;
  jobs = await import('../src/index.ts');
  await testing.withConn('migrator', 'platform', async (c) => {
    await c.query(`insert into platform.plans (key, name) values ('regtest', 'regtest')`);
    await c.query(`insert into platform.features (key) values ('core') on conflict do nothing`);
    await c.query(
      `insert into platform.plan_features (plan_key, feature_key) values ('regtest', 'core')`,
    );
  });
  inMain = await tenantIn('main');
  for (const [name, queue] of [
    ['regtest.run', 'interactive'],
    ['staff.regtest', 'staff'],
  ] as const) {
    jobs.defineJob({
      name,
      queue,
      feature: 'core',
      async handler(ctx) {
        const { tag } = (ctx.event?.payload ?? {}) as { tag: string };
        const rows = await ctx.db.read((tx) =>
          tx.query<{ name: string }>('select current_database()::text as name'),
        );
        runs.push({ tag, database: String(rows[0]?.name) });
      },
    });
  }
}, 60_000);

beforeEach(() => {
  registry.resetRegistryCaches();
  lines.length = 0;
  seen.begun.length = 0;
  const keep = (...args: unknown[]) => {
    lines.push(args.map(String).join(' '));
  };
  for (const method of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation(keep);
  }
});

afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(workers.splice(0).map((w) => w.stop()));
  seen.queueOf = null;
  registry.setRegistryClock();
  db.setDbRole('client');
  await testing.withConn('migrator', 'platform', (c) =>
    c.query(`delete from platform.job_cursors where name like 'jobs.serves:%'`),
  );
  vi.restoreAllMocks();
  expect(lines.join('\n')).not.toMatch(/postgres(ql)?:\/\//);
});

afterAll(async () => {
  await at?.drop();
}, 30_000);

describe('the drain pass over the registry', () => {
  // First in the file: no pass of this process has read a list yet.
  it('registry-drain: a list that fails is one drain.error line, and main alone, later the last list read', async () => {
    const trap = await at.trap();
    await at.register('t1', { url: trap.url });
    // The environment names it too: without a list nobody knows whether it may be served.
    at.nameInEnvironment('t1', trap.url);
    try {
      // Queued by a process that read the list, which then expires; one that never read any is the
      // last case of 'the platform does not answer'.
      await enqueue(inMain, 'drain-main');
      registry.setRegistryClock(() => Date.now() + registry.REGISTRY_LIST_TTL_MS);
      await at.withoutList(async () => {
        expect(await drain()).toMatchObject({ ran: true, failed: 0 });
        expect(seen.begun.map((b) => b.id)).toEqual(['main']);
        expect(listErrors('drain.error')).toHaveLength(1);
        expect(lines.filter((l) => l.startsWith('drain.error '))).toHaveLength(1);
      });
      expect(ran('drain-main')).toEqual([at.names.main]);
      expect(trap.count()).toBe(0);
      await drain();
      expect(trap.count()).toBeGreaterThan(0);

      registry.resetRegistryCaches();
      seen.begun.length = 0;
      await at.withoutList(() => drain());
      expect(seen.begun.map((b) => b.id).sort()).toEqual(['main', 't1']);
    } finally {
      at.nameInEnvironment('t1', null);
      await at.forget('t1');
    }
  });
});

describe('without the key ring of the queue (TS6BS14d)', () => {
  it('registry-no-ring: the pass and the worker serve what the environment names, and say once which others they leave out', async () => {
    const QUEUE_RING = 'DATABASE_DISPATCH_SECRET_KEYS';
    const held = String(process.env[QUEUE_RING]);
    const trap = await at.trap();
    const named = await at.trap();
    await at.register('t2', { url: trap.url });
    await at.register('t3', { url: trap.url });
    // `t2` has a variable, as a hosted database has while no worker is hosted.
    at.nameInEnvironment('t2', named.url);
    try {
      for (const [value, code] of [
        [undefined, 'NO_KEY_RING'],
        ['k1:broken', 'BAD_KEY_RING'],
      ] as const) {
        vi.stubEnv(QUEUE_RING, value);
        registry.resetRegistryCaches();
        lines.length = 0;
        seen.begun.length = 0;
        expect(await drain()).toMatchObject({ ran: true });
        await drain();
        const worker = await start({ queues: ['bulk'] });
        await until('main is open', () => opened('main') === 1);
        await worker.stop();
        expect([...new Set(seen.begun.map((b) => b.id))].sort()).toEqual(['main', 't2']);
        const told = lines.filter((l) => l.startsWith('db.credential_unusable '));
        expect(told).toHaveLength(1);
        expect(told[0]).toContain(`"code":"${code}"`);
        expect(told[0]).toContain(QUEUE_RING);
        expect(told[0]).toMatch(/"ids":\[[^\]]*"t3"[^\]]*\]/);
        expect(told[0]).not.toContain('"t2"');
      }
      expect(trap.count()).toBe(0);
      expect(named.count()).toBeGreaterThan(0);
    } finally {
      vi.stubEnv(QUEUE_RING, held);
      at.nameInEnvironment('t2', null);
      await at.forget('t2');
      await at.forget('t3');
    }
  });
});

describe('the last list of a drain pass', () => {
  it('registry-drain: is served for 15 minutes while no new one can be read, then main alone', async () => {
    const { LAST_LIST_MAX_AGE_MS } = await import('../src/drain.ts');
    // Which queues a pass begins is all that counts: none is opened, and each says a worker lives.
    seen.queueOf = async () => ({ ...idleQueue(), liveWorker: async () => true });
    await at.register('t3');
    // The environment names it too, and still only a list says that it may be served.
    at.nameInEnvironment('t3', 'postgres://erp_dispatch:none@127.0.0.1:1/none');
    const read = Date.now();
    /** The databases a pass begins `ms` after the list was read. */
    const served = async (ms: number) => {
      seen.begun.length = 0;
      await drain({ now: new Date(read + ms) });
      return seen.begun.map((b) => b.id).sort();
    };
    try {
      expect(await served(0)).toEqual(['main', 't3']);
      registry.resetRegistryCaches();
      await at.withoutList(async () => {
        expect(await served(LAST_LIST_MAX_AGE_MS - 1)).toEqual(['main', 't3']);
        expect(await served(LAST_LIST_MAX_AGE_MS)).toEqual(['main']);
        expect(listErrors('drain.error')).toHaveLength(2);
      });
      // A list that answers is served at once.
      expect(await served(LAST_LIST_MAX_AGE_MS)).toEqual(['main', 't3']);
    } finally {
      at.nameInEnvironment('t3', null);
      await at.forget('t3');
    }
  });
});

describe('a database added to the registry', () => {
  it('registry-added: the running client worker opens it and runs a job of its tenant there, without a restart', async () => {
    const w = await start();
    expect([opened('main'), begun(Y)]).toEqual([1, 0]);
    await at.register(Y);
    const tenant = await tenantIn(Y);
    await enqueue(tenant, 'added-client');
    await until('the job of y runs', () => ran('added-client').length > 0);
    await until('y is noted as open', () => opened(Y) === 1);
    expect(ran('added-client')).toEqual([at.names.y]);
    expect(workers).toEqual([w]);
    expect(lines.filter((l) => l.startsWith('worker.started '))).toHaveLength(1);
    expect([begun('main'), begun(Y), closed('main')]).toEqual([1, 1, 0]);
  });

  it('registry-added: the same for the staff worker, which reads the registry as the admin role', async () => {
    // The staff worker does not dispatch: that is the client worker's, here one pass beforehand.
    db.setDbRole('admin');
    await at.register(Y);
    await enqueue(await tenantIn(Y), 'added-staff', 'staff.regtest');
    const { openQueue } = await import('@erp/db/queue');
    const queue = await openQueue({ databaseId: Y });
    try {
      await queue.ensureQueues();
      await jobs.dispatchOnce(queue, { workerIds: [] });
    } finally {
      await queue.close({ timeoutMs: 1_000 });
    }
    await at.forget(Y);
    registry.resetRegistryCaches();
    seen.begun.length = 0;

    await start({ role: 'admin', kind: 'staff', queues: ['staff'], dispatch: false });
    expect([opened('main'), begun(Y)]).toEqual([1, 0]);
    await at.register(Y);
    await until('the staff job of y runs', () => ran('added-staff').length > 0);
    expect(ran('added-staff')).toEqual([at.names.y]);
    await until('it says so for its own kind', async () => {
      const cursor = await db.platformApi('admin').job_cursor_get('jobs.serves:staff');
      return jobs.parseServesNote(cursor)?.worker === workers[0]?.id;
    });
    expect(await noteNow()).toBeNull();
  });

  it('registry-added: a dedicated one is opened for one tenant, and at most 8 lanes are opened at once', async () => {
    const release: (() => void)[] = [];
    let under = 0;
    let most = 0;
    seen.queueOf = async (id) => {
      if (id === 'main') return idleQueue();
      most = Math.max(most, ++under);
      await new Promise<void>((resolve) => release.push(resolve));
      under--;
      return idleQueue();
    };
    const ids = Array.from({ length: 12 }, (_, i) => `d${i}`);
    for (const id of ids) await at.register(id, { kind: id === 'd3' ? 'dedicated' : 'shared' });
    try {
      const starting = start({ dispatch: false });
      await until('eight are being opened', () => under === 8);
      await sleep(REFRESH_MS * 3);
      expect([under, begun('main')]).toEqual([8, 1]);
      const releasing = setInterval(() => release.shift()?.(), 2);
      try {
        await starting;
        await until('all are open', () => ids.every((id) => opened(id) === 1));
      } finally {
        clearInterval(releasing);
      }
      expect(most).toBe(8);
      expect(seen.begun.filter((b) => b.oneTenant)).toEqual([{ id: 'd3', oneTenant: true }]);
      expect(ids.map(begun)).toEqual(ids.map(() => 1));
    } finally {
      for (const go of release) go();
      for (const id of ids) await at.forget(id);
    }
  });
});

describe('a database that leaves the registry', () => {
  it('registry-retired: disabled its lane closes, back it opens, retired it closes for good; no connection to it is left', async () => {
    await at.register(Y);
    await start();
    await until('y is open', () => opened(Y) === 1);
    expect(connections()).toBeGreaterThan(0);
    await at.setState(Y, 'disabled');
    await until('y is closed', () => closed(Y) === 1);
    expect(connections()).toBe(0);
    await at.setState(Y, 'active');
    await until('y is open again', () => opened(Y) === 2);
    await at.setState(Y, 'retired');
    await until('y is closed again', () => closed(Y) === 2);
    await sleep(REFRESH_MS * 5);
    expect([connections(), begun(Y), closed('main')]).toEqual([0, 2, 0]);
    await drain();
    expect([connections(), begun(Y)]).toEqual([0, 2]);
  });
});

describe('a database that must not be served', () => {
  it('registry-restore: a restored copy is never connected to, sealed or named by the environment, with a slow, a failing and an answered list', async () => {
    const [sealed, named] = [await at.trap(), await at.trap()];
    await at.register('r1', { kind: 'restore', url: sealed.url });
    await at.register('r2', { kind: 'restore', url: named.url });
    at.nameInEnvironment('r2', named.url);
    const none = () => expect([sealed.count(), named.count()]).toEqual([0, 0]);
    try {
      // Slow: `main` is open and works meanwhile.
      const under: Promise<unknown>[] = [];
      await at.whileListHangs(async () => {
        under.push(start(), drain());
        await until('main is open', () => opened('main') === 1);
        await sleep(REOPEN_MS * 3);
        none();
      });
      await Promise.all(under);
      await sleep(REFRESH_MS * 3);
      none();
      await Promise.all(workers.map((w) => w.stop()));

      registry.resetRegistryCaches();
      await at.withoutList(async () => {
        const failing = await start();
        await until('the list failed twice', () => listErrors().length >= 2);
        await drain();
        none();
        await failing.stop();
      });

      await start();
      await drain();
      await sleep(REFRESH_MS * 3);
      none();
      expect(seen.begun.filter((b) => b.id !== 'main' && b.id !== Y)).toEqual([]);

      // The servers do count: as shared databases both are tried at once.
      await at.register('r1', { url: sealed.url });
      await at.register('r2', { url: named.url });
      await until('both were tried', () => sealed.count() > 0 && named.count() > 0);
    } finally {
      at.nameInEnvironment('r2', null);
      await Promise.all(workers.map((w) => w.stop()));
      for (const id of ['r1', 'r2']) await at.forget(id);
    }
  });

  it('registry-unlisted: a process started after the retirement never connects to it although the environment names it; main without a listed row is served', async () => {
    const traps: Record<'shared' | 'restore', Trap> = {
      shared: await at.trap(),
      restore: await at.trap(),
    };
    for (const kind of ['shared', 'restore'] as const) {
      await at.register(`u${kind}`, { kind, state: 'retired', url: traps[kind].url });
      at.nameInEnvironment(`u${kind}`, traps[kind].url);
    }
    await at.setState('main', 'retired');
    try {
      // `resetRegistryCaches` before the case: this process remembers nothing of the registry.
      await enqueue(inMain, 'unlisted-main');
      await start();
      await until('main runs its job', () => ran('unlisted-main').length > 0);
      await sleep(REFRESH_MS * 5);
      await drain();
      expect([traps.shared.count(), traps.restore.count()]).toEqual([0, 0]);
      expect([opened('main'), closed('main')]).toEqual([1, 0]);
      expect(lines.filter((l) => l.startsWith('queue.database_unlisted ')).sort()).toEqual([
        'queue.database_unlisted {"id":"urestore"}',
        'queue.database_unlisted {"id":"ushared"}',
      ]);
      // Listed again it is tried: the server does count.
      await at.setState('ushared', 'active');
      await until('it was tried', () => traps.shared.count() > 0);
      expect(traps.restore.count()).toBe(0);
    } finally {
      await at.setState('main', 'active');
      await Promise.all(workers.map((w) => w.stop()));
      for (const id of ['ushared', 'urestore']) {
        at.nameInEnvironment(id, null);
        await at.forget(id);
      }
    }
  });

  it('databaseIds may name a database of the registry; an id nobody knows and a restored copy are TypeErrors', async () => {
    const trap = await at.trap();
    await at.register(Y);
    await at.register('r3', { kind: 'restore', url: trap.url });
    try {
      for (const id of ['nowhere', 'r3']) {
        await expect(start({ databaseIds: [id] })).rejects.toThrow(TypeError);
        await expect(drain({ databaseIds: [id] })).rejects.toThrow(TypeError);
      }
      expect(seen.begun).toEqual([]);
      await enqueue(await tenantIn(Y), 'named-y');
      expect(await drain({ databaseIds: [Y] })).toMatchObject({ ran: true, failed: 0 });
      expect(ran('named-y')).toEqual([at.names.y]);
      await start({ databaseIds: [Y] });
      expect([opened(Y), begun('main'), trap.count()]).toEqual([1, 0, 0]);
    } finally {
      await at.forget('r3');
    }
  });
});

describe('the platform does not answer', () => {
  it('registry-down: the lanes keep running jobs, and a database that is not open yet is not opened', async () => {
    const trap = await at.trap();
    await at.register(Y);
    await at.register('t2', { url: trap.url });
    try {
      await start();
      await until('y is open', () => opened(Y) === 1);
      await until('t2 is tried', () => trap.count() > 0);
      const tenant = await tenantIn(Y);
      await at.withoutList(async () => {
        await until('the list failed', () => listErrors().length >= 1);
        // A try under way when the list failed may still end.
        let tries = -1;
        await until('no try is under way', async () => {
          tries = trap.count();
          await sleep(REOPEN_MS * 3);
          return trap.count() === tries;
        });
        await enqueue(inMain, 'down-main');
        await enqueue(tenant, 'down-y');
        await until('both run', () => ran('down-main').length + ran('down-y').length === 2);
        await until('the list failed again', () => listErrors().length >= 4);
        expect(trap.count()).toBe(tries);
        expect([closed('main'), closed(Y)]).toEqual([0, 0]);
      });
      expect([ran('down-main'), ran('down-y')]).toEqual([[at.names.main], [at.names.y]]);
      const tries = trap.count();
      await until('t2 is tried again', () => trap.count() > tries);
    } finally {
      await Promise.all(workers.map((w) => w.stop()));
      await at.forget('t2');
    }
  });

  it('registry-down: at the start main opens and runs jobs, the others open once a list answers', async () => {
    await at.register(Y);
    // Queued by a process that read the list, as in 'registry-drain' above.
    await enqueue(inMain, 'start-main');
    await at.withoutList(async () => {
      await start();
      await until('main runs its job', () => ran('start-main').length > 0);
      expect([opened('main'), begun(Y)]).toEqual([1, 0]);
    });
    await until('y is open', () => opened(Y) === 1);
    expect(begun('main')).toBe(1);
  });

  it('registry-down: a process that never read a list runs the jobs of main too, but reaches no tenant data of another database until one answers', async () => {
    await at.register(Y);
    const tenant = await tenantIn(Y);
    await enqueue(inMain, 'cold-main');
    await enqueue(tenant, 'cold-y');
    // As a process that has just started. `main` alone is known without a list to be the control
    // plane's own (`databaseRegion` in packages/db/src/registry.ts).
    registry.resetRegistryCaches();
    const nameIn = (of: TestTenant) =>
      db
        .getTenantDb(of.tenantId)
        .read((tx) => tx.query<{ name: string }>('select current_database()::text as name'));
    await at.withoutList(async () => {
      await start();
      await until('main runs its job', () => ran('cold-main').length > 0);
      await until('the list failed again', () => listErrors().length >= 4);
      expect([opened('main'), begun(Y)]).toEqual([1, 0]);
      expect(await nameIn(inMain)).toEqual([{ name: at.names.main }]);
      await expect(nameIn(tenant)).rejects.toMatchObject({ code: '42501' });
      expect(ran('cold-y')).toEqual([]);
    });
    await until('the job of y runs', () => ran('cold-y').length > 0);
    expect(ran('cold-y')).toEqual([at.names.y]);
    // At the first try: the failing list cost the job of main no attempt.
    expect(ran('cold-main')).toEqual([at.names.main]);
    expect(lines.filter((l) => l.startsWith('job.failed '))).toEqual([]);
    expect(await nameIn(tenant)).toEqual([{ name: at.names.y }]);
  });
});

describe('the drain pass and a worker', () => {
  it('registry-drain: without a worker the pass runs a job in y; two passes a minute apart start at different databases', async () => {
    await at.register(Y);
    await enqueue(await tenantIn(Y), 'drain-y');
    const now = new Date();
    expect(await drain({ now })).toMatchObject({ ran: true, failed: 0 });
    expect(ran('drain-y')).toEqual([at.names.y]);
    const first = seen.begun.splice(0).map((b) => b.id);
    await drain({ now: new Date(now.getTime() + 60_000) });
    const second = seen.begun.map((b) => b.id);
    expect([...first].sort()).toEqual(['main', Y]);
    expect(second).toEqual([...first].reverse());
  });

  it('drain-live-worker: a fresh note keeps the pass from connecting; a stale, broken or future one, or that of another worker, does not', async () => {
    const trap = await at.trap();
    await at.setState(Y, 'disabled');
    await at.register('t3', { kind: 'dedicated', url: trap.url });
    const now = new Date();
    const worker = newId();
    const aged = (ageMs: number, serves = ['main', 't3']) => ({
      at: new Date(now.getTime() - ageMs).toISOString(),
      worker,
      serves,
    });
    /** The databases a pass opens, and the connections to `t3`. */
    const pass = async (note: unknown, options: Partial<DrainOptions> = {}) => {
      await setNote(note);
      seen.begun.length = 0;
      const before = trap.count();
      const { ran: any } = await drain({ now, workerIds: undefined, ...options });
      return { any, ids: seen.begun.map((b) => b.id).sort(), tried: trap.count() > before };
    };
    const none = { any: false, ids: [], tried: false };
    const all = { ids: ['main', 't3'], tried: true };
    try {
      expect(await pass(aged(0))).toEqual(none);
      expect(await pass(aged(29_999))).toEqual(none);
      expect(await pass(aged(-60_000))).toEqual(none);
      expect(await pass(aged(0), { workerIds: [worker] })).toEqual(none);
      // Without `now` it is judged by the clock of this machine.
      expect(await pass(aged(0), { now: undefined })).toEqual(none);
      // Only what it names.
      expect(await pass(aged(0, ['main']))).toEqual({ any: false, ids: ['t3'], tried: true });
      expect(seen.begun).toEqual([{ id: 't3', oneTenant: true }]);
      const others = [aged(30_000), aged(-60_001), '{"at":', 'null', { ...aged(0), at: 'soon' }];
      for (const note of [...others, { ...aged(0), serves: 'main,t3' }]) {
        expect(await pass(note), JSON.stringify(note)).toMatchObject(all);
      }
      expect(await pass(aged(0), { workerIds: [newId()] })).toMatchObject(all);
      expect(await pass(aged(0), { workerIds: [] })).toMatchObject(all);
      // The note of a worker of the other kind says nothing about this one.
      expect(await pass(aged(0), { kind: 'staff' })).toMatchObject(all);
    } finally {
      await at.forget('t3');
    }
  });

  it('drain-live-worker: a worker names what it serves, so a pass leaves it alone; one with tenantIds or schema writes nothing', async () => {
    await at.register(Y);
    const part = { tenantIds: [inMain.tenantId], databaseIds: ['main'] };
    await (await start(part)).stop();
    await (await start({ databaseIds: ['main'], schema: 'pgboss' })).stop();
    expect(await noteNow()).toBeNull();
    const seam = await start({ ...part, serves: true });
    await until('the seam writes it', async () => (await noteNow())?.worker === seam.id);
    await seam.stop();

    const w = await start();
    await until('it names both', async () => (await noteNow())?.worker === w.id);
    expect((await noteNow())?.serves).toEqual(['main', Y]);
    seen.begun.length = 0;
    expect(await drain({ workerIds: [w.id] })).toMatchObject({ ran: false });
    expect(seen.begun).toEqual([]);
    // Without the note the heartbeats keep it away, as before: it has to connect to see them.
    await setNote('');
    expect(await drain({ workerIds: [w.id] })).toMatchObject({ ran: false });
    expect(seen.begun).toHaveLength(2);
  });
});

/** A queue without work whose heartbeats can be made to fail. */
function idleQueue(beatFails: () => boolean = () => false): Partial<Queue> {
  return {
    async ensureQueues() {
      return [];
    },
    async beat() {
      if (beatFails()) throw new Error('the database is gone');
    },
    async work(_name) {
      return { id: 'idle', options: {} } as never;
    },
    async fetch() {
      return [];
    },
    failures: { deleteOlderThan: async () => 0 } as unknown as Queue['failures'],
    async close() {},
  };
}

describe('a database that hangs, and one that refuses', () => {
  it('a pass gives up a database that never opens and one that never answers, and serves the others', async () => {
    const never = new Promise<never>(() => {});
    const beaten: string[] = [];
    let late: (queue: unknown) => void = () => {};
    let closedLate = 0;
    /** What h2 was asked and never answers. */
    const hangs: string[] = [];
    const hang = (what: string) => {
      hangs.push(what);
      return never;
    };
    const passed = (id: string) => ({
      ...idleQueue(),
      databaseId: id,
      liveWorker: () => (id === 'h2' ? hang('liveWorker') : Promise.resolve(false)),
      beat: async () => void beaten.push(id),
      supervise: async () => {},
      claimDue: async () => [],
      deleteDue: async () => 0,
      liveBuilds: async () => [],
      close: () => (id === 'h2' ? hang('close') : Promise.resolve()),
    });
    seen.queueOf = (id) =>
      id === 'h1' ? new Promise((resolve) => (late = resolve)) : Promise.resolve(passed(id));
    for (const id of ['h1', 'h2']) await at.register(id);
    // The clock runs as always, and is put forward only while the pass does nothing but wait for h2.
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'],
      shouldAdvanceTime: true,
    });
    try {
      const began = performance.now();
      // The minute is that of the hanging ones: h1 first, then h2, and the others wait for both.
      await drain({ budgetMs: 200, databaseIds: ['h1', 'main'], now: new Date(0) });
      expect(beaten).toEqual(['main']);
      late({ ...passed('h1'), close: async () => void closedLate++ });
      await until('what opened too late is closed', () => closedLate === 1);
      const pass = drain({ budgetMs: 200, databaseIds: ['h2'], now: new Date(0) });
      for (const [asked, waitedMs] of [
        ['liveWorker', 2_200],
        ['close', 2_000],
      ] as const) {
        await until(`h2 is asked: ${asked}`, () => hangs.at(-1) === asked);
        await vi.advanceTimersByTimeAsync(waitedMs);
      }
      await pass;
      expect(performance.now() - began).toBeLessThan(4_800);
      const failed = lines.filter((l) => l.startsWith('drain.error '));
      expect(failed.map((l) => /"databaseId":"(\w+)","code":"(\w+)"/.exec(l)?.slice(1))).toEqual([
        ['h1', 'TIMEOUT'],
        ['h2', 'TIMEOUT'],
      ]);
    } finally {
      for (const id of ['h1', 'h2']) await at.forget(id);
    }
  });

  it('a pass whose budget ends before its list begins no database it has no time to open, and calls none a failure', async () => {
    // The clock of the pass: an opening takes what `takes` says, and nothing else takes any time.
    let clock = 1_000_000;
    const takes: Record<string, number> = { q1: 10, q2: 10, s1: 60, t1: 40, t2: 40, t3: 40 };
    const beaten: string[] = [];
    seen.queueOf = (id) => {
      const ms = takes[id];
      if (ms === undefined) return new Promise(() => {});
      clock += ms;
      return Promise.resolve({
        ...idleQueue(),
        databaseId: id,
        liveWorker: async () => false,
        beat: async () => void beaten.push(id),
        supervise: async () => {},
        claimDue: async () => [],
        deleteDue: async () => 0,
        liveBuilds: async () => [],
      });
    };
    const ids = [...Object.keys(takes), 'n1'];
    for (const id of ids) await at.register(id);
    const pass = async (budgetMs: number, databaseIds: string[]) => {
      seen.begun.length = 0;
      beaten.length = 0;
      lines.length = 0;
      const time = vi.spyOn(Date, 'now').mockImplementation(() => clock);
      try {
        await drain({ budgetMs, databaseIds, now: new Date(0) });
      } finally {
        time.mockRestore();
      }
      return {
        begun: seen.begun.map((b) => b.id),
        beaten: [...beaten],
        failed: lines.filter((l) => l.startsWith('drain.error ')),
      };
    };
    try {
      // 150 ms: t1 has 75 to open and takes 40, t2 has 55; t3 would have 35, less than any took.
      expect(await pass(150, ['t1', 't2', 't3'])).toEqual({
        begun: ['t1', 't2'],
        beaten: ['t1', 't2'],
        failed: [],
      });
      // n1 never opens. After q1 (10) and s1 (60) it has 55 ms of the 180: less than s1 took, so
      // that says nothing about it, and q2 after it is served.
      expect(await pass(180, ['q1', 's1', 'n1', 'q2'])).toEqual({
        begun: ['q1', 's1', 'n1', 'q2'],
        beaten: ['q1', 's1', 'q2'],
        failed: [],
      });
      // With more time than any opening of the pass took, it is one that hangs.
      const { begun: tried, failed } = await pass(180, ['q1', 'n1']);
      expect(tried).toEqual(['q1', 'n1']);
      expect(failed.map((l) => /"databaseId":"(\w+)","code":"(\w+)"/.exec(l)?.slice(1))).toEqual([
        ['n1', 'TIMEOUT'],
      ]);
      // One slow opening does not end the pass: with a second or more to open, the next is begun.
      takes.s1 = 4_000;
      expect(await pass(11_000, ['s1', 'q1', 'q2'])).toMatchObject({
        beaten: ['s1', 'q1', 'q2'],
        failed: [],
      });
    } finally {
      for (const id of ids) await at.forget(id);
    }
  });

  it.each([
    ['refuses the password', { code: '28P01' }],
    // The fenced old side of a switch-over (TS7C): the refusal of `CONNECT`, never a missing privilege.
    ['refuses the login', { code: '42501', severity: 'FATAL' }],
  ])(
    'a lane whose database %s is opened anew, one named by the environment is not',
    async (_what, fields) => {
      const refused = new Set<string>();
      let closes = 0;
      seen.queueOf = async (id) => ({
        ...idleQueue(),
        beat: async () => {
          if (refused.has(id)) throw Object.assign(new Error('refused'), fields);
        },
        close: async () => {
          // The new opening reads the credential again.
          refused.delete(id);
          closes++;
        },
      });
      await at.register(Y);
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      await start({ dispatch: false, serves: false });
      await until('y is open', () => opened(Y) === 1);
      refused.add(Y).add('main');
      await sleep(REFRESH_MS * 3);
      expect(closes).toBe(0);
      await vi.advanceTimersByTimeAsync(jobs.BEAT_MS);
      await until('y is open again', () => opened(Y) === 2);
      await vi.advanceTimersByTimeAsync(jobs.BEAT_MS);
      await sleep(REFRESH_MS * 3);
      expect([opened(Y), closed(Y), opened('main'), closed('main')]).toEqual([2, 1, 1, 0]);
      refused.clear();
    },
  );
});

describe('a lane whose database does not answer (finding TS7C-M4)', () => {
  const refusedSocket = { code: 'ECONNREFUSED', syscall: 'connect' };
  it.each([
    ['does not answer', refusedSocket, true],
    // `pg` gives its own connect timeout, and a connection that broke, no code at all.
    ['does not answer, told without a code', {}, true],
    ['answers with an error of its own', { code: '42P01', severity: 'ERROR' }, false],
  ])(
    'one that %s: closed after 30 s and then opened anew; never one named by the environment',
    async (_what, fields, anew) => {
      const silent = new Set<string>();
      let closes = 0;
      let release: () => void = () => {};
      seen.queueOf = async (id) => ({
        ...idleQueue(),
        beat: async () => {
          if (silent.has(id)) throw Object.assign(new Error('no answer'), fields);
        },
        close: async () => {
          closes++;
          // Its running jobs end first, as `boss.stop` waits for them.
          if (silent.delete(id)) await new Promise<void>((resolve) => (release = resolve));
        },
      });
      await at.register(Y);
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
      await start({ dispatch: false, serves: false });
      await until('y is open', () => opened(Y) === 1);
      silent.add(Y).add('main');
      // Shorter than `BEAT_LOST_MS`: a database that is back by then keeps its lane.
      await vi.advanceTimersByTimeAsync(2 * jobs.BEAT_MS);
      await sleep(REFRESH_MS * 3);
      expect(closes).toBe(0);
      await vi.advanceTimersByTimeAsync(2 * jobs.BEAT_MS);
      await sleep(REFRESH_MS * 5);
      // Two lanes of one database never run side by side.
      expect([closes, begun(Y)]).toEqual([anew ? 1 : 0, 1]);
      if (anew) {
        release();
        await until('y is open again', () => opened(Y) === 2);
      }
      // The new one is heard: it stays. That of the environment would read the same address again.
      await vi.advanceTimersByTimeAsync(2 * jobs.BEAT_MS);
      await sleep(REFRESH_MS * 3);
      const times = anew ? 1 : 0;
      expect([opened(Y), closed(Y)]).toEqual([1 + times, times]);
      expect([opened('main'), closed('main')]).toEqual([1, 0]);
      silent.clear();
    },
  );
});

describe("the product's intervals, on a fake clock", () => {
  let yFails = false;

  beforeEach(async () => {
    yFails = false;
    seen.queueOf = async (id) => idleQueue(() => id === Y && yFails);
    await at.setState(Y, 'disabled');
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    });
  });

  /** Lets the clock run in steps of a second; what the platform is asked is answered in between. */
  const run = async (seconds: number, done: () => boolean = () => false): Promise<number> => {
    for (let s = 1; s <= seconds; s++) {
      await vi.advanceTimersByTimeAsync(1_000);
      await until('the platform answers', () => seen.asking === 0);
      await vi.advanceTimersByTimeAsync(0);
      if (done()) return s;
    }
    return Number.POSITIVE_INFINITY;
  };

  it('registry-interval: the product asks every 60,000 ms and never takes an older list, so a new database is served within 70 s', async () => {
    expect([jobs.DATABASES_EVERY_MS, registry.REGISTRY_LIST_TTL_MS]).toEqual([60_000, 60_000]);
    const timers = vi.spyOn(globalThis, 'setTimeout');
    // Without the note: its write would have to answer within 30 s of a clock that runs ahead.
    await start({ dispatch: false, serves: false, refreshMs: undefined, reopenMs: undefined });
    await until('it waits', () => timers.mock.calls.some(([, ms]) => ms === 60_000));
    // Another caller of this process renews the cached list between two looks of the worker, and
    // the database is registered right after: that list says for 60 s more that there is none.
    await run(58);
    await db.listDatabases({ maxAgeMs: 0 });
    await at.register(Y);
    expect((await db.listDatabases()).find((d) => d.id === Y)?.state).toBe('disabled');
    expect(await run(70, () => opened(Y) === 1)).toBeLessThanOrEqual(5);

    // The other way round: registered just after a look, it waits for the next one.
    await at.register('z');
    try {
      const waited = await run(70, () => opened('z') === 1);
      expect(waited).toBeGreaterThan(30);
      expect(waited).toBeLessThanOrEqual(70);
      expect(lines.filter((l) => l.startsWith('worker.error '))).toEqual([]);
    } finally {
      await at.forget('z');
    }
  });

  it('registry-down: a list that never answers counts as failed after 30 s; the start does not wait for it, and the next look asks anew', async () => {
    await at.register(Y);
    await at.whileListHangs(async () => {
      let started = false;
      const starting = start({
        dispatch: false,
        refreshMs: undefined,
        reopenMs: undefined,
      }).then(() => {
        started = true;
      });
      await until('main is open', () => opened('main') === 1);
      await vi.advanceTimersByTimeAsync(5_000);
      await until('it has started', () => started);
      await starting;
      expect(listErrors()).toEqual([]);
      await vi.advanceTimersByTimeAsync(24_999);
      expect(listErrors()).toEqual([]);
      await vi.advanceTimersByTimeAsync(1);
      expect(listErrors()).toHaveLength(1);
      expect(listErrors()[0]).toContain('"code":"TIMEOUT"');
      expect([begun('main'), begun(Y)]).toEqual([1, 0]);
    });
    expect(await run(10, () => opened(Y) === 1)).toBeLessThanOrEqual(6);
  });

  it('drain-live-worker: a worker that lost a database does not name it any more, though its lane is open', async () => {
    await at.register(Y);
    await start({ dispatch: false, refreshMs: undefined, reopenMs: undefined });
    /** Lets the clock run by one heartbeat until the note names exactly these. */
    const names = (ids: string[]) =>
      until(`it names ${ids}`, async () => {
        await run(jobs.BEAT_MS / 1_000);
        return String((await noteNow())?.serves) === String(ids);
      });
    await names(['main', Y]);
    yFails = true;
    await names(['main']);
    expect(closed(Y)).toBe(0);
    yFails = false;
    await names(['main', Y]);
  });
});
