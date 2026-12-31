// T02AS05: the queue client's SQL helpers on `jobs.workers`, `jobs.schedules` and `jobs.failures`,
// and `stats()` (docs/design/part-02.md sections 2.7, 2.9, 2.11 and 4). The tables are shared by
// parallel test files, so every row here carries ids, names and a tenant of its own, and the test
// looks at its own ids or compares numbers before and after.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Queue, QueueJobData } from '../src/queue.ts';
import { type ScratchQueue, scratchQueue, withConn } from '../src/testing.ts';

const RUN = randomUUID().slice(0, 8);
const HOUR = 3600_000;

let scratch: ScratchQueue;
let queue: Queue;
const workerIds: string[] = [];
const scheduleNames: string[] = [];
const failureIds: string[] = [];
const tenants: string[] = [];
const dueTenants: string[] = [];

const newWorkerId = () => {
  const id = randomUUID();
  workerIds.push(id);
  return id;
};
const newTenant = () => {
  const t = randomUUID();
  tenants.push(t);
  return t;
};
const scheduleName = (label: string) => {
  const n = `t05.${RUN}.${label}.${randomUUID().slice(0, 4)}`;
  scheduleNames.push(n);
  return n;
};
const failure = (tenantId: string | null, over: Record<string, unknown> = {}) => {
  const id = randomUUID();
  failureIds.push(id);
  return {
    id,
    queue: 'bulk',
    job: `t05.${RUN}`,
    tenantId,
    attempts: 5,
    code: 'timeout',
    message: 'It took too long.',
    ...over,
  };
};

beforeAll(async () => {
  scratch = await scratchQueue({ retryDelay: 0, retryLimit: 1, expireInSeconds: 30 });
  queue = scratch.queue;
}, 30_000);

afterAll(async () => {
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.workers where id = any($1::uuid[])', [workerIds]);
    await c.query('delete from jobs.schedules where name = any($1::text[])', [scheduleNames]);
    await c.query(
      'delete from jobs.failures where id = any($1::uuid[]) or tenant_id = any($2::uuid[])',
      [failureIds, tenants],
    );
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [dueTenants]);
  });
  await scratch?.drop();
}, 30_000);

const seenAt = async (id: string) =>
  (
    await withConn('dispatch', 'tenant', (c) =>
      c.query<{ n: number; seen_at: Date }>(
        'select count(*) over ()::int as n, seen_at from jobs.workers where id = $1',
        [id],
      ),
    )
  )[0];

describe('workers', () => {
  it('beat twice leaves one row with a later seen_at', async () => {
    const id = newWorkerId();
    const t0 = new Date(Date.now() - 60_000);
    await queue.beat({ id, kind: 'worker', queues: ['bulk'], build: `b-${RUN}` }, { at: t0 });
    const first = await seenAt(id);
    expect(first?.n).toBe(1);
    expect(first?.seen_at.getTime()).toBe(t0.getTime());
    await queue.beat({ id, kind: 'worker', queues: ['bulk', 'pdf'], build: `b-${RUN}` });
    const rows = await withConn('dispatch', 'tenant', (c) =>
      c.query<{ queues: string[]; seen_at: Date; started_at: Date }>(
        'select queues, seen_at, started_at from jobs.workers where id = $1',
        [id],
      ),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.seen_at.getTime()).toBeGreaterThan(t0.getTime());
    expect(rows[0]?.queues).toEqual(['bulk', 'pdf']);
    expect(rows[0]?.started_at.getTime()).toBe(t0.getTime());
  });

  it('liveWorker is true inside the window, false outside, per kind, and only for the given ids', async () => {
    const worker = newWorkerId();
    const staff = newWorkerId();
    const other = newWorkerId();
    const t0 = new Date();
    await queue.beat({ id: worker, kind: 'worker', queues: ['bulk'] }, { at: t0 });
    await queue.beat({ id: staff, kind: 'staff', queues: ['staff'] }, { at: t0 });
    await queue.beat(
      { id: other, kind: 'drain', queues: [] },
      { at: new Date(t0.getTime() - 300_000) },
    );

    const at = (s: number) => new Date(t0.getTime() + s * 1000);
    expect(await queue.liveWorker('worker', 60, { now: at(30), ids: [worker] })).toBe(true);
    expect(await queue.liveWorker('worker', 60, { now: at(120), ids: [worker] })).toBe(false);
    expect(
      await queue.liveWorker('worker', 60, { now: new Date(t0.getTime() + HOUR), ids: [worker] }),
    ).toBe(false);
    expect(await queue.liveWorker('staff', 60, { now: at(30), ids: [staff] })).toBe(true);
    // Per kind: a staff row does not make a worker live, nor the other way round.
    expect(await queue.liveWorker('worker', 60, { now: at(30), ids: [staff] })).toBe(false);
    expect(await queue.liveWorker('staff', 60, { now: at(30), ids: [worker] })).toBe(false);
    expect(await queue.liveWorker('drain', 60, { now: at(30), ids: [other] })).toBe(false);
    expect(await queue.liveWorker('drain', 600, { now: at(30), ids: [other] })).toBe(true);
    // Only the given ids; an empty list looks at none.
    expect(await queue.liveWorker('worker', 60, { now: at(30), ids: [randomUUID()] })).toBe(false);
    expect(await queue.liveWorker('worker', 60, { now: at(30), ids: [] })).toBe(false);
    // The database's now by default.
    expect(await queue.liveWorker('worker', 60, { ids: [worker] })).toBe(true);
  });

  it('liveBuilds returns one build, then two after a second worker beats', async () => {
    const a = newWorkerId();
    const b = newWorkerId();
    const drain = newWorkerId();
    const staff = newWorkerId();
    const t0 = new Date();
    await queue.beat({ id: a, kind: 'worker', queues: [], build: `b1-${RUN}` }, { at: t0 });
    await queue.beat({ id: staff, kind: 'staff', queues: [], build: `bs-${RUN}` }, { at: t0 });
    const ids = [a, b, staff];
    expect(await queue.liveBuilds(60, { now: t0, ids })).toEqual([`b1-${RUN}`]);
    await queue.beat({ id: b, kind: 'worker', queues: [], build: `b1-${RUN}` }, { at: t0 });
    expect(await queue.liveBuilds(60, { now: t0, ids })).toEqual([`b1-${RUN}`]);
    await queue.beat({ id: drain, kind: 'drain', queues: [], build: `b2-${RUN}` }, { at: t0 });
    expect(await queue.liveBuilds(60, { now: t0, ids: [...ids, drain] })).toEqual([
      `b1-${RUN}`,
      `b2-${RUN}`,
    ]);
    expect(
      await queue.liveBuilds(60, { now: new Date(t0.getTime() + HOUR), ids: [...ids, drain] }),
    ).toEqual([]);
    expect(await queue.liveBuilds(60, { now: t0, ids: [] })).toEqual([]);
  });
});

describe('schedules', () => {
  const read = (names: string[]) =>
    withConn('dispatch', 'tenant', (c) =>
      c.query<{
        name: string;
        job: string;
        every_seconds: number;
        next_run_at: Date;
        last_run_at: Date | null;
      }>(
        'select name, job, every_seconds, next_run_at, last_run_at from jobs.schedules where name = any($1::text[]) order by name',
        [names],
      ),
    );

  it('syncSchedules twice leaves one row per name and keeps next_run_at; a change is updated', async () => {
    const a = scheduleName('a');
    const b = scheduleName('b');
    await queue.syncSchedules([
      { name: a, job: 'test.a', everySeconds: 60 },
      { name: b, job: 'test.b', everySeconds: 120 },
    ]);
    const first = await read([a, b]);
    expect(first).toHaveLength(2);
    await new Promise((r) => setTimeout(r, 20));
    await queue.syncSchedules([
      { name: a, job: 'test.a', everySeconds: 60 },
      { name: b, job: 'test.b2', everySeconds: 300 },
    ]);
    const second = await read([a, b]);
    expect(second).toHaveLength(2);
    expect(second.map((r) => r.next_run_at.getTime())).toEqual(
      first.map((r) => r.next_run_at.getTime()),
    );
    expect(second[0]).toMatchObject({ job: 'test.a', every_seconds: 60 });
    expect(second[1]).toMatchObject({ job: 'test.b2', every_seconds: 300 });
    // Rows of other names are left alone.
    await queue.syncSchedules([{ name: a, job: 'test.a', everySeconds: 60 }]);
    expect(await read([b])).toHaveLength(1);
    await expect(
      queue.syncSchedules([{ name: a, job: 'test.a', everySeconds: 59 }]),
    ).rejects.toThrow(TypeError);
  });

  it('concurrent syncSchedules with the names in different orders all succeed', async () => {
    // Processes of two builds may sync the same names at once, each in its own order: the rows
    // are locked in one order, so no call fails with a deadlock.
    const names = Array.from({ length: 100 }, (_, i) => scheduleName(`sync${i}`));
    for (const [job, everySeconds] of [
      ['test.sync', 60],
      ['test.sync2', 120],
    ] as const) {
      const defs = names.map((name) => ({ name, job, everySeconds }));
      await Promise.all(
        Array.from({ length: 12 }, (_, i) =>
          queue.syncSchedules(i % 2 === 0 ? defs : [...defs].reverse()),
        ),
      );
      const rows = await read(names);
      expect(rows).toHaveLength(100);
      expect(rows.every((r) => r.job === job && r.every_seconds === everySeconds)).toBe(true);
    }
  });

  it('twenty concurrent claims return a due schedule once; the next claim comes after every_seconds', async () => {
    const name = scheduleName('claim');
    await queue.syncSchedules([{ name, job: 'test.claim', everySeconds: 60 }]);
    const claims = await Promise.all(
      Array.from({ length: 20 }, () => queue.claimSchedules([name])),
    );
    const got = claims.flat();
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ name, job: 'test.claim' });
    expect(got[0]?.dueAt).toBeInstanceOf(Date);
    const row = (await read([name]))[0];
    expect(row?.last_run_at?.getTime()).toBe(got[0]?.dueAt.getTime());
    expect(await queue.claimSchedules([name])).toEqual([]);
    expect(await queue.claimSchedules([name], { now: new Date(Date.now() + 30_000) })).toEqual([]);
    const later = await queue.claimSchedules([name], { now: new Date(Date.now() + 61_000) });
    expect(later.map((c) => c.name)).toEqual([name]);
  });

  it('a late claim keeps the grid: the next time is the due time plus whole intervals, never now plus the interval', async () => {
    const name = scheduleName('grid');
    await queue.syncSchedules([{ name, job: 'test.grid', everySeconds: 3600 }]);
    const start = (await read([name]))[0]?.next_run_at.getTime() as number;
    // Four claims, each 40 seconds late: the fourth is still due on the hour.
    for (let i = 0; i < 4; i++) {
      const at = new Date(start + i * 3_600_000 + 40_000);
      expect(await queue.dueSchedules([name], { now: new Date(at.getTime() - 41_000) })).toEqual(
        [],
      );
      expect(await queue.dueSchedules([name], { now: at })).toEqual([name]);
      const [claim] = await queue.claimSchedules([name], { now: at });
      expect(claim?.dueAt.getTime()).toBe(start + i * 3_600_000);
      expect((await read([name]))[0]?.next_run_at.getTime()).toBe(start + (i + 1) * 3_600_000);
    }
    // A claim after a long stop (three and a half intervals late) runs once and lands on the grid.
    const late = new Date(start + 4 * 3_600_000 + 3.5 * 3_600_000);
    expect(await queue.claimSchedules([name], { now: late })).toHaveLength(1);
    expect((await read([name]))[0]?.next_run_at.getTime()).toBe(start + 8 * 3_600_000);
    // On a time of the grid (the row keeps microseconds a Date has not, hence the millisecond):
    // the next one is a whole interval later.
    const onGrid = new Date(start + 8 * 3_600_000 + 1);
    expect(await queue.claimSchedules([name], { now: onGrid })).toHaveLength(1);
    expect((await read([name]))[0]?.next_run_at.getTime()).toBe(start + 9 * 3_600_000);
  });

  it('dueSchedules names the due rows among the names passed and changes nothing', async () => {
    const name = scheduleName('due');
    const other = scheduleName('dueother');
    await queue.syncSchedules([
      { name, job: 'test.due', everySeconds: 60 },
      { name: other, job: 'test.due', everySeconds: 60 },
    ]);
    const before = (await read([name]))[0];
    expect(await queue.dueSchedules([name])).toEqual([name]);
    expect(await queue.dueSchedules([])).toEqual([]);
    const after = (await read([name]))[0];
    expect(after?.next_run_at.getTime()).toBe(before?.next_run_at.getTime());
    expect(after?.last_run_at).toBeNull();
    expect(await queue.claimSchedules([name])).toHaveLength(1);
    expect(await queue.dueSchedules([name, other])).toEqual([other]);
  });

  it('never claims a due row whose name was not passed', async () => {
    const known = scheduleName('known');
    const unknown = scheduleName('unknown');
    await queue.syncSchedules([
      { name: known, job: 'test.known', everySeconds: 60 },
      { name: unknown, job: 'test.unknown', everySeconds: 60 },
    ]);
    const before = (await read([unknown]))[0];
    const got = await queue.claimSchedules([known]);
    expect(got.map((c) => c.name)).toEqual([known]);
    expect(await queue.claimSchedules([], { now: new Date(Date.now() + HOUR) })).toEqual([]);
    const after = (await read([unknown]))[0];
    expect(after?.next_run_at.getTime()).toBe(before?.next_run_at.getTime());
    expect(after?.last_run_at).toBeNull();
  });
});

describe('failures', () => {
  it('add twice with one id leaves one row; get returns it', async () => {
    const tenant = newTenant();
    const row = failure(tenant, { outboxId: randomUUID() });
    expect(await queue.failures.add(row)).toBe(true);
    expect(await queue.failures.add({ ...row, message: 'Another message.' })).toBe(false);
    const got = await queue.failures.get(row.id);
    expect(got).toMatchObject({
      id: row.id,
      queue: 'bulk',
      tenantId: tenant,
      outboxId: row.outboxId,
      attempts: 5,
      code: 'timeout',
      message: 'It took too long.',
      state: 'open',
      resolvedAt: null,
      resolvedBy: null,
    });
    expect(got?.failedAt).toBeInstanceOf(Date);
    expect(await queue.failures.get(randomUUID())).toBeNull();
    const rows = await withConn('dispatch', 'tenant', (c) =>
      c.query('select 1 from jobs.failures where id = $1', [row.id]),
    );
    expect(rows).toHaveLength(1);
  });

  it('list filters by state and tenant and pages through 120 rows without a gap or a repeat', async () => {
    const tenant = newTenant();
    const other = newTenant();
    const base = Date.now() - 5 * 60_000;
    const ids: string[] = [];
    for (let i = 0; i < 120; i++) {
      // Three rows share each second, so the order must break ties.
      const r = failure(tenant, { failedAt: new Date(base + Math.floor(i / 3) * 1000) });
      ids.push(r.id);
      await queue.failures.add(r);
    }
    const otherRow = failure(other);
    await queue.failures.add(otherRow);

    const seen: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    for (;;) {
      const page = await queue.failures.list({
        tenantId: tenant,
        limit: 50,
        ...(cursor ? { cursor } : {}),
      });
      pages++;
      seen.push(...page.rows.map((r) => r.id));
      if (page.nextCursor === null) break;
      expect(page.rows).toHaveLength(50);
      cursor = page.nextCursor;
    }
    expect(pages).toBe(3);
    expect(seen).toHaveLength(120);
    expect(new Set(seen)).toEqual(new Set(ids));
    const all = await queue.failures.list({ tenantId: tenant, limit: 100 });
    const times = all.rows.map((r) => r.failedAt.getTime());
    expect(times).toEqual([...times].sort((a, b) => b - a));

    expect((await queue.failures.list({ tenantId: other })).rows.map((r) => r.id)).toEqual([
      otherRow.id,
    ]);
    expect(await queue.failures.resolve(otherRow.id, 'discarded', randomUUID())).toBe(true);
    expect((await queue.failures.list({ tenantId: other, state: 'open' })).rows).toEqual([]);
    expect(
      (await queue.failures.list({ tenantId: other, state: 'discarded' })).rows.map((r) => r.id),
    ).toEqual([otherRow.id]);
    expect(
      (await queue.failures.list({ tenantId: tenant, state: 'open', limit: 1 })).rows,
    ).toHaveLength(1);
    expect(
      Object.keys((await queue.failures.list({ tenantId: other })).rows[0] ?? {}).sort(),
    ).toEqual([
      'attempts',
      'code',
      'failedAt',
      'id',
      'job',
      'message',
      'outboxId',
      'queue',
      'state',
      'tenantId',
    ]);
    await expect(queue.failures.list({ limit: 101 })).rejects.toThrow(TypeError);
    await expect(queue.failures.list({ limit: 0 })).rejects.toThrow(TypeError);
    await expect(queue.failures.list({ cursor: 'nonsense' })).rejects.toThrow(TypeError);
  });

  it('resolve works once from open and not again', async () => {
    const row = failure(newTenant());
    await queue.failures.add(row);
    const staff = randomUUID();
    expect(await queue.failures.resolve(row.id, 'retried', staff)).toBe(true);
    expect(await queue.failures.resolve(row.id, 'discarded', staff)).toBe(false);
    expect(await queue.failures.resolve(randomUUID(), 'retried', staff)).toBe(false);
    const got = await queue.failures.get(row.id);
    expect(got).toMatchObject({ state: 'retried', resolvedBy: staff });
    expect(got?.resolvedAt).toBeInstanceOf(Date);
  });

  it('deleteOlderThan(90) removes only old rows of the test', async () => {
    const tenant = newTenant();
    const old = failure(tenant, { failedAt: new Date(Date.now() - 100 * 24 * HOUR) });
    const recent = failure(tenant, { failedAt: new Date(Date.now() - 10 * 24 * HOUR) });
    await queue.failures.add(old);
    await queue.failures.add(recent);
    const removed = await queue.failures.deleteOlderThan(90);
    expect(removed).toBeGreaterThanOrEqual(1);
    expect(await queue.failures.get(old.id)).toBeNull();
    expect(await queue.failures.get(recent.id)).not.toBeNull();
    await expect(queue.failures.deleteOlderThan(0)).rejects.toThrow(TypeError);
  });

  it('openCounts counts the open rows of the named tenants in one grouped query (T11DS02)', async () => {
    const [a, b, none] = [newTenant(), newTenant(), newTenant()];
    for (const row of [failure(a), failure(a), failure(a), failure(b)]) {
      await queue.failures.add(row);
    }
    const done = failure(b);
    await queue.failures.add(done);
    await queue.failures.resolve(done.id, 'discarded', randomUUID());
    const counts = await queue.failures.openCounts([a, b, none]);
    expect(counts.total).toBe(4);
    expect([...counts.byTenant].sort()).toEqual(
      [
        [a, 3],
        [b, 1],
      ].sort(),
    );
    // Only the named tenants: another tenant's open row is not counted.
    expect(await queue.failures.openCounts([b])).toEqual({ total: 1, byTenant: new Map([[b, 1]]) });
    expect(await queue.failures.openCounts([])).toEqual({ total: 0, byTenant: new Map() });
    // Without names: every open row of the table, so at least these.
    const all = await queue.failures.openCounts();
    expect(all.total).toBeGreaterThanOrEqual(4);
    expect(all.byTenant.get(a)).toBe(3);
    await expect(queue.failures.openCounts(['x'])).rejects.toThrow(TypeError);
  });

  it('openCountsSince counts the open rows of each tenant after its own time (T11ES02a)', async () => {
    const [a, b, none] = [newTenant(), newTenant(), newTenant()];
    const t0 = new Date('2026-12-01T10:00:00.000Z');
    const at = (minutes: number) => new Date(t0.getTime() + minutes * 60_000);
    for (const row of [
      failure(a, { failedAt: at(-5) }), // before a's time: not counted
      failure(a, { failedAt: at(0) }), // at a's time: not counted (strictly after)
      failure(a, { failedAt: at(1) }),
      failure(a, { failedAt: at(2) }),
      failure(b, { failedAt: at(1) }), // before b's time
      failure(b, { failedAt: at(30) }),
    ]) {
      await queue.failures.add(row);
    }
    // A resolved row after the time is not open.
    const done = failure(b, { failedAt: at(40) });
    await queue.failures.add(done);
    await queue.failures.resolve(done.id, 'retried', randomUUID());
    const counts = await queue.failures.openCountsSince(
      new Map([
        [a, t0],
        [b, at(10)],
        [none, t0],
      ]),
    );
    expect([...counts].sort()).toEqual(
      [
        [a, 2],
        [b, 1],
      ].sort(),
    );
    // Each tenant by its own time: a later time for a counts fewer rows.
    expect(await queue.failures.openCountsSince(new Map([[a, at(1)]]))).toEqual(new Map([[a, 1]]));
    expect(await queue.failures.openCountsSince(new Map([[b, at(50)]]))).toEqual(new Map());
    expect(await queue.failures.openCountsSince(new Map())).toEqual(new Map());
    await expect(queue.failures.openCountsSince(new Map([['x', t0]]))).rejects.toThrow(TypeError);
    await expect(
      queue.failures.openCountsSince(new Map([[a, new Date(Number.NaN)]])),
    ).rejects.toThrow(TypeError);
  });
});

// `jobs.due` and `jobs.failures` are shared by every test file running at the same time: their
// cleanups, dispatchers and `purgeTenant`, and the pruning of every new vitest run, delete pointers
// and delete or resolve failures, so a count could go down between `before` and `after` (TFX2S01).
// Connection `hold` keeps every row `before` counts until `after` is read. While `gate` holds a
// SHARE lock on both tables, no transaction writes them (the ones in flight end first), so `hold`
// locks each pointer (`for key share`: it is still claimed, never deleted) and each open failure
// (`for share`: never resolved or deleted) without waiting, and `before` counts exactly those
// rows. Rows written after `gate` commits may come and go; they were not counted.
const LOCK_DUE = `select count(*)::int as n from (
    select seq from jobs.due where $1::uuid is null or tenant_id = $1::uuid for key share) l`;
const LOCK_OPEN_FAILURES = `select count(*)::int as n from (
    select id from jobs.failures
     where state = 'open' and ($1::uuid is null or tenant_id = $1::uuid) for share) l`;

describe('stats', () => {
  it('has the shape of jobs.overview and counts a waiting job, an active job, a due pointer and an open failure', async () => {
    await withConn('dispatch', 'tenant', async (hold) => {
      await hold.query('begin');
      try {
        const before = await withConn('dispatch', 'tenant', async (gate) => {
          await gate.query('begin');
          await gate.query('lock table jobs.due, jobs.failures in share mode');
          await hold.query(LOCK_DUE, [null]);
          await hold.query(LOCK_OPEN_FAILURES, [null]);
          const counted = await queue.stats();
          await gate.query('commit');
          return counted;
        });
        expect(before.queues.map((q) => q.name)).toEqual([
          'interactive',
          'automation',
          'bulk',
          'pdf',
          'webhooks',
          'staff',
          'dead',
        ]);

        const tenant = newTenant();
        const data = (n: number): QueueJobData => ({
          v: 1,
          job: `t05.${RUN}`,
          tenantId: tenant,
          ref: randomUUID(),
          n,
        });
        const waiting = await queue.send('pdf', data(0));
        const running = await queue.send('automation', data(1));
        expect(waiting).not.toBeNull();
        expect(running).not.toBeNull();
        const claimed = await queue.fetch('automation');
        expect(claimed.map((j) => j.id)).toEqual([running]);

        dueTenants.push(tenant);
        await withConn('dispatch', 'tenant', (c) =>
          c.query(
            "insert into jobs.due (tenant_id, outbox_id, topic, run_at, created_at) values ($1, $2, $3, now() - interval '2 minutes', now() - interval '2 minutes')",
            [tenant, randomUUID(), `t05.${RUN}`],
          ),
        );
        await queue.failures.add(failure(tenant));
        // The case's own pointer and failure are kept too.
        await hold.query(LOCK_DUE, [tenant]);
        await hold.query(LOCK_OPEN_FAILURES, [tenant]);
        const workerId = newWorkerId();
        await queue.beat({ id: workerId, kind: 'worker', queues: ['pdf'], build: `b-${RUN}` });

        const after = await queue.stats();
        const q = (s: typeof after, name: string) => s.queues.find((x) => x.name === name);
        expect(q(after, 'pdf')?.queued).toBe((q(before, 'pdf')?.queued ?? 0) + 1);
        expect(q(after, 'pdf')?.active).toBe(q(before, 'pdf')?.active);
        expect(q(after, 'automation')?.active).toBe((q(before, 'automation')?.active ?? 0) + 1);
        expect(q(after, 'automation')?.queued).toBe(q(before, 'automation')?.queued);
        expect(q(after, 'pdf')?.oldestQueuedSeconds).toBeGreaterThanOrEqual(0);
        expect(after.due.count).toBeGreaterThanOrEqual(before.due.count + 1);
        expect(after.due.oldestSeconds).toBeGreaterThanOrEqual(119);
        expect(after.openFailures).toBeGreaterThanOrEqual(before.openFailures + 1);
        const mine = after.workers.find((w) => w.id === workerId);
        expect(mine).toMatchObject({ kind: 'worker', queues: ['pdf'], build: `b-${RUN}` });
        expect(mine?.seenAt).toBeInstanceOf(Date);
        expect(Object.keys(after).sort()).toEqual(['due', 'openFailures', 'queues', 'workers']);
        expect(Object.keys(after.queues[0] ?? {}).sort()).toEqual([
          'active',
          'name',
          'oldestQueuedSeconds',
          'queued',
        ]);
        expect(Object.keys(after.due).sort()).toEqual(['count', 'oldestSeconds']);
        expect(Object.keys(mine ?? {}).sort()).toEqual(['build', 'id', 'kind', 'queues', 'seenAt']);
      } finally {
        await hold.query('rollback');
      }
    });
  });
});
