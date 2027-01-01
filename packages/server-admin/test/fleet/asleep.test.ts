// TS6CS10: the staff side follows the registry and leaves a sleeping database alone. The rows of
// `platform.databases` are the file's own (ids `ts6c10_<suffix>_*`, taking no tenant, removed at
// the end), their credentials sealed under a key only this file has, so that no other process can
// serve them. The queues are held in memory: what is asked of them, and whether they are opened at
// all, is what the cases look at. Every case restricts the rules to its own ids.
import { randomBytes } from 'node:crypto';
import { credentialAad, SealError, sealSecret, UnknownDatabaseError } from '@erp/db';
import { newId } from '@erp/db/id';
import type { FailureRow, ListFailuresOptions, Queue } from '@erp/db/queue';
import { QueueFiguresMissingError } from '@erp/db/queue-figures';
import { closeConnections, withConn } from '@erp/db/testing';
import { type SleepNote, servesCursor, sleepCursor, writeSleepNote } from '@erp/jobs';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { resetRegistryCaches } from '../../../db/src/registry.ts';
import { loadRoleKeys } from '../../../db/src/seal.ts';
import {
  DATABASE_WAIT_MS,
  JOBS_FAILING_RULE,
  WORKER_DOWN_RULE,
} from '../../src/fleet/alert-rules.ts';
import { setJobsQueueOpener } from '../../src/procedures/jobs.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  await closeConnections();
  vi.resetModules();
});

// The notes of the workers stand in cursors that every test file with a worker writes, so this file
// reads its own in their place (`notes`), by the names the workers write them under.
const served = vi.hoisted(() => ({ read: (_: string): string => '' }));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    platformApi: (...args: Parameters<typeof real.platformApi>) => {
      const api = real.platformApi(...args);
      return {
        ...api,
        job_cursor_get: async (name: string) =>
          name.startsWith('jobs.serves:') ? served.read(name) : api.job_cursor_get(name),
      };
    },
  };
});

const MINUTE = 60_000;
const RING = `k1:${randomBytes(32).toString('base64')}`;
/** The ring of the sealed `dispatch` credentials (TS6BS14d). */
const QUEUE_RING = `k1:${randomBytes(32).toString('base64')}`;
const PREFIX = `ts6c10_${newId().replaceAll('-', '').slice(-10)}`;
const id = (name: string) => `${PREFIX}_${name}`;
/** Sleeping by the note of each test. */
const SLEEPER = id('sleeper');
const SHARED = id('shared');
const OTHER = id('other');
/** Served, but no queue of it can be opened. */
const DEAF = id('deaf');
/** In the registry, and its sealed credential opens for no worker. */
const KEYLESS = id('keyless');
const BUSY = id('busy');
/** A shared one that North America serves. */
const NORTH = id('north');
const MINE = [SLEEPER, SHARED, OTHER, DEAF, KEYLESS, BUSY, NORTH];
const DEDICATED = [SLEEPER, BUSY];

interface Fake {
  /** When its `worker` was last seen. */
  seen: number;
  /** When a drain pass last stood in there; never unless set. */
  drained?: number;
  open: number;
  rows: FailureRow[];
  /** A use of the queue waits for this. */
  held: Promise<void> | null;
  /** It was opened, and its database has not answered since, or refuses with this code. */
  gone?: boolean | string | Error;
}
const fakes = new Map<string, Fake>();
let opens: string[] = [];

function fakeQueue(databaseId: string, fake: Fake): Queue {
  const answers = () => {
    if (!fake.gone) return;
    if (fake.gone instanceof Error) throw fake.gone;
    const code = typeof fake.gone === 'string' ? fake.gone : 'ECONNRESET';
    throw Object.assign(new Error('no answer'), { code });
  };
  return {
    databaseId,
    schema: 'fake',
    async liveWorker(kind: string, seconds: number, { now }: { now: Date }) {
      await fake.held;
      const seen = kind === 'worker' ? fake.seen : kind === 'drain' ? (fake.drained ?? 0) : 0;
      return now.getTime() - seen <= seconds * 1000;
    },
    async stats() {
      answers();
      return {
        workers: [],
        queues: [{ name: 'bulk', queued: fake.open, active: 0, oldestQueuedSeconds: 0 }],
        due: { count: 0, oldestSeconds: 0 },
        openFailures: fake.open,
      };
    },
    failures: {
      async openCounts() {
        return { total: fake.open, byTenant: new Map() };
      },
      async get() {
        answers();
        return null;
      },
      async list({ cursor, limit = 50 }: ListFailuresOptions = {}) {
        answers();
        const from = Number(cursor ?? 0);
        const next = from + limit;
        return {
          rows: fake.rows.slice(from, next),
          nextCursor: next < fake.rows.length ? String(next) : null,
        };
      },
    },
  } as unknown as Queue;
}

const queueOf = async (databaseId: string): Promise<Queue> => {
  opens.push(databaseId);
  const fake = fakes.get(databaseId);
  if (!fake) throw Object.assign(new Error('no queue here'), { code: 'ECONNREFUSED' });
  return fakeQueue(databaseId, fake);
};

const failureRows = (databaseId: string, n: number): FailureRow[] =>
  Array.from({ length: n }, (_, i) => ({
    id: newId(),
    queue: 'bulk',
    job: `ts6c.${databaseId.split('_').at(-1)}`,
    tenantId: null,
    outboxId: null,
    attempts: 1,
    code: 'internal',
    message: 'it failed',
    failedAt: new Date(Date.UTC(2026, 0, 1) - i * 1000),
    state: 'open',
  })) as FailureRow[];

const platform = (sql: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(sql, params));

/** A note as the worker writes it: asleep for 20 more minutes unless said otherwise. */
const note = (over: Partial<SleepNote> = {}): SleepNote => {
  const until = over.until ?? Date.now() + 20 * MINUTE;
  return {
    worker: newId(),
    since: until - 50 * MINUTE,
    until,
    touchedAt: null,
    reason: 'check',
    idleSince: until - 60 * MINUTE,
    openFailures: 0,
    ...over,
  };
};
const sleep = async (over: Partial<SleepNote> = {}) => {
  await writeSleepNote('worker', SLEEPER, note(over));
  await writeSleepNote('staff', SLEEPER, note(over));
};
const touch = (at: Date | null) =>
  platform('update platform.databases set touched_at = $2 where id = $1', [SLEEPER, at]);

const down = (databaseId: string) => ({
  key: `worker_down:${databaseId}:worker`,
  subjectId: databaseId,
  params: { databaseId, kind: 'worker' },
});
const workerDown = (databaseIds: string[]) =>
  WORKER_DOWN_RULE.evaluate({ now: new Date(), databaseIds, queueOf });
const jobsFailing = (databaseIds: string[]) =>
  JOBS_FAILING_RULE.evaluate({ now: new Date(), databaseIds, queueOf });

/** What the cursors of the workers' notes hold, by `<kind>[.<region>]`; ages in milliseconds. */
type Notes = Record<string, { serves: string[]; age?: number }>;
let notes: Notes = {};
served.read = (name) => {
  const said = notes[name.slice('jobs.serves:'.length)];
  if (!said) return '';
  const at = new Date(Date.now() - (said.age ?? 0)).toISOString();
  return JSON.stringify({ at, worker: newId(), serves: said.serves });
};
/** `worker_down` for `databaseIds` while the workers' notes are `now`. */
async function evaluate(databaseIds: string[], now: Notes) {
  notes = now;
  try {
    return await workerDown(databaseIds);
  } finally {
    notes = {};
  }
}

const staff = staffApp();
let owner: StaffTestSession;
const call = async <T>(procedure: string, input: Record<string, unknown> = {}): Promise<T> => {
  const res = await staff.call(procedure, input, owner.cookie);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as T;
};

beforeAll(async () => {
  vi.stubEnv('DATABASE_SECRET_KEYS', RING);
  // The rows are sealed under the ring of the queue, which the staff process does not hold.
  vi.stubEnv('DATABASE_DISPATCH_SECRET_KEYS', undefined);
  const ring = loadRoleKeys('dispatch', { DATABASE_DISPATCH_SECRET_KEYS: QUEUE_RING });
  for (const databaseId of MINE) {
    await platform(
      `insert into platform.databases (id, region, kind, host, state, accepts_new, updated_at)
       values ($1, $3, $2, 'local', 'active', false, now() - interval '1 day')`,
      [
        databaseId,
        DEDICATED.includes(databaseId) ? 'dedicated' : 'shared',
        databaseId === NORTH ? 'na' : 'eu',
      ],
    );
    if (databaseId === KEYLESS) continue;
    const sealed = sealSecret(
      'postgres://nobody@127.0.0.1:1/none',
      credentialAad(databaseId, 'dispatch'),
      ring,
    );
    await platform(
      `insert into platform.database_credentials (database_id, role, sealed, key_id)
       values ($1, 'dispatch', $2, $3)`,
      [databaseId, sealed, ring[0]?.kid],
    );
  }
  owner = await signInStaff('owner');
}, 30_000);

afterEach(async () => {
  vi.useRealTimers();
  setJobsQueueOpener(null);
  fakes.clear();
  opens = [];
  await writeSleepNote('worker', SLEEPER, null);
  await writeSleepNote('staff', SLEEPER, null);
  await touch(null);
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await platform('delete from platform.database_credentials where database_id = any($1::text[])', [
    MINE,
  ]);
  await platform('delete from platform.databases where id = any($1::text[])', [MINE]);
  await platform('delete from platform.job_cursors where name = any($1::text[])', [
    [sleepCursor('worker', SLEEPER), sleepCursor('staff', SLEEPER)],
  ]);
});

const fake = (databaseId: string, over: Partial<Fake> = {}): Fake => {
  const made = { seen: Date.now(), open: 0, rows: [], held: null, ...over };
  fakes.set(databaseId, made);
  return made;
};
/** The procedures' queues are the fakes; `main` is one with nothing in it. */
const useFakes = () => {
  fake('main');
  setJobsQueueOpener(queueOf);
};
const hourAgo = () => Date.now() - 60 * MINUTE;

describe('the alert rules and a sleeping database', () => {
  it('asleep-not-down: a sleeping database with a worker seen an hour ago raises nothing; a shared one does', async () => {
    fake(SLEEPER, { seen: hourAgo() });
    fake(SHARED, { seen: hourAgo() });
    await sleep();
    expect(await workerDown([SLEEPER, SHARED])).toEqual([down(SHARED)]);
  });

  it('asleep-no-query: neither rule opens the queue of a sleeping database', async () => {
    fake(SLEEPER, { seen: hourAgo() });
    fake(SHARED);
    await sleep();
    await workerDown([SLEEPER, SHARED]);
    await jobsFailing([SLEEPER, SHARED]);
    expect(opens).toEqual([SHARED, SHARED]);
  });

  it('asleep-failures: 20 failures noted in a sleeping database open jobs_failing', async () => {
    await sleep({ openFailures: 19 });
    expect(await jobsFailing([SLEEPER])).toEqual([]);
    await sleep({ openFailures: 20 });
    expect(await jobsFailing([SLEEPER])).toEqual([
      { key: 'jobs_failing', subjectId: null, params: { open: 20 } },
    ]);
    expect(opens).toEqual([]);
  });

  it('asleep-touched-down: a note counts for 5 minutes past its end or a newer touch, no longer', async () => {
    fake(SLEEPER, { seen: hourAgo() });
    await sleep();
    await touch(new Date(Date.now() - 4 * MINUTE));
    expect(await workerDown([SLEEPER])).toEqual([]);
    await touch(new Date(Date.now() - 6 * MINUTE));
    expect(await workerDown([SLEEPER])).toEqual([down(SLEEPER)]);
    await touch(null);
    await sleep({ until: Date.now() - 4 * MINUTE });
    expect(await workerDown([SLEEPER])).toEqual([]);
    await sleep({ until: Date.now() - 6 * MINUTE });
    expect(await workerDown([SLEEPER])).toEqual([down(SLEEPER)]);
    // A note that ends later than a sleep can is no note.
    await sleep({ since: Date.now(), until: Date.now() + 120 * MINUTE });
    expect(await workerDown([SLEEPER])).toEqual([down(SLEEPER)]);
  });

  it('asleep-touched-down: a database that people keep writing to counts from its first touch', async () => {
    fake(SLEEPER, { seen: hourAgo() });
    const start = Date.now();
    await sleep();
    const at = (minutes: number) =>
      WORKER_DOWN_RULE.evaluate({
        now: new Date(start + minutes * MINUTE),
        databaseIds: [SLEEPER],
        queueOf,
      });
    for (const minutes of [0, 2, 4]) {
      await touch(new Date(start + minutes * MINUTE));
      expect(await at(minutes), `${minutes}`).toEqual([]);
    }
    await touch(new Date(start + 6 * MINUTE));
    expect(await at(6)).toEqual([down(SLEEPER)]);
    // A new sleep begins with a count of its own.
    await sleep({ until: start + 30 * MINUTE });
    expect(await at(6)).toEqual([]);
  });

  it('alert-no-credential: a database that a living worker leaves out is worker_down; its failures count', async () => {
    fake(KEYLESS, { seen: 0, open: 20 });
    // Nobody ever ran there and no worker says anything: not watched.
    expect(await evaluate([KEYLESS], {})).toEqual([]);
    expect(await evaluate([KEYLESS], { worker: { serves: [SHARED] } })).toEqual([down(KEYLESS)]);
    expect(await jobsFailing([KEYLESS])).toEqual([
      { key: 'jobs_failing', subjectId: null, params: { open: 20 } },
    ]);
  });

  it('not-served: the note alone proves nothing', async () => {
    const elsewhere = { worker: { serves: [SHARED] } };
    // An old and a new worker: the note is the other one's, the heartbeat tells.
    fake(KEYLESS, { seen: Date.now() - MINUTE });
    expect(await evaluate([KEYLESS], elsewhere)).toEqual([]);
    fake(KEYLESS, { seen: 0 });
    expect(await evaluate([KEYLESS], elsewhere)).toEqual([down(KEYLESS)]);
    // A note that names it, one of a worker that died, one of the future.
    expect(await evaluate([KEYLESS], { worker: { serves: [KEYLESS] } })).toEqual([]);
    for (const age of [31_000, -120_000]) {
      expect(await evaluate([KEYLESS], { worker: { serves: [], age } }), `${age}`).toEqual([]);
    }
    // The cron stands in there.
    fake(KEYLESS, { seen: 0, drained: Date.now() - 4 * MINUTE });
    expect(await evaluate([KEYLESS], elsewhere)).toEqual([]);
    fake(KEYLESS, { seen: 0, drained: Date.now() - 6 * MINUTE });
    expect(await evaluate([KEYLESS], elsewhere)).toEqual([down(KEYLESS)]);
  });

  it('not-served: a database just registered has 5 minutes, for the workers read their list each minute', async () => {
    fake(KEYLESS, { seen: 0 });
    const changed = (minutes: number) =>
      platform(
        `update platform.databases set updated_at = now() - make_interval(mins => $2) where id = $1`,
        [KEYLESS, minutes],
      );
    try {
      await changed(4);
      expect(await evaluate([KEYLESS], { worker: { serves: [] } })).toEqual([]);
      await changed(6);
      expect(await evaluate([KEYLESS], { worker: { serves: [] } })).toEqual([down(KEYLESS)]);
    } finally {
      await changed(1440);
    }
  });

  it('not-served: a database is judged by the worker of the region that serves it, for `staff` by the one there is', async () => {
    fake(NORTH, { seen: 0 });
    // The EU's worker does not name it, and need not; its own region says nothing, or serves it.
    expect(await evaluate([NORTH], { worker: { serves: [] } })).toEqual([]);
    const na = (serves: string[]) => ({ worker: { serves: [] }, 'worker.na': { serves } });
    expect(await evaluate([NORTH], na([NORTH]))).toEqual([]);
    expect(await evaluate([NORTH], na([]))).toEqual([down(NORTH)]);
    expect(await evaluate([NORTH], { staff: { serves: [] } })).toEqual([
      {
        key: `worker_down:${NORTH}:staff`,
        subjectId: NORTH,
        params: { databaseId: NORTH, kind: 'staff' },
      },
    ]);
    expect(await evaluate([NORTH], { staff: { serves: [NORTH] } })).toEqual([]);
    expect(servesCursor('worker', 'na')).toBe('jobs.serves:worker.na');
    expect(servesCursor('worker', 'eu')).toBe(servesCursor('worker'));
  });

  it('behind: a database without the functions opens nothing, ends nothing, and is no 0', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const behind = async (databaseId: string) => {
        if (databaseId === OTHER) throw new QueueFiguresMissingError(databaseId);
        return queueOf(databaseId);
      };
      fake(SHARED, { seen: hourAgo(), open: 19 });
      const notReached = vi.fn();
      const ctx = {
        now: new Date(),
        databaseIds: [OTHER, SHARED],
        workerIds: [],
        queueOf: behind,
        notReached,
      };
      expect(await WORKER_DOWN_RULE.evaluate(ctx)).toEqual([down(SHARED)]);
      expect(notReached.mock.calls).toEqual([[OTHER]]);
      await expect(JOBS_FAILING_RULE.evaluate(ctx)).rejects.toThrow('not every database');
      fake(SHARED, { open: 20 });
      expect(await JOBS_FAILING_RULE.evaluate(ctx)).toEqual([
        { key: 'jobs_failing', subjectId: null, params: { open: 20 } },
      ]);
      // The reader has named it once; the rules add no line of their own.
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it('alert-one-unreachable: one that cannot be opened is worker_down, and the next is still checked', async () => {
    fake(SHARED, { seen: hourAgo(), open: 20 });
    expect(await workerDown([DEAF, SHARED])).toEqual([down(DEAF), down(SHARED)]);
    expect(await jobsFailing([DEAF, SHARED])).toEqual([
      { key: 'jobs_failing', subjectId: null, params: { open: 20 } },
    ]);
  });

  it('one that never answers is worker_down after 5 s, and the others are asked meanwhile', async () => {
    fake(SHARED, { seen: hourAgo() });
    fake(OTHER, { held: new Promise(() => {}) });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      let bothOpened = () => {};
      const opened = new Promise<void>((done) => {
        bothOpened = done;
      });
      const asked = WORKER_DOWN_RULE.evaluate({
        now: new Date(),
        databaseIds: [OTHER, SHARED],
        queueOf: (databaseId) => {
          const queue = queueOf(databaseId);
          if (opens.length === 2) bothOpened();
          return queue;
        },
      });
      const settled = vi.fn();
      void asked.then(settled);
      // Both are opened while the first gives no answer, however long the reads before it take.
      await opened;
      await new Promise((done) => setImmediate(done));
      expect(opens).toEqual([OTHER, SHARED]);
      expect(DATABASE_WAIT_MS).toBe(5_000);
      await vi.advanceTimersByTimeAsync(DATABASE_WAIT_MS - 1);
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(await asked).toEqual([down(OTHER), down(SHARED)]);
    } finally {
      vi.useRealTimers();
    }
  });
});

interface Overview {
  queues: { name: string; queued: number }[];
  openFailures: number;
}
interface Page {
  rows: { id: string; job: string }[];
  nextCursor: string | null;
}

describe('the jobs procedures and the registry', () => {
  it('staff-registry: the overview adds up the databases of the registry, without one that cannot be opened', async () => {
    useFakes();
    fake(SHARED, { open: 3 });
    fake(OTHER, { open: 2 });
    const overview = await call<Overview>('jobs.overview');
    expect(overview.openFailures).toBe(5);
    expect(overview.queues).toMatchObject([{ name: 'bulk', queued: 5 }]);
    expect(opens).toContain(DEAF);
  });

  it('asleep-overview: the overview does not open a sleeping database, and adds its noted failures', async () => {
    useFakes();
    fake(SLEEPER, { open: 100 });
    fake(SHARED, { open: 3 });
    await sleep({ openFailures: 4 });
    expect((await call<Overview>('jobs.overview')).openFailures).toBe(7);
    expect(opens).not.toContain(SLEEPER);
    // A person asked for the failures themselves: that may wake it.
    await call<Page>('jobs.failures');
    expect(opens).toContain(SLEEPER);
  });

  it('staff-registry: a database that no longer answers is left out; when none answers it is an error', async () => {
    useFakes();
    fake(SHARED, { open: 3, rows: failureRows(SHARED, 3) });
    fake(OTHER, { open: 2, rows: failureRows(OTHER, 3) });
    const first = await call<Page>('jobs.failures', { limit: 2 });
    (fakes.get(OTHER) as Fake).gone = true;
    expect((await call<Overview>('jobs.overview')).openFailures).toBe(3);
    const page = await call<Page>('jobs.failures', { limit: 2, cursor: first.nextCursor });
    expect(page.rows.map((r) => r.job)).toEqual(['ts6c.shared', 'ts6c.shared']);
    // It keeps its position: once it answers again, the rest of its rows follow.
    (fakes.get(OTHER) as Fake).gone = false;
    const rest = await call<Page>('jobs.failures', { limit: 50, cursor: page.nextCursor });
    const jobs = [...first.rows, ...page.rows, ...rest.rows].map((r) => r.job).sort();
    expect(jobs).toEqual([...Array(3).fill('ts6c.other'), ...Array(3).fill('ts6c.shared')]);

    // A failure that was not found where one database gave no answer may be there.
    const discard = async () =>
      (await staff.call('jobs.discard', { id: newId() }, owner.cookie)).status;
    expect(await discard()).toBe(404);
    (fakes.get(OTHER) as Fake).gone = true;
    expect(await discard()).toBe(500);
    // One that staff have no connection to at all hides nothing they could have seen.
    for (const none of [new UnknownDatabaseError(OTHER), new SealError()]) {
      (fakes.get(OTHER) as Fake).gone = none;
      expect(await discard()).toBe(404);
    }

    setJobsQueueOpener(async () => {
      throw Object.assign(new Error('no queue here'), { code: 'ECONNREFUSED' });
    });
    for (const procedure of ['jobs.overview', 'jobs.failures']) {
      expect((await staff.call(procedure, {}, owner.cookie)).status, procedure).toBe(500);
    }
  });

  it('staff-paging: a plain cursor stays the position of main while main cannot be opened', async () => {
    fake(SHARED, { rows: failureRows(SHARED, 3) });
    setJobsQueueOpener(queueOf);
    const without = await call<Page>('jobs.failures', { limit: 50, cursor: '2' });
    expect(without.rows).toEqual([]);
    fake('main', { rows: failureRows(id('main'), 3) });
    setJobsQueueOpener(queueOf);
    const again = await call<Page>('jobs.failures', { limit: 50, cursor: without.nextCursor });
    expect(again.rows.map((r) => r.job)).toEqual(['ts6c.main']);
    // The only database that opens is not main: its page has a cursor that names it.
    fakes.delete('main');
    setJobsQueueOpener(queueOf);
    const first = await call<Page>('jobs.failures', { limit: 2 });
    fake('main', { rows: failureRows(id('main'), 3) });
    setJobsQueueOpener(queueOf);
    const next = await call<Page>('jobs.failures', { limit: 50, cursor: first.nextCursor });
    expect(next.rows.map((r) => r.job)).toEqual(['ts6c.shared']);
  });

  it('staff-paging: a database that leaves the list between two pages keeps its position', async () => {
    useFakes();
    fake(SHARED, { rows: failureRows(SHARED, 3) });
    fake(OTHER, { rows: failureRows(OTHER, 3) });
    const positions = (cursor: string | null) =>
      JSON.parse(Buffer.from(cursor as string, 'base64url').toString('utf8')).p;
    const first = await call<Page>('jobs.failures', { limit: 2 });
    const kept = positions(first.nextCursor)[OTHER];
    expect(kept).not.toBeUndefined();
    const state = (value: string) =>
      platform('update platform.databases set state = $2 where id = $1', [OTHER, value]);
    await state('retired');
    resetRegistryCaches();
    try {
      const second = await call<Page>('jobs.failures', { limit: 2, cursor: first.nextCursor });
      expect(second.rows.map((r) => r.job)).toEqual(['ts6c.shared', 'ts6c.shared']);
      expect(positions(second.nextCursor)[OTHER]).toBe(kept);
    } finally {
      await state('active');
      resetRegistryCaches();
    }
    const never = Buffer.from(JSON.stringify({ v: 1, p: { [id('never')]: null } })).toString(
      'base64url',
    );
    const refused = await staff.call('jobs.failures', { cursor: never }, owner.cookie);
    expect(refused.status).toBe(422);
    // A plain cursor, of a time when `main` was the whole list, is `main`'s position.
    (fakes.get('main') as Fake).rows = failureRows(id('main'), 3);
    const plain = await call<Page>('jobs.failures', { limit: 50, cursor: '2' });
    expect(plain.rows.filter((r) => r.job === 'ts6c.main')).toHaveLength(1);
  });

  it('a database that is not in service any more is not asked again, by the overview and by the rules', async () => {
    useFakes();
    fake(SHARED);
    fake(OTHER);
    const state = (value: string) =>
      platform('update platform.databases set state = $2 where id = $1', [OTHER, value]);
    try {
      await call('jobs.overview');
      expect(opens).toContain(OTHER);
      for (const gone of ['disabled', 'retired']) {
        await state(gone);
        resetRegistryCaches();
        opens = [];
        await call('jobs.overview');
        expect(opens).toContain(SHARED);
        expect(opens).not.toContain(OTHER);
      }
    } finally {
      await state('active');
      resetRegistryCaches();
    }
  });

  it('without a use nothing is asked: only a person or a tick reaches a database', async () => {
    useFakes();
    fake(BUSY);
    expect(opens).toEqual([]);
    await call('jobs.overview');
    // Once per look, and nothing after it.
    expect(opens.filter((o) => o === BUSY)).toEqual([BUSY]);
  });
});
