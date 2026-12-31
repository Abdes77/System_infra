// TS6CS09b: who else leaves a sleeping database alone. The drain pass, which also puts an idle one
// to sleep, a worker that starts, and the staff worker beside the client's. The platform and the two
// tenant databases are this file's own (fixtures/registry-databases.ts); every URL of `y` leads
// through a server that counts what goes to it (`counter`).
//
// As in sleep.test.ts no case waits for minutes: passes and workers take their clock from the file,
// and `pass` moves it together with the times that stand in `y`.
import type { OutboxEvent } from '@erp/db';
import type { Queue } from '@erp/db/queue';
import type { TestTenant } from '@erp/db/testing';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DrainOptions, SleepNote, WorkerHandle } from '../src/index.ts';
import {
  type Counter,
  createRegistryDatabases,
  type RegistryDatabases,
  Y,
} from './fixtures/registry-databases.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const seen = vi.hoisted(() => ({
  /** The looks at the list of databases so far, by role: `admin` is the staff worker's. */
  looks: { client: 0, admin: 0 } as Record<string, number>,
  /** What happens before the next look but one, the second of a pass that asks for its next work. */
  beforeSecond: null as (() => Promise<unknown>) | null,
  untilSecond: 0,
  /** The cursors the platform refuses to read. */
  refuse: null as RegExp | null,
  /** The loops of a queue's jobs that have not begun yet, and how long they wait for a first job. */
  begin: new Map<string, Set<() => void>>(),
  beginMs: 200,
  /** Whether both databases have their queues. */
  ensured: false,
}));

vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    async listDatabases(...args: Parameters<typeof real.listDatabases>) {
      const role = args[0]?.role ?? 'client';
      seen.looks[role] = (seen.looks[role] ?? 0) + 1;
      if (seen.beforeSecond && --seen.untilSecond === 0) await seen.beforeSecond();
      return real.listDatabases(...args);
    },
    platformApi(...args: Parameters<typeof real.platformApi>) {
      const api = real.platformApi(...args);
      return {
        ...api,
        async job_cursor_get(name: string) {
          if (seen.refuse?.test(name)) throw new Error('refused by the test');
          return api.job_cursor_get(name);
        },
      };
    },
  };
});

vi.mock('@erp/db/queue', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db/queue')>();
  return {
    ...real,
    async openQueue(...args: Parameters<typeof real.openQueue>) {
      const queue = await real.openQueue(...args);
      // As in sleep.test.ts the loop of a queue begins with its first job, whoever sends it, so
      // that no case waits a polling interval.
      const waiting = (name: string) => {
        const key = `${queue.databaseId} ${name}`;
        const all = seen.begin.get(key) ?? new Set();
        seen.begin.set(key, all);
        return all;
      };
      let open = true;
      /** The waits for a first job: none of them outlives its queue. */
      const timers = new Set<NodeJS.Timeout>();
      return {
        ...queue,
        // The queues stand since `beforeAll`: making sure of them is most of the time of a pass.
        ensureQueues: seen.ensured ? async () => [] : queue.ensureQueues,
        async send(...sent: Parameters<typeof queue.send>) {
          const job = await queue.send(...sent);
          for (const begin of waiting(sent[0])) begin();
          return job;
        },
        async work(...work: Parameters<typeof queue.work>) {
          const all = waiting(work[0]);
          const begin = () => {
            if (all.delete(begin) && open) void queue.work(...work);
          };
          all.add(begin);
          timers.add(setTimeout(begin, seen.beginMs));
          return {} as never;
        },
        async close(...how: Parameters<typeof queue.close>) {
          open = false;
          for (const timer of timers) clearTimeout(timer);
          await queue.close(...how);
        },
      };
    },
  };
});

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
type Kind = 'worker' | 'staff';

let at: RegistryDatabases;
let toY: Counter;
let jobs: typeof import('../src/index.ts');
let db: typeof import('@erp/db');
let testing: typeof import('@erp/db/testing');
let registry: typeof import('../../db/src/registry.ts');
let touch: typeof import('../../db/src/touch.ts');
let newId: typeof import('@erp/db/id').newId;
let inY: TestTenant;
/** A queue of the test's own on `y`, which no counter sees. */
let queueY: Queue;

let clock = 0;
const runs: string[] = [];
const lines: { text: string; looks: Record<string, number> }[] = [];
const workers: { kind: Kind; handle: WorkerHandle }[] = [];

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function until(what: string, probe: () => boolean | Promise<boolean>): Promise<void> {
  const end = performance.now() + 4_000;
  while (!(await probe())) {
    if (performance.now() > end) {
      throw new Error(`${what}: not in time\n${lines.map((l) => l.text).join('\n')}`);
    }
    await sleep(5);
  }
}

async function start(kind: Kind): Promise<WorkerHandle> {
  const staff = kind === 'staff';
  const handle = await jobs.startWorker({
    role: staff ? 'admin' : 'client',
    kind,
    queues: [staff ? 'staff' : 'interactive'],
    dispatch: !staff,
    build: null,
    superviseIntervalSeconds: 1,
    stopGraceMs: 1_000,
    refreshMs: 200,
    reopenMs: 40,
    touchPollMs: 20,
    dispatchEveryMs: 50,
    scheduleEveryMs: 50,
    scheduleNames: [],
    now: () => clock,
  });
  workers.push({ kind, handle });
  return handle;
}
const startBoth = async () => {
  await Promise.all([start('worker'), start('staff')]);
  await until('both have opened y', () => opened('worker') === 1 && opened('staff') === 1);
};

/** What the cron route passes for `y`, at the time of the file. */
const passOptions = (): DrainOptions => ({
  budgetMs: 10_000,
  role: 'client',
  kind: 'worker',
  queues: ['interactive'],
  dispatch: true,
  databaseIds: [Y],
  scheduleNames: [],
  superviseIntervalSeconds: 1,
  now: new Date(clock),
});
/** One such pass. */
const drain = (options: Partial<DrainOptions> = {}) =>
  jobs.drainOnce({ ...passOptions(), ...options });
const staffDrain = () =>
  drain({ role: 'admin', kind: 'staff', queues: ['staff'], dispatch: false });

const textsOf = (event: string, has: string) =>
  lines.filter((l) => l.text.startsWith(`${event} `) && l.text.includes(has));
const lanes = (event: string, kind: Kind) =>
  workers
    .filter((w) => w.kind === kind)
    .flatMap(({ handle }) => textsOf(event, `"id":"${handle.id}","databaseId":"${Y}"`)).length;
const opened = (kind: Kind) => lanes('worker.database_opened', kind);
const closed = (kind: Kind) => lanes('worker.database_closed', kind);
const sleepLines = (event: 'db.sleep' | 'db.wake', kind: Kind) =>
  textsOf(event, `"databaseId":"${Y}"`).filter(
    (l) => l.text.includes('"kind":"staff"') === (kind === 'staff'),
  );
const slept = (kind: Kind = 'worker') => sleepLines('db.sleep', kind).length;
const reasons = (kind: Kind = 'worker') =>
  sleepLines('db.wake', kind).map((l) => JSON.parse(l.text.slice('db.wake '.length)).reason);
/** The lane of the only worker of the kind has closed for its `times`-th sleep. */
const asleep = (kind: Kind, times = 1) =>
  until(`the ${kind} lane sleeps`, () => slept(kind) === times && closed(kind) === times);

/** Every running worker has looked at the touches since. */
async function looked(): Promise<void> {
  const from = { ...seen.looks };
  const roles = workers.map((w) => (w.kind === 'staff' ? 'admin' : 'client'));
  const again = (role: string) => (seen.looks[role] ?? 0) >= (from[role] ?? 0) + 3;
  await until('the workers looked', () => roles.every(again));
}

/** Lets `ms` pass for passes, workers and touches, and for the work that waits in `y`. */
async function pass(ms: number): Promise<void> {
  if (opened('worker') > closed('worker')) {
    await until('y is quiet', async () => {
      const [row] = await at.inY<{ busy: boolean }>(
        `select exists (select from jobs.due where run_at <= now())
             or exists (select from pgboss.job
                         where state = 'active' or (state = 'created' and start_after <= now()))
             as busy`,
      );
      return row?.busy === false;
    });
  }
  const by = `make_interval(secs => ${ms / 1000})`;
  await at.inY(
    `update jobs.due set run_at = run_at - ${by};
     update jobs.schedules set next_run_at = next_run_at - ${by};
     update pgboss.job set start_after = start_after - ${by} where state in ('created', 'retry')`,
  );
  clock += ms;
}

/** A change of the tenant with these events, as the API or the staff app commits it. */
const commit = (events: OutboxEvent[], role: 'client' | 'admin' = 'client'): Promise<void> =>
  db.commitChange(db.getTenantDb(inY.tenantId, role), {
    actor: { userId: null, staffId: newId(), requestId: newId() },
    action: 'sleeptest.queue',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => {},
    audit: () => ({}),
    events: () => events,
  });
const write = (tag: string, opts: { runAt?: Date } = {}): Promise<void> =>
  commit([jobs.jobEvent('sleeptest.run', { tag }, opts)]);
/** The event of a staff job, which only staff code may write. */
const staffEvent = (runAt?: Date): OutboxEvent => ({
  topic: 'job.staff.sleeptest.run',
  payload: {},
  availableAt: runAt,
});
/** A write without a touch, as one whose touch another one already spoke for. */
const writeQuietly = (tag: string): Promise<void> => db.withoutTouch(Y, () => write(tag));
/** Queues a staff job in `minutes`; its event would say more, but it needs none. */
const staffJob = (job: string, minutes: number) =>
  queueY.send(
    'staff',
    { v: 1, job, tenantId: inY.tenantId, ref: null, n: 0 },
    { startAfter: new Date(Date.now() + minutes * MINUTE) },
  );

const ran = (tag: string) => runs.filter((r) => r === tag).length;
const setCursor = (name: string, value: unknown) =>
  db.platformApi().job_cursor_set(name, JSON.stringify(value));
const setSwitch = (all: 'on' | 'off', off: string[] = []) => setCursor('jobs.sleep', { all, off });
const cursorOf = (name: string) => db.platformApi().job_cursor_get(name);
const noteOf = (kind: Kind = 'worker') => jobs.readSleepNote(kind, Y);
const onPlatform = (sql: string) =>
  testing.withConn('migrator', 'platform', (c) => c.query<Record<string, unknown>>(sql));
const touchedAt = async () => {
  await touch.touchesEnded();
  const [row] = await onPlatform(
    `select touched_at::text as t from platform.databases where id = '${Y}'`,
  );
  return String(row?.t);
};
/** The same as a note holds it. */
const touchMs = async () => {
  const listed = await db.listDatabases({ maxAgeMs: 0 });
  return listed.find((d) => d.id === Y)?.touchedAt?.getTime() ?? null;
};
/** The next touch has landed: resolves to how often the worker of the kind had looked by then. */
async function touchedSince(before: string, kind: Kind): Promise<number> {
  await until('a touch', async () => (await touchedAt()) !== before);
  return seen.looks[kind === 'staff' ? 'admin' : 'client'] ?? 0;
}
/** How many looks later the last sleep of the kind ended. */
const looksUntilWake = (kind: Kind, from: number) =>
  (sleepLines('db.wake', kind).at(-1)?.looks[kind === 'staff' ? 'admin' : 'client'] ?? Infinity) -
  from;

beforeAll(async () => {
  at = await createRegistryDatabases('erp_ts6c_others_');
  toY = await at.counter();
  testing = await import('@erp/db/testing');
  db = await import('@erp/db');
  registry = await import('../../db/src/registry.ts');
  touch = await import('../../db/src/touch.ts');
  newId = (await import('@erp/db/id')).newId;
  jobs = await import('../src/index.ts');
  await onPlatform(`insert into platform.plans (key, name) values ('sleeptest', 'sleeptest')`);
  await onPlatform(`insert into platform.features (key) values ('core') on conflict do nothing`);
  await onPlatform(`insert into platform.plan_features values ('sleeptest', 'core')`);
  await at.register(Y, { kind: 'dedicated' });
  inY = await testing.createTestTenant({ planKey: 'sleeptest', database: Y });
  const { openQueue } = await import('@erp/db/queue');
  const queueMain = await openQueue({ databaseId: 'main' });
  await queueMain.ensureQueues();
  await queueMain.close({ timeoutMs: 1_000 });
  queueY = await openQueue({ databaseId: Y });
  await queueY.ensureQueues();
  seen.ensured = true;
  // From here on everything else goes through the counter.
  await at.register(Y, { kind: 'dedicated', through: toY });

  const run = jobs.defineJob({
    name: 'sleeptest.run',
    queue: 'interactive',
    feature: 'core',
    async handler(ctx) {
      const { tag } = (ctx.event?.payload ?? {}) as { tag?: string };
      runs.push(tag ?? 'scheduled');
    },
  });
  jobs.defineSchedule({ name: 'sleeptest.waits', job: run, everySeconds: 600, mayWait: true });
  jobs.defineSchedule({ name: 'sleeptest.soon', job: run, everySeconds: 600 });
  for (const [name, queue] of [
    ['sleeptest.writes', 'interactive'],
    ['staff.sleeptest.writes', 'staff'],
  ] as const) {
    jobs.defineJob({
      name,
      queue,
      feature: 'core',
      handler: async (ctx) => {
        await ctx.commit({
          actor: ctx.actor,
          action: 'sleeptest.wrote',
          object: { kind: 'test', id: newId() },
          authorize: async () => {},
          validate: async () => {},
          apply: async () => {},
          audit: () => ({}),
          events: () => [jobs.jobEvent('sleeptest.run', { tag: `by ${name}` })],
        });
        runs.push(name);
      },
    });
  }
  jobs.defineJob({
    name: 'staff.sleeptest.run',
    queue: 'staff',
    feature: 'core',
    handler: async () => void runs.push('staff'),
  });
  jobs.defineJob({
    name: 'staff.sleeptest.rebuilds',
    queue: 'staff',
    feature: 'core',
    handler: async (ctx) => {
      await jobs.rebuildPointers({ tenantId: ctx.tenantId, role: 'client' });
    },
  });
  jobs.defineJob({
    name: 'staff.sleeptest.fails',
    queue: 'staff',
    feature: 'core',
    handler: async () => {
      throw new Error('it fails');
    },
  });
}, 60_000);

beforeEach(async () => {
  clock = Date.now();
  touch.setTouchClock(() => clock);
  registry.resetRegistryCaches();
  runs.length = 0;
  lines.length = 0;
  const keep = (...args: unknown[]) => {
    lines.push({ text: args.map(String).join(' '), looks: { ...seen.looks } });
  };
  for (const method of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation(keep);
  }
  await setSwitch('on');
});

afterEach(async () => {
  await Promise.all(workers.splice(0).map((w) => w.handle.stop()));
  Object.assign(seen, { refuse: null, beforeSecond: null, beginMs: 200 });
  seen.begin.clear();
  // One still on its way would land in the next case.
  await touch.touchesEnded();
  touch.resetTouches();
  await at.inY(
    `delete from jobs.due; delete from jobs.schedules; delete from jobs.failures;
     delete from jobs.workers; delete from pgboss.job`,
  );
  await onPlatform(`delete from platform.job_cursors where name like 'jobs.s%'`);
  vi.restoreAllMocks();
  expect(lines.map((l) => l.text).join('\n')).not.toMatch(/postgres(ql)?:\/\//);
});

afterAll(async () => {
  touch.setTouchClock();
  await queueY?.close({ timeoutMs: 1_000 });
  await at?.drop();
}, 30_000);

describe('the drain pass', () => {
  /** Passes until the database sleeps by them: eleven minutes after one that found something. */
  async function idle(): Promise<void> {
    const from = slept();
    for (const minutes of [1, 5, 5]) {
      expect(slept()).toBe(from);
      await pass(minutes * MINUTE);
      await drain();
    }
    expect(slept()).toBe(from + 1);
  }

  it('sleep-drain: ten passes a minute apart find nothing, the next puts it to sleep, and no later one opens a connection', async () => {
    const idleSince = clock;
    for (let i = 0; i < 10; i++) {
      expect(await drain()).toMatchObject({ ran: true, jobs: 0 });
      // What the passes remember is no note to anybody else.
      expect([slept(), await noteOf()]).toEqual([0, null]);
      await pass(MINUTE);
    }
    expect(await drain()).toMatchObject({ ran: true });
    const note = await noteOf();
    expect(note).toEqual({
      worker: expect.any(String),
      since: clock,
      until: clock + 60 * MINUTE,
      touchedAt: await touchMs(),
      reason: 'check',
      idleSince,
      openFailures: 0,
    } satisfies SleepNote);
    expect(lines.filter((l) => l.text.startsWith('db.')).map((l) => l.text)).toEqual([
      `db.sleep {"databaseId":"${Y}","until":"${new Date(clock + 60 * MINUTE).toISOString()}","reason":"check"}`,
    ]);

    const before = { opened: toY.opened(), bytes: toY.bytes() };
    for (const minutes of [1, 58]) {
      await pass(minutes * MINUTE);
      expect(await drain()).toMatchObject({ ran: false });
    }
    expect(await drain({ workerIds: [String(note?.worker)] })).toMatchObject({ ran: false });
    expect({ opened: toY.opened(), bytes: toY.bytes() }).toEqual(before);
    // The staff pass goes by a note of its own.
    expect(await staffDrain()).toMatchObject({ ran: true });
    // The seam of the tests: a note of a process that is not named does not count.
    expect(await drain({ workerIds: [] })).toMatchObject({ ran: true });
  });

  it('sleep-drain-due: it opens at the due time, after a touch and when switched off, and runs what is there', async () => {
    const scheduled = { scheduleNames: ['sleeptest.waits'] };
    await write('later', { runAt: new Date(Date.now() + 40 * MINUTE) });
    // One that lands after the first pass is news to the second: awake again, the schedule too.
    await touch.touchesEnded();
    await drain(scheduled);
    // The schedule that may wait ran once after the opening; ten minutes later it does not.
    expect(ran('scheduled')).toBe(1);
    for (const minutes of [1, 5, 5]) {
      await pass(minutes * MINUTE);
      await drain(scheduled);
    }
    expect([slept(), ran('scheduled')]).toEqual([1, 1]);
    const { until: due = 0, reason } = (await noteOf()) ?? {};
    expect(reason).toBe('due');
    expect(due - clock).toBeGreaterThan(28 * MINUTE);
    expect(due - clock).toBeLessThanOrEqual(29 * MINUTE);
    await pass(due - clock - 1);
    expect(await drain(scheduled)).toMatchObject({ ran: false });
    await pass(1);
    expect(await drain(scheduled)).toMatchObject({ ran: true });
    expect([ran('later'), ran('scheduled'), reasons()]).toEqual([1, 2, ['due']]);

    await idle();
    await write('touched');
    await touch.touchesEnded();
    await drain();
    expect([ran('touched'), reasons()]).toEqual([1, ['due', 'touched']]);
    // While it stays awake the schedule runs again after a new touch, not after its ten minutes.
    await drain(scheduled);
    for (const _ of [1, 2]) {
      await pass(6 * MINUTE);
      await drain(scheduled);
    }
    expect([ran('scheduled'), slept()]).toEqual([3, 2]);
    await db.touchDatabase(Y);
    await drain(scheduled);
    expect(ran('scheduled')).toBe(4);

    await idle();
    await setSwitch('on', [Y]);
    await writeQuietly('off');
    await drain();
    expect([ran('off'), reasons()]).toEqual([1, ['due', 'touched', 'off']]);
    // Its note is gone, and with sleeping off nothing is written any more.
    expect(await cursorOf(jobs.sleepCursor('worker', Y))).toBe('');
    await setSwitch('off');
    await drain();
    expect(await cursorOf(jobs.sleepCursor('worker', Y))).toBe('');
  });

  // The cron route runs two passes of the client side, each over a part of its queues (T09ES01b).
  it.each([
    { waits: 'webhooks', served: ['interactive', 'automation', 'bulk', 'pdf'] },
    { waits: 'automation', served: ['webhooks'] },
  ] as const)(
    'sleep-drain-queues: a job that waits in $waits keeps the database awake, also for a pass over $served',
    async ({ waits, served }) => {
      await queueY.send(
        waits,
        { v: 1, job: 'sleeptest.run', tenantId: inY.tenantId, ref: null, n: 0 },
        { startAfter: new Date(Date.now() + 13 * MINUTE) },
      );
      const queues = { queues: served };
      for (const minutes of [0, 1, 5, 5]) {
        await pass(minutes * MINUTE);
        expect(await drain(queues)).toMatchObject({ ran: true, jobs: 0 });
      }
      expect([slept(), await noteOf()]).toEqual([0, null]);
      // Without that job the same pass puts it to sleep, once it asks again.
      await at.inY('delete from pgboss.job');
      await pass(3 * MINUTE);
      await drain(queues);
      expect(slept()).toBe(1);
    },
  );

  // Both passes of one call of the route, one after the other, each over its part of the queues.
  it('sleep-drain-pair: the two passes of a minute keep one watch: the second knows what the first claimed, and its sleep keeps the first away', async () => {
    const scheduled = { scheduleNames: ['sleeptest.waits'] };
    const first = { ...scheduled, queues: ['interactive', 'automation', 'bulk', 'pdf'] } as const;
    const second = { ...scheduled, queues: ['webhooks'] } as const;
    // The schedule that may wait runs once after the opening, in the pass that serves its queue.
    expect(await drain(first)).toMatchObject({ ran: true, jobs: 1 });
    expect(await drain(second)).toMatchObject({ ran: true, jobs: 0 });
    for (const minutes of [1, 5]) {
      await pass(minutes * MINUTE);
      expect(await drain(first)).toMatchObject({ ran: true, jobs: 0 });
      expect(await drain(second)).toMatchObject({ ran: true, jobs: 0 });
    }
    expect(slept()).toBe(0);
    // Eleven minutes on the schedule is due by the database, and the pass over `webhooks` comes
    // first. It does not claim what the other pass claimed, so no job waits and it may sleep.
    await pass(5 * MINUTE);
    expect(await drain(second)).toMatchObject({ ran: true, jobs: 0 });
    const [waiting] = await at.inY<{ n: number }>(
      `select count(*)::int as n from pgboss.job where state in ('created', 'retry', 'active')`,
    );
    expect([ran('scheduled'), waiting?.n, slept()]).toEqual([1, 0, 1]);
    // The other pass reads that note and leaves the database alone, without a connection.
    const before = { opened: toY.opened(), bytes: toY.bytes() };
    expect(await drain(first)).toMatchObject({ ran: false });
    expect({ opened: toY.opened(), bytes: toY.bytes() }).toEqual(before);
  });

  it('a schedule that may wait is not claimed again by the next pass, by the clock of the product too', async () => {
    // Without the seam `now` a claim is later than the start of its pass.
    const { now: _, ...real } = { ...passOptions(), scheduleNames: ['sleeptest.waits'] };
    await jobs.drainOnce(real);
    expect(ran('scheduled')).toBe(1);
    // Due by the database, minutes after the claim.
    await pass(11 * MINUTE);
    await jobs.drainOnce(real);
    expect(ran('scheduled')).toBe(1);
  });

  it('what a pass cannot read means awake, and then it writes nothing; one that serves a part writes nothing either', async () => {
    const note: SleepNote = {
      worker: 'gone',
      since: clock,
      until: clock + 30 * MINUTE,
      touchedAt: await touchMs(),
      reason: 'due',
      idleSince: clock - 10 * MINUTE,
      openFailures: 0,
    };
    await jobs.writeSleepNote('worker', Y, note);
    // The note of a worker that died counts.
    expect(await drain()).toMatchObject({ ran: false });
    for (const refuse of [/^jobs\.sleep$/, /^jobs\.sleep:/]) {
      seen.refuse = refuse;
      expect(await drain()).toMatchObject({ ran: true });
      expect(textsOf('drain.error', '"step":"sleep"')).toHaveLength(1);
      lines.length = 0;
      seen.refuse = null;
      expect(await noteOf()).toEqual(note);
    }
    await onPlatform(`delete from platform.job_cursors where name like 'jobs.sleep:%'`);
    const part = { tenantIds: [inY.tenantId], scheduleNames: [] };
    await drain(part);
    expect(await cursorOf(jobs.sleepCursor('worker', Y))).toBeNull();
    await drain({ ...part, serves: true });
    expect(await cursorOf(jobs.sleepCursor('worker', Y))).toContain('"seenAt"');
  });

  it('a touch or a worker that comes during the pass keeps it awake, and passes far apart say nothing about the time between', async () => {
    const during = async (what: () => Promise<unknown>) => {
      Object.assign(seen, { beforeSecond: what, untilSecond: 2 });
      await drain();
      expect(seen.untilSecond).toBe(0);
      seen.beforeSecond = null;
      expect([slept(), await noteOf()]).toEqual([0, null]);
    };
    await drain();
    await pass(11 * MINUTE);
    await drain();
    expect(slept()).toBe(0);
    await pass(5 * MINUTE);
    await drain();
    await pass(5 * MINUTE);
    await during(() => db.touchDatabase(Y));
    // That was activity: another ten minutes, from the first pass after it that finds nothing.
    for (const _ of [1, 2]) {
      await pass(5 * MINUTE);
      await drain();
    }
    expect(slept()).toBe(0);
    await pass(5 * MINUTE);
    const beat = { id: newId(), kind: 'worker', queues: ['interactive'], build: null } as const;
    await during(() => queueY.beat(beat, { at: new Date(clock) }));
    await pass(MINUTE);
    await drain();
    expect(slept()).toBe(1);
  });

  it('the jobs of the client pass touch nothing, those of the staff pass do, and so does its last failure', async () => {
    await commit([jobs.jobEvent('sleeptest.writes', {})]);
    const first = await touchedAt();
    await pass(2 * MINUTE);
    await drain();
    expect([ran('sleeptest.writes'), await touchedAt()]).toEqual([1, first]);

    await staffJob('staff.sleeptest.writes', 0);
    await staffDrain();
    const second = await touchedAt();
    expect(ran('staff.sleeptest.writes')).toBe(1);
    expect(second).not.toBe(first);

    await staffJob('staff.sleeptest.fails', 0);
    await staffDrain();
    // It will be tried again: nobody has to know.
    expect(await touchedAt()).toBe(second);
    await at.inY(`update pgboss.job set start_after = now(), retry_limit = retry_count`);
    await at.inY(`update pgboss.job set retry_limit = 1 where state = 'retry'`);
    await staffDrain();
    await touchedSince(second, 'worker');
  });
});

describe('a worker that starts', () => {
  it('sleep-start: it leaves a sleeping database closed, names it as served, takes over the watch and wakes it', async () => {
    const w1 = await start('worker');
    await until('y is open', () => opened('worker') === 1);
    await write('later', { runAt: new Date(Date.now() + 40 * MINUTE) });
    await touch.touchesEnded();
    await looked();
    await pass(10 * MINUTE);
    await asleep('worker');
    await w1.stop();
    const before = { opened: toY.opened(), slept: slept() };
    const note = await noteOf();
    expect(note?.worker).toBe(w1.id);

    const w2 = await start('worker');
    await looked();
    expect([opened('worker'), slept()]).toEqual([1, before.slept + 1]);
    expect(await noteOf()).toEqual({ ...note, worker: w2.id });
    const serves = jobs.parseServesNote(await cursorOf('jobs.serves:worker'));
    expect(serves).toMatchObject({ worker: w2.id, serves: ['main', Y] });
    expect(toY.opened()).toBe(before.opened);
    await pass((note?.until ?? 0) - clock);
    await until('the pointer ran', () => ran('later') === 1);
    expect(reasons()).toEqual(['due']);
    await until('the note is cleared', async () => (await noteOf()) === null);
    await w2.stop();
  });

  it('sleep-start: a note that is over, and what drain passes remembered, are cleared once it has opened the database', async () => {
    await drain();
    expect(await cursorOf(jobs.sleepCursor('worker', Y))).toContain('"seenAt"');
    const cleared = async () => (await cursorOf(jobs.sleepCursor('worker', Y))) === '';
    const w1 = await start('worker');
    await until('it is cleared', cleared);
    await pass(10 * MINUTE);
    await asleep('worker');
    await w1.stop();
    // Touched while no worker ran.
    await write('meanwhile');
    await touch.touchesEnded();
    await start('worker');
    await until('it ran', () => ran('meanwhile') === 1);
    await until('it is cleared', cleared);
    expect(reasons()).toEqual([]);
  });
});

describe('the staff worker beside the client worker', () => {
  it('the staff side is asked for its own queue only: a schedule that is due soon keeps the client awake, not the staff lane', async () => {
    const { askNextWork } = await import('../src/lane.ts');
    const schedules = { scheduleNames: ['sleeptest.soon'] };
    await jobs.syncSchedules(queueY, schedules);
    await at.inY(`update jobs.schedules set next_run_at = now() + interval '2 minutes'`);
    const asked = async (kind: Kind) => {
      const queues = [kind === 'staff' ? ('staff' as const) : ('interactive' as const)];
      return (await askNextWork(queueY, { kind, queues, schedules }, clock)).decision;
    };
    expect(await asked('worker')).toMatchObject({ sleep: false });
    expect(await asked('staff')).toMatchObject({ sleep: true, reason: 'check' });
  });

  it('sleep-staff: each lane sleeps by itself, and a staff pointer the client lane dispatches runs in the sleeping one within one poll', async () => {
    await startBoth();
    await pass(9 * MINUTE);
    await writeQuietly('client');
    await until('it ran', () => ran('client') === 1);
    await pass(MINUTE);
    await asleep('staff');
    await looked();
    expect([slept('worker'), await noteOf()]).toEqual([0, null]);
    const staff = workers.find((w) => w.kind === 'staff');
    expect(await noteOf('staff')).toMatchObject({ worker: staff?.handle.id, reason: 'check' });

    const before = await touchedAt();
    await db.withoutTouch(Y, () => commit([staffEvent()], 'admin'));
    const looks = await touchedSince(before, 'staff');
    await until('the staff job ran', () => ran('staff') === 1);
    expect(reasons('staff')).toEqual(['touched']);
    expect(looksUntilWake('staff', looks)).toBeLessThanOrEqual(1);
    expect([opened('worker'), closed('worker')]).toEqual([1, 0]);

    // The job is told of before its end is written, and that sends a touch of its own.
    await until(
      'the end of the job is written',
      async () => (await at.inY(`select 1 from pgboss.job where state = 'active'`)).length === 0,
    );
    await touch.touchesEnded();
    await looked();
    await pass(10 * MINUTE);
    await asleep('worker');
    await asleep('staff', 2);
  });

  it('sleep-staff-writes: what a staff job commits, and the pointers one writes for the client role, are dispatched within one poll', async () => {
    await startBoth();
    const jobsOfStaff = {
      'staff.sleeptest.writes': 'by staff.sleeptest.writes',
      'staff.sleeptest.rebuilds': 'lost',
    };
    let times = 0;
    for (const [job, tag] of Object.entries(jobsOfStaff)) {
      times++;
      await touch.touchesEnded();
      await looked();
      await staffJob(job, 30);
      await pass(10 * MINUTE);
      await asleep('worker', times);
      await asleep('staff', times);
      // Only its own queue wakes the staff lane, and nothing the client lane.
      expect([(await noteOf())?.reason, (await noteOf('staff'))?.reason]).toEqual(['check', 'due']);
      if (tag === 'lost') {
        await writeQuietly(tag);
        await at.inY('delete from jobs.due');
      }
      const before = await touchedAt();
      await pass(20 * MINUTE);
      const looks = await touchedSince(before, 'worker');
      await until('it was dispatched', () => ran(tag) === 1);
      expect(looksUntilWake('worker', looks)).toBeLessThanOrEqual(1);
    }
    expect(reasons()).toEqual(['touched', 'touched']);
    expect(reasons('staff')).toEqual(['due', 'due']);
  });

  it('sleep-staff-dead: the last failure of a staff job is recorded within one poll', async () => {
    await startBoth();
    await staffJob('staff.sleeptest.fails', 30);
    await at.inY(`update pgboss.job set retry_limit = 0 where state = 'created'`);
    await pass(10 * MINUTE);
    await asleep('worker');
    await asleep('staff');
    const before = await touchedAt();
    await pass(20 * MINUTE);
    const looks = await touchedSince(before, 'worker');
    await until('it is recorded', async () => {
      const rows = await at.inY<{ job: string }>('select job from jobs.failures');
      return rows.length === 1 && rows[0]?.job === 'staff.sleeptest.fails';
    });
    expect([reasons(), reasons('staff')]).toEqual([['touched'], ['due']]);
    expect(looksUntilWake('worker', looks)).toBeLessThanOrEqual(1);
  });

  it('sleep-late-write-staff: a touch 30 s before the question starts the ten minutes again, so a staff pointer without a touch 20 s after it still finds the lane', async () => {
    // The loops begin with the job itself, however long the lane has been open.
    seen.beginMs = 4_000;
    await startBoth();
    await pass(10 * MINUTE - 30 * SECOND);
    await looked();
    await db.touchDatabase(Y, { role: 'admin' });
    await pass(30 * SECOND);
    await looked();
    await pass(20 * SECOND);
    const last = await touchedAt();
    // Not due yet, so nobody dispatches it: whatever touched now would be the write itself.
    await commit([staffEvent(new Date(Date.now() + MINUTE))], 'admin');
    expect(await touchedAt()).toBe(last);
    await pass(MINUTE);
    await until('it ran', () => ran('staff') === 1);
    expect([opened('staff'), closed('staff'), slept('staff')]).toEqual([1, 0, 0]);
  });
});
