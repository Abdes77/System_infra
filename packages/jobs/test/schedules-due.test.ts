// TADSS06: schedules with `due` (Q41.1180). On scratch queues, with the test's own tenants and
// schedule names: a run sends to exactly the tenants that `due` names and walks no other; the walk
// is made once when a claimed schedule has no `due`; what `due` names is a hint, so a closed,
// foreign, featureless, malformed or repeated id sends nothing more; at most `dueLimit`; a `due`
// that throws leaves the others alone; two processes send once per tenant; each database asks for
// itself. `schedules.test.ts`, untouched, proves that a schedule without `due` is as it was.
import { newId } from '@erp/db/id';
import { openQueue, type Queue } from '@erp/db/queue';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  type ScratchQueue,
  scratchQueue,
  type TestTenant,
  tenantDatabases,
  withConn,
} from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { databaseBEnv } from '../../db/test/database-b-env.ts';
import {
  defineJob,
  defineSchedule,
  type JobDef,
  registeredSchedules,
  runSchedules,
  type ScheduleDef,
  syncSchedules,
} from '../src/index.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

/** What `runSchedules` asked the platform, and the tenants the real platform does not hold. */
const platform = vi.hoisted(() => ({
  /** Walks over the tenants of a database begun (a first page). */
  walks: 0,
  /** Any call that names a page of tenants. */
  sweeps: 0,
  /** The ids `tenant_runtime` was asked for. */
  asked: [] as string[],
  /** Tenants answered here with their database id, active and with feature `core`. */
  presented: new Map<string, string>(),
  /** A tenant of the platform whose account is open. */
  open: '',
  /** Tenants whose account is shut: unpaid for long. */
  shut: new Set<string>(),
  /** Tenants deleted between the two reads of a schedule. */
  deleted: new Set<string>(),
  /** Tenants whose `tenant_runtime` fails. */
  failing: new Set<string>(),
}));

// The real functions, counted. Only `presented` and `failing` tenants are answered here: a thousand
// tenants, or an active tenant of a database that no other process can reach, would stand in the
// way of the test files that walk every active tenant of the shared test database.
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    platformApi(...args: Parameters<typeof real.platformApi>) {
      const api = real.platformApi(...args);
      const page = <T>(after: string | null, read: () => Promise<T>): Promise<T> => {
        platform.sweeps++;
        if (after === null) platform.walks++;
        return read();
      };
      const counted: Pick<
        typeof api,
        | 'billing_state'
        | 'database_tenants'
        | 'settling_tenants'
        | 'sweep_region_tenants'
        | 'sweep_tenants'
        | 'tenant_runtime'
      > = {
        database_tenants: (databaseId, after, limit) =>
          page(after, () => api.database_tenants(databaseId, after, limit)),
        settling_tenants: (databaseId, after, limit) =>
          page(after, () => api.settling_tenants(databaseId, after, limit)),
        sweep_region_tenants: (region, after, limit) =>
          page(after, () => api.sweep_region_tenants(region, after, limit)),
        sweep_tenants: (after, limit) => page(after, () => api.sweep_tenants(after, limit)),
        async billing_state(id) {
          if (platform.deleted.has(id)) {
            throw Object.assign(new Error('no such tenant'), { code: 'TENANT_NOT_FOUND' });
          }
          // A presented tenant has the billing state of `a`: its account is open.
          const state = await api.billing_state(platform.presented.has(id) ? platform.open : id);
          return platform.shut.has(id) ? { ...state, stage: 'shut' as const } : state;
        },
        async tenant_runtime(id) {
          platform.asked.push(id);
          if (platform.failing.has(id)) {
            throw Object.assign(new Error('secret of the platform'), { code: 'PLATFORM_DOWN' });
          }
          const databaseId = platform.presented.get(id);
          if (databaseId === undefined) return api.tenant_runtime(id);
          return {
            status: 'active',
            databaseId,
            planKey: 'testing',
            features: ['core'],
            limits: {},
            pastDueSince: null,
            graceUntil: null,
            billingUserId: null,
            locked: false,
          };
        },
      };
      return { ...api, ...counted };
    },
  };
});

const suffix = newId().replaceAll('-', '').slice(-12);
let counter = 0;
/** A schedule or job name unique to this run of the file. */
const uniqueName = (what: string) => `schedduetest.${suffix}.${what}${++counter}`;
const presentedIds = (n: number, databaseId = 'main'): string[] =>
  Array.from({ length: n }, () => {
    const id = newId();
    platform.presented.set(id, databaseId);
    return id;
  });

const makeJob = (feature = 'core'): JobDef =>
  defineJob({ name: uniqueName('job'), queue: 'interactive', feature, async handler() {} });

/** A schedule every 60 seconds of a job of its own. */
function scheduled(
  more: Pick<ScheduleDef, 'due' | 'dueLimit'> = {},
  feature?: string,
): { name: string; job: JobDef } {
  const job = makeJob(feature);
  const name = uniqueName('every');
  defineSchedule({ name, job, everySeconds: 60, ...more });
  return { name, job };
}

/** Writes the schedules into `jobs.schedules` and runs them on `queue`. */
async function run(queue: Queue, names: string[], tenantIds?: string[]) {
  const options = { scheduleNames: names, ...(tenantIds ? { tenantIds } : {}) };
  await syncSchedules(queue, options);
  return runSchedules(queue, options);
}

/** Makes schedule `name` due again (the interval has passed). */
const makeDue = (name: string) =>
  withConn('dispatch', 'tenant', (c) =>
    c.query(`update jobs.schedules set next_run_at = now() - interval '1 second' where name = $1`, [
      name,
    ]),
  );

/**
 * The tenants with a waiting job in `queue`, by job name. The jobs are completed (the queue hands
 * out only two active jobs per tenant), or with `keep` they stay active, as while they run.
 */
async function fetched(queue: Queue, keep = false): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  for (;;) {
    const jobs = await queue.fetch('interactive', { batchSize: 50 });
    if (jobs.length === 0) break;
    for (const { id, data } of jobs) {
      if (!keep) await queue.complete('interactive', id);
      const { job, tenantId, ...rest } = data as { job: string; tenantId: string };
      expect(rest).toEqual({ v: 1, ref: null, n: 0 });
      out[job] = [...(out[job] ?? []), tenantId].sort();
    }
  }
  return out;
}

describe('schedules with due', () => {
  let scratch: ScratchQueue;
  let queue: Queue;
  let a: string;
  let b: string;
  let c: string;
  let closed: string;
  let featureless: string;
  let made: TestTenant[] = [];

  beforeAll(async () => {
    const plan = `schedduetestplan${suffix}`;
    const bare = `schedduetestbare${suffix}`;
    await withConn('migrator', 'platform', async (conn) => {
      await conn.query('insert into platform.plans (key, name) values ($1, $1), ($2, $2)', [
        plan,
        bare,
      ]);
      await conn.query(
        `insert into platform.features (key) values ('core') on conflict do nothing`,
      );
      await conn.query(
        `insert into platform.plan_features (plan_key, feature_key) values ($1, 'core')`,
        [plan],
      );
    });
    scratch = await scratchQueue({ retryDelay: 0 });
    queue = scratch.queue;
    made = [
      await createTestTenant({ planKey: plan }),
      await createTestTenant({ planKey: plan }),
      await createTestTenant({ planKey: plan }),
      await createTestTenant({ planKey: plan, status: 'closed' }),
      await createTestTenant({ planKey: bare }),
    ];
    [a, b, c, closed, featureless] = made.map((t) => t.tenantId) as [
      string,
      string,
      string,
      string,
      string,
    ];
    platform.open = a;
  }, 30_000);

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    platform.walks = 0;
    platform.sweeps = 0;
    platform.asked = [];
    platform.presented.clear();
    platform.failing.clear();
    platform.shut.clear();
    platform.deleted.clear();
  });

  afterAll(async () => {
    for (const { target } of tenantDatabases()) {
      await withConn('dispatch', target, (conn) =>
        conn.query('delete from jobs.schedules where name like $1', [`schedduetest.${suffix}.%`]),
      );
    }
    for (const t of made) await purgeTenant(t.tenantId);
    await scratch?.drop();
  }, 30_000);

  it('sends to exactly the named tenants, asks once and walks no tenants', async () => {
    const due = vi.fn(async () => [b, a]);
    const s = scheduled({ due });
    expect(await run(queue, [s.name])).toEqual({ claimed: 1, sent: 2, waiting: 0 });
    expect(await fetched(queue)).toEqual({ [s.job.name]: [a, b].sort() });
    expect(due.mock.calls).toEqual([[200, 'main']]);
    expect(platform.sweeps).toBe(0);
    expect(platform.asked).toEqual([b, a]);

    // Not claimed: not asked.
    expect(await run(queue, [s.name])).toEqual({ claimed: 0, sent: 0, waiting: 0 });
    expect(due).toHaveBeenCalledTimes(1);
  });

  it('due that names nobody sends nothing', async () => {
    const s = scheduled({ due: async () => [] });
    expect(await run(queue, [s.name])).toEqual({ claimed: 1, sent: 0, waiting: 0 });
    expect(platform.sweeps).toBe(0);
    expect(platform.asked).toEqual([]);
  });

  it('walks the tenants once when claimed schedules have no due, and each gets its own', async () => {
    const tenantIds = [a, b, c, closed, featureless];
    const plain = scheduled();
    const named = scheduled({ due: async () => [c] });
    const plainToo = scheduled();
    const names = [plain.name, named.name, plainToo.name];
    expect(await run(queue, names, tenantIds)).toEqual({ claimed: 3, sent: 7, waiting: 0 });
    expect(platform.walks).toBe(1);
    expect(await fetched(queue)).toEqual({
      [plain.job.name]: [a, b, c].sort(),
      [named.job.name]: [c],
      [plainToo.job.name]: [a, b, c].sort(),
    });
  });

  it('a closed, foreign, featureless, unknown, malformed or repeated id sends nothing more', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const [foreign] = presentedIds(1, 'b') as [string];
    const named = [
      closed,
      foreign,
      featureless,
      newId(),
      '',
      'not-a-uuid',
      `${a}\n`,
      `{${a}}`,
      a.replaceAll('-', ''),
      null,
      7,
      { id: a },
      a,
      a,
      a.toUpperCase(),
      b,
    ] as string[];
    const s = scheduled({ due: async () => named });
    expect(await run(queue, [s.name])).toEqual({ claimed: 1, sent: 2, waiting: 0 });
    expect(await fetched(queue)).toEqual({ [s.job.name]: [a, b].sort() });
    // The same tenants of a job whose feature none of them has.
    const off = scheduled({ due: async () => named }, `schedduetest.${suffix}.off`);
    expect(await run(queue, [off.name])).toEqual({ claimed: 1, sent: 0, waiting: 0 });
    expect(await fetched(queue)).toEqual({});
    expect(errors).not.toHaveBeenCalled();
  });

  it('a named tenant whose account is not open gets a job only when the job goes on there', async () => {
    platform.shut.add(b);
    const due = async () => [a, b];
    const waits = scheduled({ due });
    const records = defineJob({
      name: uniqueName('records'),
      queue: 'interactive',
      feature: 'core',
      account: 'records',
      async handler() {},
    });
    const goesOn = uniqueName('every');
    defineSchedule({ name: goesOn, job: records, everySeconds: 60, due });
    expect(await run(queue, [waits.name, goesOn])).toEqual({ claimed: 2, sent: 3, waiting: 0 });
    expect(await fetched(queue)).toEqual({
      [waits.job.name]: [a],
      [records.name]: [a, b].sort(),
    });
    expect(platform.sweeps).toBe(0);
  });

  // `due` is a hint and may name any id: the status is asked here, whatever the job's `account`
  // lets through (review of the merge of main 4117a9995).
  it('a named tenant that is closed gets no job, also of a job that goes on or settles', async () => {
    const due = async () => [closed, a];
    const names: string[] = [];
    const wanted: Record<string, string[]> = {};
    for (const account of ['records', 'settles'] as const) {
      const job = defineJob({
        name: uniqueName(account),
        queue: 'interactive',
        feature: 'core',
        account,
        async handler() {},
      });
      const name = uniqueName('every');
      defineSchedule({ name, job, everySeconds: 60, due });
      names.push(name);
      wanted[job.name] = [a];
    }
    expect(await run(queue, names)).toEqual({ claimed: 2, sent: 2, waiting: 0 });
    expect(await fetched(queue)).toEqual(wanted);
    // Nor are the closed tenants that still settle walked for it.
    expect(platform.sweeps).toBe(0);
  });

  it('a named tenant deleted between the two reads is passed by, the others keep theirs', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    platform.deleted.add(b);
    const s = scheduled({ due: async () => [a, b, c] });
    expect(await run(queue, [s.name])).toEqual({ claimed: 1, sent: 2, waiting: 0 });
    expect(await fetched(queue)).toEqual({ [s.job.name]: [a, c].sort() });
    expect(errors.mock.calls).toEqual([
      [
        `schedules.error {"schedule":null,"tenantId":"${b}","databaseId":"main","code":"TENANT_NOT_FOUND"}`,
      ],
    ]);
  });

  it('with tenantIds only those of the named tenants get a job', async () => {
    const s = scheduled({ due: async () => [a, b, c] });
    expect(await run(queue, [s.name], [b, closed])).toEqual({ claimed: 1, sent: 1, waiting: 0 });
    expect(await fetched(queue)).toEqual({ [s.job.name]: [b] });
    expect(platform.asked).toEqual([b]);
  });

  it.each([
    { dueLimit: undefined, limit: 200 },
    { dueLimit: 1_000, limit: 1_000 },
    { dueLimit: 1, limit: 1 },
  ])(
    '$limit of one more name with dueLimit $dueLimit; an id left out takes no place',
    async (t) => {
      const ids = presentedIds(t.limit + 1);
      const due = vi.fn(async () => [closed, ...ids]);
      const s = scheduled({ due, ...(t.dueLimit === undefined ? {} : { dueLimit: t.dueLimit }) });
      const send = vi.spyOn(queue, 'send').mockResolvedValue(newId());
      expect(await run(queue, [s.name])).toEqual({ claimed: 1, sent: t.limit, waiting: 0 });
      expect(send.mock.calls.map(([, data]) => data.tenantId)).toEqual(ids.slice(0, t.limit));
      expect(due.mock.calls).toEqual([[t.limit, 'main']]);
    },
  );

  it('a due that throws is logged with name and code only; the other schedules go on', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failure = () => Object.assign(new Error(`secret of ${a}`), { code: 'DUE_FAILED' });
    const rejects = scheduled({ due: () => Promise.reject(failure()) });
    const throws = scheduled({
      due: () => {
        throw failure();
      },
    });
    const noList = scheduled({ due: async () => null as unknown as string[] });
    const plain = scheduled();
    const named = scheduled({ due: async () => [b] });
    const names = [rejects, throws, noList, plain, named].map((s) => s.name);
    expect(await run(queue, names, [a, b])).toEqual({ claimed: 5, sent: 3, waiting: 0 });
    expect(await fetched(queue)).toEqual({
      [plain.job.name]: [a, b].sort(),
      [named.job.name]: [b],
    });
    expect(errors.mock.calls.map((args) => args.join(' ')).sort()).toEqual(
      [
        `schedules.error {"schedule":"${rejects.name}","code":"DUE_FAILED"}`,
        `schedules.error {"schedule":"${throws.name}","code":"DUE_FAILED"}`,
        `schedules.error {"schedule":"${noList.name}"}`,
      ].sort(),
    );
  });

  it('a tenant whose state cannot be read ends the list there: those before it keep their job', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    platform.failing.add(b);
    const cut = scheduled({ due: async () => [a, b, c] });
    const next = scheduled({ due: async () => [c] });
    expect(await run(queue, [cut.name, next.name])).toEqual({ claimed: 2, sent: 2, waiting: 0 });
    expect(await fetched(queue)).toEqual({ [cut.job.name]: [a], [next.job.name]: [c] });
    expect(errors.mock.calls).toEqual([
      [`schedules.error {"schedule":"${cut.name}","code":"PLATFORM_DOWN"}`],
    ]);
  });

  it('two processes send once per tenant; a run not yet done keeps the next one away', async () => {
    // A second process: a queue of its own (own connections) on the same schema.
    const other = await openQueue({ databaseId: 'main', schema: scratch.schema });
    try {
      const due = vi.fn(async () => [a, b]);
      const s = scheduled({ due });
      const options = { scheduleNames: [s.name] };
      await Promise.all([syncSchedules(queue, options), syncSchedules(other, options)]);
      const round = async () => {
        const all = await Promise.all(
          Array.from({ length: 10 }, (_, i) => runSchedules(i % 2 ? queue : other, options)),
        );
        const sum = (key: 'claimed' | 'sent' | 'waiting') => all.reduce((n, x) => n + x[key], 0);
        return { claimed: sum('claimed'), sent: sum('sent'), waiting: sum('waiting') };
      };
      expect(await round()).toEqual({ claimed: 1, sent: 2, waiting: 0 });
      expect(due).toHaveBeenCalledTimes(1);
      expect(await fetched(queue, true)).toEqual({ [s.job.name]: [a, b].sort() });

      // Both runs are still active: the queue drops the next sends (the table behind `due` keeps
      // the wake-up, not the queue).
      await makeDue(s.name);
      expect(await round()).toEqual({ claimed: 1, sent: 0, waiting: 2 });
      expect(due).toHaveBeenCalledTimes(2);
    } finally {
      await other.close({ timeoutMs: 1_000 });
    }
  });

  it("each due gets the id of its own queue's database, and only its tenants get a job", async () => {
    // An ordinary run has no database `b`: its URL is then that of `main` (each queue has its own
    // schema; `jobs.schedules` is one table then, so the schedule is made due again).
    for (const [name, url] of Object.entries(databaseBEnv())) vi.stubEnv(name, url);
    const [inB] = presentedIds(1, 'b') as [string];
    const other = await scratchQueue({ databaseId: 'b', retryDelay: 0 });
    try {
      const asked: string[] = [];
      const s = scheduled({
        due: async (_limit, databaseId) => {
          asked.push(databaseId);
          return [a, inB];
        },
      });
      expect(await run(queue, [s.name])).toEqual({ claimed: 1, sent: 1, waiting: 0 });
      await makeDue(s.name);
      expect(await run(other.queue, [s.name])).toEqual({ claimed: 1, sent: 1, waiting: 0 });
      expect(asked).toEqual(['main', 'b']);
      expect(await fetched(queue)).toEqual({ [s.job.name]: [a] });
      expect(await fetched(other.queue)).toEqual({ [s.job.name]: [inB] });
    } finally {
      await other.drop();
    }
  });
});

describe('defineSchedule with due', () => {
  const due = async () => [];
  const refused = (more: Record<string, unknown>) => {
    const name = uniqueName('refused');
    const def = { name, job: makeJob(), everySeconds: 60, ...more } as ScheduleDef;
    expect(() => defineSchedule(def)).toThrow(`schedule "${name}": due`);
    expect(registeredSchedules().some((s) => s.name === name)).toBe(false);
  };

  it.each([0, -1, 1_001, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '200', null])(
    'refuses dueLimit %s',
    (dueLimit) => refused({ due, dueLimit }),
  );

  it('refuses dueLimit without due', () => refused({ dueLimit: 200 }));

  it.each([null, true, 'select 1', ['x']])('refuses due that is no function: %s', (value) =>
    refused({ due: value }),
  );

  it('keeps due and dueLimit; without them the entry is what it was', () => {
    const withDue = scheduled({ due, dueLimit: 1_000 });
    const plain = scheduled();
    const entry = (name: string) => registeredSchedules().find((s) => s.name === name);
    expect(entry(withDue.name)).toEqual({ ...withDue, everySeconds: 60, due, dueLimit: 1_000 });
    expect(Object.keys(entry(plain.name) ?? {})).toEqual(['name', 'job', 'everySeconds']);
  });
});
