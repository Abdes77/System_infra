// TS6CS02: a worker keeps one lane per tenant database of a list it asks for again while it runs.
// Two scratch databases of this file's own, copies of the run's scratch template: the first holds
// the platform and the tenant database `main`, the second is `x`. The variables of all four roles
// name them before anything of `@erp/db` is imported, so every connection, queue (the product's
// schema `pgboss`) and heartbeat of the file stands there, never in the shared test databases.
// `openQueue` is the real one; around it stand two gates per database (an opening and a dispatch
// pass that hang) and a count of the queues that are open at once.
import { randomBytes } from 'node:crypto';
import type { Change, Json } from '@erp/db';
import type { TestTenant } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StartWorkerOptions, WorkerHandle } from '../src/index.ts';

interface Gate {
  opened: Promise<void>;
  open(): void;
}

const seen = vi.hoisted(() => ({
  /** An opening of this database waits for its gate. */
  gates: new Map<string, { opened: Promise<void> }>(),
  /** A dispatch pass over this database waits for its gate; how many wait now. */
  passes: new Map<string, { opened: Promise<void> }>(),
  held: 0,
  /** Per database: openings begun, queues open now, and the most that were open at once. */
  begun: new Map<string, number>(),
  live: new Map<string, number>(),
  peak: new Map<string, number>(),
  /** How often the environment's list was read. */
  listed: 0,
}));

vi.mock('@erp/db/queue', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db/queue')>();
  const add = (map: Map<string, number>, id: string, n: number) => {
    map.set(id, (map.get(id) ?? 0) + n);
    return map.get(id) ?? 0;
  };
  return {
    ...real,
    dispatchDatabaseIds(...args: Parameters<typeof real.dispatchDatabaseIds>) {
      seen.listed++;
      return real.dispatchDatabaseIds(...args);
    },
    async openQueue(...args: Parameters<typeof real.openQueue>) {
      const id = args[0]?.databaseId ?? 'main';
      add(seen.begun, id, 1);
      await seen.gates.get(id)?.opened;
      const queue = await real.openQueue(...args);
      seen.peak.set(id, Math.max(seen.peak.get(id) ?? 0, add(seen.live, id, 1)));
      return {
        ...queue,
        async claimDue(...claimArgs: Parameters<typeof queue.claimDue>) {
          const pass = seen.passes.get(id);
          if (pass) {
            seen.held++;
            await pass.opened;
            seen.held--;
          }
          return queue.claimDue(...claimArgs);
        },
        async close(...closeArgs: Parameters<typeof queue.close>) {
          await queue.close(...closeArgs);
          add(seen.live, id, -1);
        },
      };
    },
  };
});

const PREFIX = 'erp_ts6c_lanes_';
const names = { main: '', x: '' };
const REFRESH_MS = 30;
const REOPEN_MS = 40;
const BUILD = 'lanes-build';

let jobs: typeof import('../src/index.ts');
let db: typeof import('@erp/db');
let testing: typeof import('@erp/db/testing');
let newId: typeof import('@erp/db/id').newId;
let psql: (sql: string) => string;
let inMain: TestTenant;
let inX: TestTenant;

/** The variable of the dispatcher for a further tenant database. */
const dispatchKey = (id: string) => `${['DISPATCH', 'TENANT', 'DATABASE', 'URL'].join('_')}_${id}`;
const urls: Record<string, string> = {};

const runs: { tag: string; database: string }[] = [];
const ended: string[] = [];
const holds = new Map<string, Gate>();
const lines: string[] = [];
const workers: WorkerHandle[] = [];
let list: string[] = [];
let asked = 0;

function gate(): Gate {
  let open: () => void = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open: () => open() };
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function until(what: string, probe: () => boolean | Promise<boolean>): Promise<void> {
  const end = Date.now() + 4_000;
  while (!(await probe())) {
    if (Date.now() > end) throw new Error(`${what}: not in time\n${lines.join('\n')}`);
    await sleep(10);
  }
}

/** The list was asked for `n` more times, so what changed before has been seen. */
async function refreshed(n = 2): Promise<void> {
  const from = asked;
  await until(`${n} looks at the list`, () => asked >= from + n);
}

const start = async (options: Partial<StartWorkerOptions> = {}): Promise<WorkerHandle> => {
  const worker = await jobs.startWorker({
    role: 'client',
    kind: 'worker',
    queues: ['interactive'],
    dispatch: true,
    build: BUILD,
    superviseIntervalSeconds: 1,
    stopGraceMs: 2_000,
    refreshMs: REFRESH_MS,
    reopenMs: REOPEN_MS,
    ...(options.databaseIds
      ? {}
      : {
          databases: async () => {
            asked++;
            return list;
          },
        }),
    ...options,
  });
  workers.push(worker);
  return worker;
};

/** Queues the test job in the tenant, held when asked; resolves to its outbox id. */
async function enqueue(tenant: TestTenant, tag: string, hold = false): Promise<string> {
  if (hold) holds.set(tag, gate());
  const change: Change<string> = {
    actor: { userId: null, staffId: newId(), requestId: newId() },
    action: 'lanetest.queue',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => jobs.enqueueJob(tx, 'lanetest.run', { tag } as Json),
    audit: () => ({}),
    events: () => [{ topic: 'lanetest.queued', payload: {} }],
  };
  return db.commitChange(db.getTenantDb(tenant.tenantId), change);
}

const ran = (tag: string) => runs.filter((r) => r.tag === tag).map((r) => r.database);

const query = <R extends Record<string, unknown>>(id: 'main' | 'x', sql: string, args: unknown[]) =>
  testing.withConn('dispatch', id === 'main' ? 'tenant' : `tenant:${id}`, (c) =>
    c.query<R>(sql, args),
  );

/** The build in the worker's heartbeat in that database; undefined without a heartbeat there. */
const buildIn = async (id: 'main' | 'x', worker: WorkerHandle) =>
  (
    await query<{ build: string | null }>(
      id,
      'select build from jobs.workers where id = $1::uuid',
      [worker.id],
    )
  )[0]?.build;

/** The queue jobs of event `ref` in that database. */
const queueJobs = (id: 'main' | 'x', ref: string) =>
  query<{ state: string; retry_count: number }>(
    id,
    `select state::text, retry_count from pgboss.job where data->>'ref' = $1`,
    [ref],
  );

/** The dispatcher's connections to that database: those of the lanes. */
const connections = async (id: 'main' | 'x'): Promise<number> =>
  Number(
    psql(
      `select count(*) from pg_stat_activity
        where datname = '${names[id]}' and usename = 'erp_dispatch'`,
    ),
  );

const linesOf = (event: string, worker: WorkerHandle | null, databaseId: string) =>
  lines.filter(
    (l) =>
      l.startsWith(`${event} `) &&
      l.includes(`"databaseId":"${databaseId}"`) &&
      (worker === null || l.includes(worker.id)),
  );
const opened = (w: WorkerHandle, id: string) => linesOf('worker.database_opened', w, id).length;
const closed = (w: WorkerHandle, id: string) => linesOf('worker.database_closed', w, id).length;
const failedOpens = (id: string) =>
  linesOf('worker.error', null, id).filter((l) => l.includes('"step":"open"')).length;
const live = (id: string) => seen.live.get(id) ?? 0;
const begun = (id: string) => seen.begun.get(id) ?? 0;

beforeAll(async () => {
  const run = randomBytes(4).toString('hex');
  names.main = `${PREFIX}main_${run}`;
  names.x = `${PREFIX}x_${run}`;
  for (const [key, value] of Object.entries(process.env)) {
    if (!value || !/^postgres(ql)?:\/\//.test(value)) continue;
    // A further tenant database of the run (`pnpm test:split`) is not this file's.
    if (!key.endsWith('URL')) {
      vi.stubEnv(key, undefined);
      continue;
    }
    const url = new URL(value);
    url.pathname = `/${names.main}`;
    vi.stubEnv(key, url.toString());
    if (key.includes('_TENANT_')) {
      url.pathname = `/${names.x}`;
      vi.stubEnv(`${key}_X`, url.toString());
      urls[`${key}_X`] = url.toString();
    }
  }
  // From here on: nothing of `@erp/db` was imported before the variables stood.
  psql = (await import('../../db/test/dated/scratch.ts')).psql;
  testing = await import('@erp/db/testing');
  const like = `${PREFIX}%`.replaceAll('_', '\\_');
  const stale = psql(`select datname from pg_database where datname like '${like}'`);
  for (const name of stale.split('\n').filter(Boolean)) {
    psql(`drop database if exists "${name}" with (force)`);
  }
  for (const name of [names.main, names.x]) {
    if (!testing.createFromScratchTemplate(name, psql)) throw new Error('no scratch template');
  }
  db = await import('@erp/db');
  newId = (await import('@erp/db/id')).newId;
  jobs = await import('../src/index.ts');

  // The template says it is `main`, and a tenant transaction is refused by a database whose own
  // id is not the one it was routed to (`hosting.enter`, track TS6A).
  await testing.withConn('migrator', 'tenant:x', (c) =>
    c.query(`update hosting.settings set value = 'x' where key = 'database_id'`),
  );
  await testing.withConn('migrator', 'platform', async (c) => {
    await c.query(`insert into platform.plans (key, name) values ('lanes', 'lanes')`);
    await c.query(`insert into platform.features (key) values ('core') on conflict do nothing`);
    await c.query(
      `insert into platform.plan_features (plan_key, feature_key) values ('lanes', 'core')`,
    );
  });
  inMain = await testing.createTestTenant({ planKey: 'lanes' });
  inX = await testing.createTestTenant({ planKey: 'lanes', database: 'x' });
  jobs.defineJob({
    name: 'lanetest.run',
    queue: 'interactive',
    feature: 'core',
    async handler(ctx) {
      const { tag } = (ctx.event?.payload ?? {}) as { tag: string };
      const rows = await ctx.db.read((tx) =>
        tx.query<{ name: string }>('select current_database()::text as name'),
      );
      runs.push({ tag, database: String(rows[0]?.name) });
      await holds.get(tag)?.opened;
      ended.push(tag);
    },
  });
}, 60_000);

beforeEach(() => {
  list = ['main'];
  asked = 0;
  lines.length = 0;
  seen.gates.clear();
  seen.passes.clear();
  seen.begun.clear();
  seen.peak.clear();
  const keep = (...args: unknown[]) => {
    lines.push(args.map(String).join(' '));
  };
  vi.spyOn(console, 'log').mockImplementation(keep);
  vi.spyOn(console, 'error').mockImplementation(keep);
});

afterEach(async () => {
  for (const hold of holds.values()) hold.open();
  await Promise.all(workers.splice(0).map((w) => w.stop()));
  vi.restoreAllMocks();
  // Whatever a case did: a stopped worker holds no queue.
  expect([...seen.live.values()].filter((n) => n !== 0)).toEqual([]);
});

afterAll(() => {
  vi.unstubAllEnvs();
  for (const name of [names.main, names.x]) {
    if (name) psql?.(`drop database if exists "${name}" with (force)`);
  }
}, 30_000);

describe('the lanes of a running worker', () => {
  it('lane-opens: an id added to the list gets a lane and runs a job without a restart', async () => {
    const w = await start();
    await enqueue(inX, 'opens-x');
    await refreshed();
    expect(begun('x')).toBe(0);
    expect(await connections('x')).toBe(0);

    // Two spellings of one id are one database.
    list = ['main', 'x', 'X'];
    await until('the job of x runs', () => ended.includes('opens-x'));
    expect(ran('opens-x')).toEqual([names.x]);
    expect(await buildIn('x', w)).toBe(BUILD);
    expect(await buildIn('main', w)).toBe(BUILD);
    await refreshed();
    expect([begun('main'), begun('x')]).toEqual([1, 1]);
    expect([opened(w, 'main'), opened(w, 'x')]).toEqual([1, 1]);
  });

  it("lane-opens: without databases or databaseIds the list is the environment's, asked for again", async () => {
    const w = await start({ databases: undefined });
    expect([opened(w, 'main'), opened(w, 'x')]).toEqual([1, 1]);
    const started = lines.find((l) => l.startsWith('worker.started '));
    expect(JSON.parse(String(started).slice('worker.started '.length)).databases).toEqual([
      'main',
      'x',
    ]);
    vi.stubEnv(dispatchKey('X'), undefined);
    try {
      await until('x is closed', () => closed(w, 'x') === 1);
    } finally {
      vi.stubEnv(dispatchKey('X'), urls[dispatchKey('X')]);
    }
    await until('x is open again', () => opened(w, 'x') === 2);
    expect(closed(w, 'main')).toBe(0);
  });

  it('lane-closes: its running job ends once, its heartbeat there has no build, no connection is left', async () => {
    list = ['main', 'x'];
    // Queued first: the first dispatch pass of the lane takes it, no test waits for the second.
    const ref = await enqueue(inX, 'closes-held', true);
    const w = await start();
    await until('the job runs', () => ran('closes-held').length === 1);

    list = ['main'];
    await until('it left the live builds', async () => (await buildIn('x', w)) === null);
    // The job still runs, so its lane is not closed; a new one is not taken any more.
    expect([closed(w, 'x'), live('x'), ended.includes('closes-held')]).toEqual([0, 1, false]);
    const late = await enqueue(inX, 'closes-late');
    holds.get('closes-held')?.open();
    await until('the lane is closed', () => closed(w, 'x') === 1);
    expect(ended.filter((t) => t === 'closes-held')).toHaveLength(1);
    expect(await queueJobs('x', ref)).toEqual([{ state: 'completed', retry_count: 0 }]);
    expect(await connections('x')).toBe(0);

    // A second of the other lane: every timer of the closed one (its supervise pass comes each
    // second) would have asked its database by now.
    await enqueue(inMain, 'closes-main');
    await sleep(1_100);
    await until('main runs on', () => ended.includes('closes-main'));
    expect(await connections('x')).toBe(0);
    expect(await buildIn('x', w)).toBeNull();
    expect(await buildIn('main', w)).toBe(BUILD);
    expect(ran('closes-late')).toEqual([]);
    expect(await queueJobs('x', late)).toEqual([]);
    expect(lines.filter((l) => l.startsWith('worker.error'))).toEqual([]);
  });

  it('lane-closes: a job that outlives the grace is cut off once: the lane closes, the job is tried again later', async () => {
    const stray: unknown[] = [];
    const onStray = (error: unknown) => stray.push(error);
    process.on('unhandledRejection', onStray);
    try {
      list = ['main', 'x'];
      const ref = await enqueue(inX, 'closes-long', true);
      const w = await start({ stopGraceMs: 1_000 });
      await until('the job runs', () => ran('closes-long').length === 1);
      list = ['main'];
      await until('the lane is closed', () => closed(w, 'x') === 1);
      expect(ended).not.toContain('closes-long');
      expect(await connections('x')).toBe(0);
      const waiting = [{ state: 'retry', retry_count: 0 }];
      expect(await queueJobs('x', ref)).toEqual(waiting);

      // Its handler ends after all: the closed queue is not asked, nothing is settled again.
      holds.get('closes-long')?.open();
      await until('the handler ends', () => ended.includes('closes-long'));
      await sleep(300);
      expect(await queueJobs('x', ref)).toEqual(waiting);
      expect(await connections('x')).toBe(0);
      expect(stray).toEqual([]);

      // The next lane takes the job again and finds it done.
      await query('x', `update pgboss.job set start_after = now() where data->>'ref' = $1`, [ref]);
      list = ['main', 'x'];
      await until(
        'the job is settled',
        async () => (await queueJobs('x', ref))[0]?.state === 'completed',
      );
      expect(ran('closes-long')).toEqual([names.x]);
      expect(await queueJobs('x', ref)).toHaveLength(1);
    } finally {
      process.off('unhandledRejection', onStray);
    }
  });

  it('lane-closes: a pass that hangs does not keep the lane open, and asks nothing once it goes on', async () => {
    const pass = gate();
    seen.passes.set('x', pass);
    list = ['main', 'x'];
    const w = await start({ stopGraceMs: 1_000 });
    await until('the pass hangs', () => seen.held === 1);
    list = ['main'];
    await until('the lane is closed', () => closed(w, 'x') === 1);
    expect(linesOf('worker.error', null, 'x').some((l) => l.includes('"step":"close"'))).toBe(true);
    expect(await buildIn('x', w)).toBeNull();
    expect([live('x'), await connections('x')]).toEqual([0, 0]);
    pass.open();
    await until('the pass goes on', () => seen.held === 0);
    await refreshed();
    expect([seen.held, begun('x'), await connections('x')]).toEqual([0, 1, 0]);
  });

  it('lane-closes: an id removed while its lane is being opened is closed as soon as it is open', async () => {
    const w = await start();
    const opening = gate();
    seen.gates.set('x', opening);
    list = ['main', 'x'];
    await until('x is being opened', () => begun('x') === 1);
    list = ['main'];
    await refreshed();
    opening.open();
    await until('x was opened', () => seen.peak.get('x') === 1);
    await until('x is closed', () => live('x') === 0);
    await refreshed();
    expect(begun('x')).toBe(1);
    expect(await connections('x')).toBe(0);
    // It never served the database: no heartbeat says a worker was there.
    expect(await buildIn('x', w)).toBeUndefined();
    expect(opened(w, 'x')).toBe(0);
  });

  it('lane-others-go-on: the other lane runs a job while one hangs opening and while one closes', async () => {
    const opening = gate();
    seen.gates.set('x', opening);
    list = [];
    const w = await start();
    await enqueue(inMain, 'others-opening');
    list = ['x', 'main'];
    await until('main runs its job', () => ended.includes('others-opening'));
    expect(ran('others-opening')).toEqual([names.main]);
    expect([begun('x'), live('x')]).toEqual([1, 0]);

    await enqueue(inX, 'others-held', true);
    opening.open();
    await until('the job of x runs', () => ran('others-held').length === 1);
    list = ['main'];
    await until('x closes', async () => (await buildIn('x', w)) === null);
    await enqueue(inMain, 'others-closing');
    await until('main runs its job', () => ended.includes('others-closing'));
    expect([closed(w, 'x'), live('x'), closed(w, 'main')]).toEqual([0, 1, 0]);
    expect(ran('others-closing')).toEqual([names.main]);
    holds.get('others-held')?.open();
    await until('x is closed', () => closed(w, 'x') === 1);
  });

  it('lane-back: removed and added again while closing, it has one lane afterwards, never two', async () => {
    list = ['main', 'x'];
    await enqueue(inX, 'back-held', true);
    const w = await start();
    await until('the job runs', () => ran('back-held').length === 1);
    list = ['main'];
    await until('x closes', async () => (await buildIn('x', w)) === null);
    // Back, gone and back again, all while the first lane still has its job.
    for (const next of [['main', 'x'], ['main'], ['main', 'x']]) {
      list = next;
      await refreshed();
    }
    expect([begun('x'), live('x')]).toEqual([1, 1]);
    // The closing lane dispatches no more: this one waits for the new lane.
    await enqueue(inX, 'back-after');
    holds.get('back-held')?.open();
    await until('x is open again', () => opened(w, 'x') === 2);
    await until('the new lane runs a job', () => ended.includes('back-after'));
    expect(ran('back-after')).toEqual([names.x]);
    expect(ended.filter((t) => t === 'back-held')).toHaveLength(1);
    expect([begun('x'), live('x'), seen.peak.get('x'), closed(w, 'x')]).toEqual([2, 1, 1, 1]);
    expect(await buildIn('x', w)).toBe(BUILD);
  });

  it('lane-list-fails: a rejecting list keeps every lane and logs step databases', async () => {
    let broken = true;
    const databases = async () => {
      asked++;
      if (broken) throw Object.assign(new Error('no list'), { code: 'LISTFAIL' });
      return list;
    };
    const failures = () => lines.filter((l) => l.startsWith('worker.error '));
    // Also at the start: the worker runs without a lane and asks again.
    list = ['main', 'x'];
    const w = await start({ databases });
    expect(begun('main')).toBe(0);
    broken = false;
    await until('both are open', () => opened(w, 'main') === 1 && opened(w, 'x') === 1);

    broken = true;
    lines.length = 0;
    await refreshed(3);
    expect(failures().length).toBeGreaterThanOrEqual(2);
    expect(JSON.parse(String(failures()[0]).slice('worker.error '.length))).toEqual({
      step: 'databases',
      code: 'LISTFAIL',
      message: 'no list',
    });
    expect([live('main'), live('x'), begun('main'), begun('x')]).toEqual([1, 1, 1, 1]);
    broken = false;
    list = ['main'];
    await until('the next list counts again', () => closed(w, 'x') === 1);
  });

  it('lane-list-fails: a look at the list never overlaps another', async () => {
    let under = 0;
    let most = 0;
    const slow = gate();
    const w = await start({
      databases: async () => {
        most = Math.max(most, ++under);
        if (++asked === 2) await slow.opened;
        under--;
        return list;
      },
    });
    await until('the second look hangs', () => asked === 2);
    await sleep(REFRESH_MS * 5);
    expect([asked, most]).toEqual([2, 1]);
    slow.open();
    await refreshed();
    expect(most).toBe(1);
    expect(closed(w, 'main')).toBe(0);
  });

  it('lane-open-fails: a database that cannot be opened is tried again, and dropped when it leaves the list', async () => {
    // `y` names a database that does not exist, `z` has no variable at all.
    const missing = new URL(String(urls[dispatchKey('X')]));
    missing.pathname = `/${PREFIX}missing`;
    vi.stubEnv(dispatchKey('Y'), missing.toString());
    try {
      list = ['y', 'z', 'main'];
      const w = await start();
      // The start tried each once and waited for no more.
      expect([opened(w, 'main'), begun('y') >= 1, begun('z') >= 1]).toEqual([1, true, true]);
      await until('both are tried again', () => failedOpens('y') >= 3 && failedOpens('z') >= 3);
      expect(lines.join('\n')).not.toContain('postgres://');

      list = ['y', 'main'];
      await refreshed();
      const tries = begun('z');
      await sleep(REOPEN_MS * 5);
      expect(begun('z')).toBe(tries);
      // The other one is repaired: its next try opens it.
      vi.stubEnv(dispatchKey('Y'), urls[dispatchKey('X')]);
      await until('y is open', () => opened(w, 'y') === 1);
      expect([seen.peak.get('main'), seen.peak.get('y'), live('z')]).toEqual([1, 1, 0]);
    } finally {
      await Promise.all(workers.map((w) => w.stop()));
      vi.stubEnv(dispatchKey('Y'), undefined);
    }
  });

  it('lane-stop: stop() during an open waits for it and leaves nothing running; one that hangs does not hold it', async () => {
    const opening = gate();
    seen.gates.set('x', opening);
    const w = await start();
    list = ['main', 'x'];
    await until('x is being opened', () => begun('x') === 1);
    const stopping = w.stop();
    expect(w.stop()).toBe(stopping);
    opening.open();
    await stopping;
    expect([live('main'), live('x'), seen.peak.get('x')]).toEqual([0, 0, 1]);
    expect(await buildIn('x', w)).toBeUndefined();
    expect(lines.filter((l) => l.startsWith('worker.error'))).toEqual([]);

    const hanging = gate();
    seen.gates.set('x', hanging);
    list = ['main'];
    const w2 = await start({ stopGraceMs: 1_000 });
    list = ['main', 'x'];
    await until('x is being opened again', () => begun('x') === 2);
    await w2.stop();
    expect(linesOf('worker.error', null, 'x').some((l) => l.includes('"step":"close"'))).toBe(true);
    // It opens after all: it is closed at once, and takes no job.
    hanging.open();
    await until('it was opened', () => seen.peak.get('x') === 1 && live('x') === 0);
    await until('no connection is left', async () => (await connections('x')) === 0);
    expect(opened(w2, 'x')).toBe(0);
  });

  it('lane-stop: stop() during a close and during a refresh resolves and leaves nothing running', async () => {
    list = ['main', 'x'];
    const answer = gate();
    let hang = false;
    const ref = await enqueue(inX, 'stop-held', true);
    const w = await start({
      databases: async () => {
        asked++;
        const now = list;
        if (hang) await answer.opened;
        return now;
      },
    });
    await until('the job runs', () => ran('stop-held').length === 1);
    list = ['main'];
    await until('x closes', async () => (await buildIn('x', w)) === null);
    // The list that brings x back is under way when the worker is stopped.
    hang = true;
    list = ['main', 'x'];
    await refreshed(1);
    const stopping = w.stop();
    holds.get('stop-held')?.open();
    await stopping;
    await w.stop();
    expect([live('main'), live('x')]).toEqual([0, 0]);
    expect(await queueJobs('x', ref)).toEqual([{ state: 'completed', retry_count: 0 }]);
    answer.open();
    const looks = asked;
    await sleep(REFRESH_MS * 5);
    expect([asked, begun('main'), begun('x')]).toEqual([looks, 1, 1]);
    expect([await connections('main'), await connections('x')]).toEqual([0, 0]);
    expect(lines.filter((l) => l.startsWith('worker.stopped '))).toHaveLength(1);
  });

  it('lane-fixed: databaseIds is never refreshed; databaseIds with databases throws', async () => {
    const w = await start({ databaseIds: ['main'] });
    const listed = seen.listed;
    await sleep(REFRESH_MS * 5);
    expect(seen.listed).toBe(listed);
    expect([asked, live('main'), begun('x'), closed(w, 'main')]).toEqual([0, 1, 0, 0]);
    await expect(start({ databaseIds: ['main'], databases: async () => ['main'] })).rejects.toThrow(
      TypeError,
    );
    expect(begun('main')).toBe(1);
  });

  it("lane-interval: the product's interval is 60,000 ms", async () => {
    expect(jobs.DATABASES_EVERY_MS).toBe(60_000);
    const timers = vi.spyOn(globalThis, 'setTimeout');
    await start({ refreshMs: undefined });
    expect(timers.mock.calls.map(([, ms]) => ms)).toContain(60_000);
    expect(asked).toBe(1);
  });
});
