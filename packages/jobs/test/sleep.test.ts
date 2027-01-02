// TS6CS09a (KDB9): an idle dedicated database sleeps, and wakes in time. The platform and the two
// tenant databases are this file's own (fixtures/registry-databases.ts); every URL of `y` leads
// through a server that counts what goes to it (`counter`).
//
// No case waits for minutes. The worker takes its clock from the file (`clock`), and `pass` moves it
// together with the times that stand in `y`, whose own clock nobody can move. Cases about the rule
// alone take a queue that keeps schedules by that clock and does nothing else (`standIn`); the last
// ones run the product's intervals on a fake clock.
import type { OutboxEvent } from '@erp/db';
import type { Queue, QueueSchedule } from '@erp/db/queue';
import type { TestTenant } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SleepNote, StartWorkerOptions, WorkerHandle } from '../src/index.ts';
import {
  type Counter,
  createRegistryDatabases,
  type RegistryDatabases,
  Y,
} from './fixtures/registry-databases.ts';

const seen = vi.hoisted(() => ({
  /** The looks of the watch so far, when each began, and what the platform has not answered yet. */
  looks: 0,
  lookedAt: [] as number[],
  asking: 0,
  /** The databases asked for their next work, and what happens around the question. */
  asked: [] as string[],
  beforeAsk: null as (() => Promise<void>) | null,
  afterAsk: null as (() => Promise<void>) | null,
  /** What happens while a note about a sleeping database is written. */
  withNote: null as (() => Promise<void>) | null,
  /** So many clearings of a note the platform refuses from now on. */
  refuseClears: 0,
  /** When set, `openQueue` answers this queue instead of a real one. */
  queueOf: null as ((databaseId: string) => unknown) | null,
}));

vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const counted = async <T>(work: Promise<T>): Promise<T> => {
    seen.asking++;
    try {
      return await work;
    } finally {
      seen.asking--;
    }
  };
  return {
    ...real,
    listDatabases(...args: Parameters<typeof real.listDatabases>) {
      seen.looks++;
      seen.lookedAt.push(Date.now());
      return counted(real.listDatabases(...args));
    },
    platformApi(...args: Parameters<typeof real.platformApi>) {
      const api = real.platformApi(...args);
      return {
        ...api,
        job_cursor_get: (name: string) => counted(api.job_cursor_get(name)),
        async job_cursor_set(name: string, cursor: string) {
          if (name.startsWith('jobs.sleep:') && cursor === '' && seen.refuseClears > 0) {
            seen.refuseClears--;
            throw new Error('refused by the test');
          }
          await counted(api.job_cursor_set(name, cursor));
          if (name.startsWith('jobs.sleep:') && cursor !== '') await seen.withNote?.();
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
      const id = args[0]?.databaseId ?? 'main';
      if (seen.queueOf) return seen.queueOf(id) as Queue;
      const queue = await real.openQueue(...args);
      // The loops of a queue begin with its first job, or 200 ms later: a loop that looked just
      // before would let every case wait its polling interval, half a second or two.
      const begin = new Map<string, () => void>();
      let open = true;
      return {
        ...queue,
        async send(...sent: Parameters<typeof queue.send>) {
          const job = await queue.send(...sent);
          begin.get(sent[0])?.();
          return job;
        },
        async work(...work: Parameters<typeof queue.work>) {
          const first = new Promise<void>((resolve) => {
            begin.set(work[0], resolve);
            setTimeout(resolve, 200);
          });
          void first.then(() => (open ? queue.work(...work) : undefined));
          return {} as never;
        },
        async close(...how: Parameters<typeof queue.close>) {
          open = false;
          await queue.close(...how);
        },
        async nextWork(...asked: Parameters<typeof queue.nextWork>) {
          seen.asked.push(id);
          await seen.beforeAsk?.();
          const next = await queue.nextWork(...asked);
          await seen.afterAsk?.();
          return next;
        },
      };
    },
  };
});

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const POLL_MS = 20;

let at: RegistryDatabases;
let toY: Counter;
let jobs: typeof import('../src/index.ts');
let db: typeof import('@erp/db');
let testing: typeof import('@erp/db/testing');
let registry: typeof import('../../db/src/registry.ts');
let touch: typeof import('../../db/src/touch.ts');
let pools: typeof import('../../db/src/tenant-db.ts');
let server: typeof import('../../server/src/index.ts');
let newId: typeof import('@erp/db/id').newId;
let inY: TestTenant;

let clock = 0;
const runs: string[] = [];
const lines: { text: string; looks: number; at: number }[] = [];
const workers: WorkerHandle[] = [];
/** What the line of the report says, taken from the cases that measure it. */
const kdb9 = { queries: Number.NaN, wake: Number.NaN, lost: Number.NaN };

const realTimeout = globalThis.setTimeout;
const sleep = (ms: number) => new Promise<void>((resolve) => realTimeout(resolve, ms));

async function until(what: string, probe: () => boolean | Promise<boolean>): Promise<void> {
  const end = performance.now() + 4_000;
  while (!(await probe())) {
    if (performance.now() > end) {
      throw new Error(`${what}: not in time\n${lines.map((l) => l.text).join('\n')}`);
    }
    await sleep(5);
  }
}

const start = async (options: Partial<StartWorkerOptions> = {}): Promise<WorkerHandle> => {
  const worker = await jobs.startWorker({
    role: 'client',
    kind: 'worker',
    queues: ['interactive'],
    dispatch: true,
    build: null,
    superviseIntervalSeconds: 1,
    stopGraceMs: 1_000,
    refreshMs: 200,
    reopenMs: 40,
    touchPollMs: POLL_MS,
    dispatchEveryMs: 50,
    scheduleEveryMs: 50,
    scheduleNames: [],
    now: () => clock,
    ...options,
  });
  workers.push(worker);
  return worker;
};

/** `n` more looks of the watch have begun and the one before the last has ended. */
async function looked(n = 3): Promise<void> {
  const from = seen.looks;
  await until(`${n} looks`, () => seen.looks >= from + n);
}

/** Something is due in `y`, or a job waits to be run or runs there. */
async function busy(): Promise<boolean> {
  const [row] = await at.inY<{ busy: boolean }>(
    `select exists (select from jobs.due where run_at <= now())
         or exists (select from pgboss.job
                     where state = 'active' or (state = 'created' and start_after <= now()))
         as busy`,
  );
  return row?.busy !== false;
}
const quiet = () => until('y is quiet', async () => !(await busy()));

/**
 * `y` stayed quiet for 300 ms: what a job writes is settled by another job that is sent about
 * 100 ms later, and between the two `y` is quiet for a moment.
 */
async function settled(): Promise<void> {
  let since = performance.now();
  await until('what the jobs wrote is settled', async () => {
    if (await busy()) since = performance.now();
    return performance.now() - since >= 300;
  });
}

/** Once an open `y` is quiet, lets `ms` pass for the worker, for the touches of this process and for the work in `y`. */
async function pass(ms: number): Promise<void> {
  if (opened() > closed()) await quiet();
  const by = `make_interval(secs => ${ms / 1000})`;
  await at.inY(
    `update jobs.due set run_at = run_at - ${by};
     update jobs.schedules set next_run_at = next_run_at - ${by};
     update pgboss.job set start_after = start_after - ${by} where state in ('created', 'retry')`,
  );
  clock += ms;
}

/** A write of a member as the API commits it: these events, and a touch when one is due. */
const commit = (events: OutboxEvent[]): Promise<void> =>
  db.commitChange(db.getTenantDb(inY.tenantId), {
    actor: { userId: null, staffId: newId(), requestId: newId() },
    action: 'sleeptest.queue',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => {},
    audit: () => ({}),
    events: () => events,
  });
const write = (tags: readonly string[], opts: { runAt?: Date } = {}): Promise<void> =>
  commit(tags.map((tag) => jobs.jobEvent('sleeptest.run', { tag }, opts)));

const ran = (tag: string) => runs.filter((r) => r === tag).length;
const linesOf = (event: string, id = Y) =>
  lines.filter((l) => l.text.startsWith(`${event} `) && l.text.includes(`"databaseId":"${id}"`));
const opened = (id = Y) => linesOf('worker.database_opened', id).length;
const closed = (id = Y) => linesOf('worker.database_closed', id).length;
const slept = (id = Y) => linesOf('db.sleep', id).length;
const reasons = (id = Y) =>
  linesOf('db.wake', id).map((l) => JSON.parse(l.text.slice('db.wake '.length)).reason);
const errors = () => lines.filter((l) => / \{.*"(code|message)"/.test(l.text)).map((l) => l.text);

const setCursor = (name: string, value: unknown) =>
  db.platformApi().job_cursor_set(name, typeof value === 'string' ? value : JSON.stringify(value));
const setSwitch = (all: 'on' | 'off', off: string[] = []) => setCursor('jobs.sleep', { all, off });
const noteOf = (id = Y) => jobs.readSleepNote('worker', id);
const onPlatform = (sql: string) =>
  testing.withConn('migrator', 'platform', (c) => c.query<Record<string, unknown>>(sql));
const touchedAt = async () =>
  String(
    (await onPlatform(`select touched_at::text as t from platform.databases where id = '${Y}'`))[0]
      ?.t,
  );
/** Another process has written to the database: only its touch is seen here. */
const touchFromAfar = (id: string) =>
  onPlatform(`update platform.databases set touched_at = clock_timestamp() where id = '${id}'`);

/** The lane of `y` has closed for a sleep; the idle connections of its jobs have ended by then. */
async function asleep(times = 1): Promise<void> {
  await until(`y sleeps for the ${times}. time`, () => slept() === times && closed() === times);
  await pools.endTenantPools();
}

beforeAll(async () => {
  at = await createRegistryDatabases('erp_ts6c_sleep_');
  toY = await at.counter();
  testing = await import('@erp/db/testing');
  db = await import('@erp/db');
  registry = await import('../../db/src/registry.ts');
  touch = await import('../../db/src/touch.ts');
  pools = await import('../../db/src/tenant-db.ts');
  newId = (await import('@erp/db/id')).newId;
  jobs = await import('../src/index.ts');
  server = await import('../../server/src/index.ts');
  await testing.withConn('migrator', 'platform', async (c) => {
    await c.query(`insert into platform.plans (key, name) values ('sleeptest', 'sleeptest')`);
    await c.query(
      `insert into platform.features (key) select unnest($1::text[]) on conflict do nothing`,
      [['core', 'inbox.core', 'schedule.core', 'sites.core', 'sites.tracking']],
    );
    await c.query(
      `insert into platform.plan_features (plan_key, feature_key)
       select 'sleeptest', unnest($1::text[])`,
      [['core', 'inbox.core', 'schedule.core', 'sites.core', 'sites.tracking']],
    );
  });
  await at.register(Y, { kind: 'dedicated', through: toY });
  inY = await testing.createTestTenant({ planKey: 'sleeptest', database: Y });
  await futureHold();
  await touch.touchesEnded();
}, 60_000);

/** The jobs and schedules of this file; one case takes the product's instead. */
function registerOwn(): void {
  const run = jobs.defineJob({
    name: 'sleeptest.run',
    queue: 'interactive',
    feature: 'core',
    async handler(ctx) {
      const { tag } = (ctx.event?.payload ?? {}) as { tag?: string };
      runs.push(tag ?? 'scheduled');
    },
  });
  jobs.defineSchedule({ name: 'sleeptest.wakes', job: run, everySeconds: 2700 });
  jobs.defineSchedule({ name: 'sleeptest.waits', job: run, everySeconds: 600, mayWait: true });
}

beforeEach(async () => {
  clock = Date.now();
  touch.setTouchClock(() => clock);
  registry.resetRegistryCaches();
  (await import('../src/registry.ts')).clearRegistry();
  registerOwn();
  runs.length = 0;
  lines.length = 0;
  seen.looks = 0;
  seen.asked.length = 0;
  seen.lookedAt.length = 0;
  const keep = (...args: unknown[]) => {
    lines.push({ text: args.map(String).join(' '), looks: seen.looks, at: Date.now() });
  };
  for (const method of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation(keep);
  }
  await setSwitch('on');
});

afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(workers.splice(0).map((w) => w.stop()));
  Object.assign(seen, { queueOf: null, beforeAsk: null, afterAsk: null, withNote: null });
  seen.refuseClears = 0;
  await touch.touchesEnded();
  touch.resetTouches();
  await at.inY('delete from jobs.due; delete from jobs.schedules; delete from pgboss.job');
  await onPlatform(`delete from platform.job_cursors where name like 'jobs.s%'`);
  vi.restoreAllMocks();
  expect(lines.map((l) => l.text).join('\n')).not.toMatch(/postgres(ql)?:\/\//);
});

afterAll(async () => {
  touch.setTouchClock();
  console.info(
    `KDB9: queries while asleep ${kdb9.queries}; wake after touch ${kdb9.wake} s; pointers lost ${kdb9.lost}`,
  );
  await at?.drop();
}, 30_000);

describe('a real queue behind a server that counts', () => {
  it('kdb9-zero: after ten idle minutes and one last question no connection and no byte reach the database until the wake', async () => {
    const w = await start({ queues: ['interactive', 'automation', 'bulk', 'pdf', 'webhooks'] });
    await until('y is open', () => opened() === 1);
    await pass(10 * MINUTE - 1);
    await looked();
    expect([seen.asked, slept(), toY.live() > 0]).toEqual([[], 0, true]);
    const idleSince = clock - (10 * MINUTE - 1);
    await pass(1);
    await asleep();
    expect([seen.asked, toY.live()]).toEqual([[Y], 0]);

    const before = { bytes: toY.bytes(), opened: toY.opened() };
    expect(before.bytes).toBeGreaterThan(0);
    const note = await noteOf();
    expect(note).toEqual({
      worker: w.id,
      since: clock,
      until: clock + 60 * MINUTE,
      touchedAt: new Date(await touchedAt()).getTime(),
      reason: 'check',
      idleSince,
      openFailures: 0,
    } satisfies SleepNote);
    // Longer than every timer of pg-boss and of the lane but the heartbeat, then the whole hour.
    await sleep(1_100);
    clock += 60 * MINUTE - 1;
    await looked();
    expect(toY.live()).toBe(0);
    kdb9.queries = toY.opened() - before.opened;
    expect({ bytes: toY.bytes(), opened: toY.opened() }).toEqual(before);
    clock += 1;
    await until('it is open again', () => opened() === 2);
    expect(reasons()).toEqual(['check']);
    expect(toY.bytes()).toBeGreaterThan(before.bytes);
    await until('the note is cleared', async () => (await noteOf()) === null);
    expect(errors()).toEqual([]);
  });

  it('kdb9-due: a pointer due in 20 minutes and a schedule that wakes open it at that time, and the job runs', async () => {
    await write(['later'], { runAt: new Date(Date.now() + 20 * MINUTE) });
    await at.inY(
      `insert into jobs.schedules (name, job, every_seconds, next_run_at)
       values ('sleeptest.wakes', 'sleeptest.run', 2700, now() + interval '45 minutes')`,
    );
    // The write's touch, which nobody waits for, must not come between the first look and the ten minutes.
    await touch.touchesEnded();
    await start({ scheduleNames: ['sleeptest.wakes'] });
    await until('y is open', () => opened() === 1);
    await pass(10 * MINUTE);
    await asleep();
    const until1 = (await noteOf())?.until ?? 0;
    expect(until1 - clock).toBeGreaterThan(9 * MINUTE);
    expect(until1 - clock).toBeLessThanOrEqual(10 * MINUTE);
    await pass(until1 - clock - 1);
    await looked();
    expect([opened(), ran('later')]).toEqual([1, 0]);
    await pass(1);
    await until('the pointer ran', () => ran('later') === 1);
    expect(reasons()).toEqual(['due']);

    // The next is the schedule, 25 minutes from here.
    await pass(10 * MINUTE);
    await asleep(2);
    const until2 = (await noteOf())?.until ?? 0;
    expect(until2 - clock).toBeGreaterThan(14 * MINUTE);
    expect(until2 - clock).toBeLessThanOrEqual(15 * MINUTE);
    await pass(until2 - clock);
    await until('the schedule woke it', () => ran('scheduled') === 1);
    expect(reasons()).toEqual(['due', 'due']);
  });

  it('kdb9-touch: a write while it sleeps is served after at most one poll; what its own job writes then touches nothing', async () => {
    let wrote = false;
    jobs.defineJob({
      name: 'sleeptest.writes',
      queue: 'interactive',
      feature: 'core',
      async handler(ctx) {
        // Long enough for a touch to be sent again.
        clock += 2 * MINUTE;
        await ctx.commit({
          actor: ctx.actor,
          action: 'sleeptest.wrote',
          object: { kind: 'test', id: newId() },
          authorize: async () => {},
          validate: async () => {},
          apply: async () => {},
          audit: () => ({}),
          events: () => [jobs.jobEvent('sleeptest.run', { tag: 'of the job' })],
        });
        wrote = true;
      },
    });
    await start();
    await until('y is open', () => opened() === 1);
    await pass(10 * MINUTE);
    await asleep();
    expect(jobs.TOUCH_POLL_MS).toBe(10_000);

    const before = await touchedAt();
    await commit([jobs.jobEvent('sleeptest.writes', {})]);
    await touch.touchesEnded();
    const looks = seen.looks;
    const touched = await touchedAt();
    expect(touched).not.toBe(before);
    await until('the job ran', () => wrote);
    expect(reasons()).toEqual(['touched']);
    // The look under way may have read the list before the touch.
    expect((linesOf('db.wake')[0]?.looks ?? 0) - looks).toBeLessThanOrEqual(1);
    await touch.touchesEnded();
    expect(await touchedAt()).toBe(touched);
  });

  it('kdb9-none-lost: pointers written before, during and just after falling asleep, and 50 due while it sleeps, run exactly once', async () => {
    const many = Array.from({ length: 50 }, (_, i) => `many-${i}`);
    await start();
    await until('y is open', () => opened() === 1);
    // Before: committed when the question is on its way, with no touch at all.
    let once = true;
    seen.beforeAsk = async () => {
      if (once) await db.withoutTouch(Y, () => write(['before']));
      once = false;
    };
    await pass(10 * MINUTE);
    await until('it ran', () => ran('before') === 1);
    seen.beforeAsk = null;

    // Taken by the open lane while the note is written, again without a touch.
    let taken = true;
    seen.withNote = async () => {
      if (taken) await db.withoutTouch(Y, () => write(['taken']));
      if (taken) await until('it ran', () => ran('taken') === 1);
      taken = false;
    };
    await pass(10 * MINUTE);
    await until('the note is written, and cleared', async () => !taken && !(await noteOf()));
    expect(slept()).toBe(0);
    seen.withNote = null;

    // During: committed after the answer, before the lane is closed.
    await write(many, { runAt: new Date(Date.now() + 40 * MINUTE) });
    await touch.touchesEnded();
    await looked();
    let during = true;
    seen.afterAsk = async () => {
      if (during) await write(['during']);
      during = false;
    };
    await pass(10 * MINUTE);
    await until('it ran', () => ran('during') === 1);
    seen.afterAsk = null;
    await touch.touchesEnded();
    await looked();

    // Just after: the moment the line of the sleep is written, the lane still closes.
    const from = slept();
    await pass(10 * MINUTE);
    await until('it falls asleep', () => slept() === from + 1);
    await write(['after']);
    await until('it ran', () => ran('after') === 1);
    await touch.touchesEnded();
    await looked();

    // The fifty: due 10 minutes after it slept.
    await pass(10 * MINUTE);
    await until('it sleeps again', () => slept() === from + 2);
    expect(many.map(ran)).toEqual(many.map(() => 0));
    await pass(10 * MINUTE);
    await until('all ran', () => many.every((tag) => ran(tag) > 0));
    expect(reasons().slice(-2)).toEqual(['touched', 'due']);
    const all = ['before', 'taken', 'during', 'after', ...many];
    await quiet();
    expect(all.map(ran)).toEqual(all.map(() => 1));
    kdb9.lost = all.filter((tag) => ran(tag) !== 1).length;
  });

  it('sleep-late-write: a touch 30 s before the question starts the ten minutes again, so a write without a touch 20 s after it still finds the lane', async () => {
    await start();
    await until('y is open', () => opened() === 1);
    await pass(10 * MINUTE - 30 * SECOND);
    await looked();
    await db.touchDatabase(Y);
    await pass(30 * SECOND);
    await looked();
    await pass(20 * SECOND);
    const last = await touchedAt();
    await write(['late']);
    await touch.touchesEnded();
    // The write sent no touch of its own: the last one was 50 seconds ago.
    expect(await touchedAt()).toBe(last);
    await until('it ran', () => ran('late') === 1);
    expect([opened(), closed(), slept(), seen.asked]).toEqual([1, 0, 0, []]);
  });

  it('sleep-list-fails: while the platform refuses the list it still wakes at the due time, and does not fall asleep', async () => {
    await write(['due'], { runAt: new Date(Date.now() + 30 * MINUTE) });
    // Its touch, which nobody waits for, must not come between the first look and the ten minutes.
    await touch.touchesEnded();
    await start({ refreshMs: 30 });
    await until('y is open', () => opened() === 1);
    await looked();
    await pass(10 * MINUTE);
    await asleep();
    await at.withoutList(async () => {
      const failed = (step: string) =>
        lines.filter((l) => l.text.startsWith(`worker.error {"step":"${step}"`)).length;
      await until('both looks fail', () => failed('watch') > 1 && failed('databases') > 1);
      expect([opened(), slept(), reasons()]).toEqual([1, 1, []]);
      await pass(20 * MINUTE);
      await until('the pointer ran', () => ran('due') === 1);
      expect(reasons()).toEqual(['due']);
      await pass(11 * MINUTE);
      await looked();
      expect(slept()).toBe(1);
    });
    await asleep(2);
  });
});

describe("the product's schedules", () => {
  // A schedule's job sends jobs of its own to `bulk` (`formula.recalc`), after the loops of `bulk`
  // looked for the last time. The case would wait for their next look, 2 s in the product; how often
  // a loop looks is not what it tells.
  let bulk: number;
  beforeAll(async () => {
    const { QUEUE_SETTINGS } = await import('@erp/db/queue');
    bulk = QUEUE_SETTINGS.bulk.pollingSeconds;
    QUEUE_SETTINGS.bulk.pollingSeconds = 0.5;
  });
  afterAll(async () => {
    (await import('@erp/db/queue')).QUEUE_SETTINGS.bulk.pollingSeconds = bulk;
  });

  it('sleep-product-schedules: every schedule that may wait runs once after the opening, then nothing reaches the database', async () => {
    (await import('../src/registry.ts')).clearRegistry();
    server.registerServerJobs();
    await pageView();
    await start({
      queues: ['interactive', 'automation', 'bulk', 'pdf', 'webhooks'],
      scheduleNames: undefined,
    });
    const waits = jobs
      .registeredSchedules()
      .filter((s) => s.mayWait)
      .map((s) => s.job.name)
      .sort();
    // Two of the eight are of visits. `sites.visits` (TWS3S09) folds what was written to this very
    // database; `sites.visits-clean` (TWS3S11) deletes by age, and its times have room for a pass that
    // comes late.
    expect(waits).toHaveLength(8);
    const jobsIn = async (state: string) =>
      (
        await at.inY<{ job: string }>(`select data->>'job' as job from pgboss.job where ${state}`)
      ).map((row) => row.job);
    const done = () => jobsIn(`state = 'completed'`);
    await until('each ran', async () => {
      const names = await done();
      return waits.every((name) => names.includes(name));
    });
    // What the jobs wrote is settled first: each settling starts the ten minutes again.
    await settled();
    // Five minutes at a time, so that a schedule every 5 or 10 minutes would come round.
    for (let step = 0; step < 4 && slept() === 0; step++) {
      await pass(5 * MINUTE);
      await sleep(120);
    }
    await asleep();
    const after = await done();
    expect(waits.map((name) => after.filter((job) => job === name).length)).toEqual(
      waits.map(() => 1),
    );
    const holds = `select count(*) from tenant.schedule_holds where updated_at > created_at`;
    expect(at.psql(holds, at.names.y)).toBe('1');
    const bytes = toY.bytes();
    clock += 25 * MINUTE;
    await sleep(100);
    expect([toY.live(), toY.bytes(), opened()]).toEqual([0, bytes, 1]);
  });
});

/**
 * The CRM template published and bound in the tenant of `y`, with one booking a day ahead; all as
 * if done long ago: the fill of its record index is over, and none of its events is still due.
 */
async function futureHold(): Promise<void> {
  const support = await import('../../server/test/schedule/support.ts');
  const { commitVersion } = await import('../../config/src/server/index.ts');
  const { seedTemplate, templatesDir } = await import('../../../tools/seed/templates.mjs');
  const { publishedSchema } = await import('../../server/src/binding/by-keys.ts');
  const { bindSchedule } = await import('../../server/src/schedule/binding.ts');
  const { scheduleRecords } = await import('../../server/src/schedule/records.ts');
  const { fillTenantIndexOnce } = await import('../../server/src/jobs/records-index-fill.ts');
  const { actor, crm } = support;
  const { version } = await testing.withConn('admin', 'platform', (c) =>
    seedTemplate(c, actor, `${templatesDir}/crm`),
  );
  const own = db.getTenantDb(inY.tenantId);
  await commitVersion(own, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [{ templateId: crm.id, version }],
    doc: { schemaVersion: crm.doc.schemaVersion, objects: [] },
  });
  await bindSchedule(own, actor, await publishedSchema(inY.tenantId));
  const { store, bindings } = await scheduleRecords(inY.tenantId);
  const { typeId, fields } = bindings.schedule_booking;
  const [startsAt, endsAt] = [24 * 60, 24 * 60 + 30].map((m) =>
    new Date(Date.now() + m * MINUTE).toISOString(),
  ) as [string, string];
  const id = newId();
  await store.create(typeId, {
    id,
    values: {
      [fields.title]: 'Intro call',
      [fields.starts_at]: startsAt,
      [fields.ends_at]: endsAt,
      [fields.status]: 'confirmed',
    },
  });
  at.psql(
    `insert into tenant.schedule_holds
       (tenant_id, booking_id, type_id, starts_at, ends_at, state, source, created_at, updated_at)
     values ('${inY.tenantId}', '${id}', '${typeId}', '${startsAt}', '${endsAt}', 'confirmed',
             'manual', now() - interval '1 hour', now() - interval '1 hour')`,
    at.names.y,
  );
  await fillTenantIndexOnce(own, { now: () => new Date(Date.now() + 2 * MINUTE) });
  await at.inY('delete from jobs.due');
}

/**
 * A page view nobody made a visit of yet: `sites.visits` runs only for a tenant that has one
 * (`among`). Of a version the site does not have: it is dropped, and the job ran all the same.
 */
async function pageView(): Promise<void> {
  const [siteId, visitorId] = [newId(), newId()];
  at.psql(
    `insert into tenant.sites (tenant_id, id, name)
     values ('${inY.tenantId}', '${siteId}', 'Example Plumbing');
     insert into tenant.site_visitors
       (tenant_id, id, site_id, token_hash, basis, scripted, marketing)
     values ('${inY.tenantId}', '${visitorId}', '${siteId}', repeat('a', 64), 'yes', true, false);
     insert into tenant.site_beacons
       (tenant_id, id, site_id, visitor_id, version_id, page_key, events)
     values ('${inY.tenantId}', '${newId()}', '${siteId}', '${visitorId}', '${newId()}', 'home',
             '["view"]')`,
    at.names.y,
  );
}

/** The claims of the schedules of every stand-in, and how often one was asked for them. */
const claims: { id: string; name: string; at: number }[] = [];
const passes = new Map<string, number>();
/** What every stand-in answers for its next work. */
let nextWork: number | null = null;

/** A queue without work that keeps its schedules by the worker's clock, also when it is closed. */
function standIn(now: () => number): (id: string) => Partial<Queue> {
  const kept = new Map<string, Map<string, { due: number; every: number }>>();
  return (id) => {
    const schedules = kept.get(id) ?? new Map<string, { due: number; every: number }>();
    kept.set(id, schedules);
    return {
      databaseId: id,
      async ensureQueues() {
        return [];
      },
      async beat() {},
      async work() {
        return {} as never;
      },
      async fetch() {
        return [];
      },
      async claimDue() {
        return [];
      },
      async deleteDue() {
        return 0;
      },
      async syncSchedules(defs: readonly QueueSchedule[]) {
        for (const { name, everySeconds } of defs) {
          if (!schedules.has(name)) schedules.set(name, { due: now(), every: everySeconds * 1000 });
        }
      },
      async dueSchedules(names) {
        passes.set(id, (passes.get(id) ?? 0) + 1);
        return names.filter((name) => (schedules.get(name)?.due ?? Infinity) <= now());
      },
      async claimSchedules(names) {
        const due = names.filter((name) => (schedules.get(name)?.due ?? Infinity) <= now());
        for (const name of due) {
          const schedule = schedules.get(name);
          if (schedule) schedule.due = now() + schedule.every;
          claims.push({ id, name, at: now() });
        }
        return due.map((name) => ({ name, job: 'sleeptest.run', dueAt: new Date(now()) }));
      },
      async nextWork() {
        seen.asked.push(id);
        return nextWork;
      },
      failures: {
        deleteOlderThan: async () => 0,
        openCounts: async () => ({ total: 3, byTenant: new Map() }),
      } as unknown as Queue['failures'],
      async close() {},
    };
  };
}

describe('the rule on a queue without work', () => {
  const all = { scheduleNames: undefined, scheduleEveryMs: 5 };
  const waited = (id: string) =>
    claims.filter((c) => c.id === id && c.name === 'sleeptest.waits').map((c) => c.at);

  beforeEach(async () => {
    claims.length = 0;
    nextWork = null;
    seen.queueOf = standIn(() => clock);
    for (const id of ['d1', 'd2']) await at.register(id, { kind: 'dedicated' });
  });

  afterEach(async () => {
    await Promise.all(workers.map((w) => w.stop()));
    for (const id of ['d1', 'd2']) await at.forget(id);
  });

  /** Lets `n` minutes pass in steps; every open lane looks at its schedules after each. */
  const minutes = async (n: number, step = 5): Promise<void> => {
    for (let i = 0; i < n; i += step) {
      clock += step * MINUTE;
      const from = new Map(passes);
      // A look may have been under way, the claim of the last one may still come (it asks what is due
      // first), and one that sleeps looks at nothing.
      const had = (id: string) => (passes.get(id) ?? 0) >= (from.get(id) ?? 0) + 3;
      await until('the schedules were looked at', () =>
        ['d1', 'd2'].every((id) => had(id) || slept(id) > reasons(id).length),
      );
    }
  };

  const bothOpen = () => until('both are open', () => opened('d1') + opened('d2') === 2);

  it('sleep-off-all: without the cursor nothing sleeps and a schedule that may wait keeps its period; switched off, the sleeping ones open within one poll', async () => {
    await onPlatform(`delete from platform.job_cursors where name = 'jobs.sleep'`);
    const began = clock;
    await start(all);
    await bothOpen();
    // The tenants are read before the claim: the clock waits for the first one.
    await until('both claimed', () => waited('d1').length + waited('d2').length === 2);
    await minutes(70);
    const everyTen = Array.from({ length: 8 }, (_, i) => began + i * 10 * MINUTE);
    expect([waited('d1'), waited('d2')]).toEqual([everyTen, everyTen]);
    expect([slept('d1'), slept('d2'), seen.asked]).toEqual([0, 0, []]);

    await setSwitch('on');
    await until('both sleep', () => closed('d1') + closed('d2') === 2);
    await setSwitch('off');
    const looks = seen.looks;
    await until('both are open again', () => opened('d1') + opened('d2') === 4);
    for (const id of ['d1', 'd2']) {
      expect(reasons(id)).toEqual(['off']);
      expect((linesOf('db.wake', id)[0]?.looks ?? 0) - looks).toBeLessThanOrEqual(1);
    }
    claims.length = 0;
    await minutes(20);
    expect([waited('d1').length, slept('d1'), slept('d2')]).toEqual([2, 1, 1]);
  });

  it('sleep-off-one: the same for one id, while the other sleeps on', async () => {
    await setSwitch('on', ['D1']);
    await start(all);
    await bothOpen();
    await minutes(11, 1);
    await until('d2 sleeps', () => closed('d2') === 1);
    expect([slept('d1'), waited('d1').length, waited('d2').length]).toEqual([0, 2, 1]);
    await setSwitch('on', ['d2']);
    await until('they change places', () => opened('d2') === 2 && closed('d1') === 1);
    expect([reasons('d1'), reasons('d2')]).toEqual([[], ['off']]);
  });

  it('a schedule that may wait is claimed after an hour while the lane stays open, and again after a new touch', async () => {
    const began = clock;
    nextWork = 1;
    await start(all);
    await bothOpen();
    await looked();
    await minutes(65);
    await touchFromAfar('d1');
    await looked();
    await minutes(10);
    const after = (id: string) => waited(id).map((t) => (t - began) / MINUTE);
    expect([after('d1'), after('d2')]).toEqual([
      [0, 60, 70],
      [0, 60],
    ]);
    expect([slept('d1'), slept('d2')]).toEqual([0, 0]);
    // Kept awake by work that is near, it is asked at most once a step.
    expect(seen.asked.filter((id) => id === 'd1').length).toBeLessThanOrEqual(15);
  });

  it('sleep-shared: a shared database with the same silence stays open and is never asked', async () => {
    await at.register('d2', { kind: 'shared' });
    await start();
    await bothOpen();
    await looked();
    clock += 10 * MINUTE;
    await until('the dedicated one sleeps', () => closed('d1') === 1);
    clock += 50 * MINUTE;
    await looked();
    expect([closed('d2'), closed('main')]).toEqual([0, 0]);
    expect(seen.asked.sort()).toEqual(['d1', Y]);
  });

  it('sleep-log: one line for each sleep and each wake, with ids and reasons only', async () => {
    await at.register('d2', { state: 'disabled' });
    await start();
    await until('it is open', () => opened('d1') === 1);
    const sleeps: string[] = [];
    const wakes = {
      check: () => {
        clock += 60 * MINUTE;
      },
      touched: () => touchFromAfar('d1'),
      off: () => setSwitch('off'),
    };
    for (const [i, wake] of Object.values(wakes).entries()) {
      await looked();
      clock += 10 * MINUTE;
      sleeps.push(
        `db.sleep {"databaseId":"d1","until":"${new Date(clock + 60 * MINUTE).toISOString()}","reason":"check"}`,
      );
      await until('it sleeps', () => closed('d1') === i + 1);
      await wake();
      await until('it is open again', () => opened('d1') === i + 2);
    }
    expect(linesOf('db.sleep', 'd1').map((l) => l.text)).toEqual(sleeps);
    expect(linesOf('db.wake', 'd1').map((l) => l.text)).toEqual(
      Object.keys(wakes).map((reason) => `db.wake {"databaseId":"d1","reason":"${reason}"}`),
    );
  });

  it('a note whose clearing fails is cleared at a later look, and the database can sleep again', async () => {
    await start();
    await bothOpen();
    await looked();
    clock += 10 * MINUTE;
    await until('d1 sleeps', () => closed('d1') === 1);
    expect(await noteOf('d1')).not.toBeNull();
    seen.refuseClears = 2;
    await touchFromAfar('d1');
    await until('it is open again', () => opened('d1') === 2);
    await until('the note is cleared', async () => (await noteOf('d1')) === null);
    expect(seen.refuseClears).toBe(0);
    await looked();
    clock += 10 * MINUTE;
    await until('d1 sleeps again', () => closed('d1') === 2);
    expect(await noteOf('d1')).toMatchObject({ since: clock });
  });

  it('a sleeping database that leaves the registry stays closed; one whose worker serves a part gets no note', async () => {
    const part = { tenantIds: [inY.tenantId], scheduleNames: [] };
    await start(part);
    await bothOpen();
    await looked();
    clock += 10 * MINUTE;
    await until('both sleep', () => closed('d1') + closed('d2') === 2);
    expect([await noteOf('d1'), await noteOf('d2')]).toEqual([null, null]);
    await at.setState('d1', 'disabled');
    await looked();
    clock += 60 * MINUTE;
    await until('the other one wakes', () => opened('d2') === 2);
    await sleep(100);
    expect([opened('d1'), reasons('d1')]).toEqual([1, []]);

    await (workers.pop() as WorkerHandle).stop();
    const from = closed('d2');
    await start({ ...part, serves: true });
    await until('it is open', () => opened('d2') === 3);
    await looked();
    clock += 10 * MINUTE;
    await until('it sleeps', () => closed('d2') === from + 1);
    expect(await noteOf('d2')).toMatchObject({ worker: workers.at(-1)?.id, openFailures: 3 });
  });
});

describe('what stands on the platform', () => {
  const NOW = 1_800_000_000_000;
  const good: SleepNote = {
    worker: 'w',
    since: NOW - MINUTE,
    until: NOW + 10 * MINUTE,
    touchedAt: 5,
    reason: 'due',
    idleSince: NOW - 11 * MINUTE,
    openFailures: 0,
  };
  const answer = (note: SleepNote | null, over: object = {}) =>
    jobs.isAsleep(note, { kind: 'dedicated', touchedAt: 5, now: NOW, ...over });

  it('sleep-note-bad: only a good note of a dedicated database, untouched since and in its time, says asleep', () => {
    expect(answer(good)).toBe(true);
    for (const kind of ['shared', 'restore'] as const) expect(answer(good, { kind })).toBe(false);
    expect(answer(null)).toBe(false);
    // A start ahead of this clock: up to a minute is another machine's clock.
    const from = (since: number) => ({ ...good, since });
    expect([answer(from(NOW + MINUTE)), answer(from(NOW + MINUTE + 1))]).toEqual([true, false]);
    // An end no rule gives: more than an hour after its start, or from now.
    const hour = { ...good, since: NOW, until: NOW + 60 * MINUTE };
    expect(answer(hour)).toBe(true);
    expect(answer({ ...hour, since: NOW - 1 })).toBe(false);
    expect(answer({ ...hour, since: NOW + 1, until: NOW + 60 * MINUTE + 1 })).toBe(false);
    // Over, or touched since.
    expect(answer({ ...good, until: NOW })).toBe(false);
    for (const touchedAt of [4, 6, null]) expect(answer(good, { touchedAt })).toBe(false);
  });

  it('sleep-note-bad: a note that cannot be read is none, and a switch that cannot be read is off', async () => {
    await jobs.writeSleepNote('worker', 'n1', good);
    expect(await noteOf('n1')).toEqual(good);
    expect(await jobs.readSleepNote('staff', 'n1')).toBeNull();
    const { since: _, ...without } = good;
    const bad = [
      { ...good, until: 'soon' },
      { ...good, reason: 'off' },
      { ...good, touchedAt: 'x' },
    ];
    for (const note of ['', '{"worker":', 'null', '7', '[]', '{}', without, ...bad]) {
      await setCursor('jobs.sleep:worker:n1', note);
      expect(await noteOf('n1'), JSON.stringify(note)).toBeNull();
    }

    const y = { id: 'n1', kind: 'dedicated' } as const;
    await setSwitch('on', ['n2']);
    const on = await jobs.readSleepSwitch();
    expect(jobs.sleepAllowed(y, on)).toBe(true);
    expect(jobs.sleepAllowed({ ...y, id: 'n2' }, on)).toBe(false);
    expect(jobs.sleepAllowed({ ...y, kind: 'shared' }, on)).toBe(false);
    const wrong = [{ all: 'on' }, { all: 'on', off: 'n2' }, { all: 'on', off: [1] }, { off: [] }];
    for (const value of ['', 'on', '{"all":"on"', 'null', { all: true, off: [] }, ...wrong]) {
      await setCursor('jobs.sleep', value);
      const read = await jobs.readSleepSwitch();
      expect(jobs.sleepAllowed(y, read), JSON.stringify(value)).toBe(false);
    }
  });
});

describe("the product's intervals, on a fake clock", () => {
  it('kdb9-touch: the platform is read every 10,000 ms, a touch just after a read opens the lane 10 s later, and work that is due at its time', async () => {
    await at.register('d1', { kind: 'dedicated' });
    seen.queueOf = standIn(() => Date.now());
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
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
    try {
      const starting = start({
        serves: false,
        now: undefined,
        touchPollMs: undefined,
        scheduleEveryMs: undefined,
        refreshMs: undefined,
        reopenMs: undefined,
      });
      await starting;
      await run(5, () => opened('d1') === 1);
      // Its next work is no multiple of ten seconds away: it is not the next look that wakes it.
      nextWork = 304_000;
      expect(await run(700, () => closed('d1') === 1)).toBeLessThanOrEqual(620);
      await run(400, () => opened('d1') === 2);
      const [slumber, wake] = ['db.sleep', 'db.wake'].map((event) => linesOf(event, 'd1')[0]);
      const due = Date.parse(JSON.parse(slumber?.text.slice('db.sleep '.length) ?? '{}').until);
      expect((wake?.at ?? 0) - due).toBeGreaterThanOrEqual(0);
      expect((wake?.at ?? 0) - due).toBeLessThan(1_000);
      nextWork = null;
      await run(700, () => closed('d1') === 2);
      // The next read, then at once a touch: the longest anybody can wait.
      const looks = seen.looks;
      await run(20, () => seen.looks > looks);
      await until('the read has ended', () => seen.asking === 0);
      await touchFromAfar('d1');
      kdb9.wake = await run(20, () => opened('d1') === 3);
      expect(kdb9.wake).toBeLessThanOrEqual(10);
      expect(reasons('d1')).toEqual(['due', 'touched']);
      const gaps = seen.lookedAt.slice(1).map((t, i) => t - (seen.lookedAt[i] as number));
      expect(new Set(gaps)).toEqual(new Set([10_000]));
    } finally {
      vi.useRealTimers();
      await Promise.all(workers.map((w) => w.stop()));
      await at.forget('d1');
    }
  });
});
