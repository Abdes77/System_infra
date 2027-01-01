// TS6BS14c (order 748): the queue's figures without the queue's login. The seven functions of tenant
// migration 3011 (their columns, the one role of each, what they never answer), and the reader of
// `@erp/db/queue-figures` beside `openQueue` on the same rows, so neither drifts alone. The staff
// side reads them by the reach of the database, as `erp_ops` or `erp_admin` (track T12H). In a
// database of its own, because most numbers are over whole tables.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import postgres from 'postgres';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { LOCAL_SUPERUSER } from '../src/local-superuser.ts';
import { openQueue, type Queue } from '../src/queue.ts';
import {
  QUEUE_FIGURES_TIMEOUT_MS,
  QueueFiguresMissingError,
  type QueueReader,
  queueReader,
  readinessFigures,
} from '../src/queue-figures.ts';
import { openTenantPool } from '../src/tenant-db.ts';
import { psql } from './dated/scratch.ts';
import {
  createScratch,
  dropScratch,
  envFor,
  platformUrlFor,
  SCRATCH_TIMEOUT_MS,
} from './registry/scratch.ts';

const DENIED = '42501';
const SECRET_TEXT = 'planted-error-text';
const SECRET_JOB = 'planted.job';
const SECRET_TENANT = 'planted-tenant-name';

let db = '';
let queue: Queue;
let reader: QueueReader;
let env: ReturnType<typeof envFor>;

/** The environment of a project after go-live: no variable of the queue's login. */
const withoutLogin = (all: ReturnType<typeof envFor>): ReturnType<typeof envFor> =>
  Object.fromEntries(Object.entries(all).filter(([name]) => !name.startsWith('DISPATCH_')));

beforeAll(async () => {
  db = await createScratch('erp_ts6a_figures_');
  queue = await openQueue({ env: envFor(db) });
  await queue.ensureQueues();
  env = withoutLogin(envFor(db));
  reader = queueReader('main', { env });
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  await queue?.close({ timeoutMs: 1000 });
  dropScratch(db);
}, SCRATCH_TIMEOUT_MS);

afterEach(() => {
  vi.restoreAllMocks();
});

/** `work` on a connection of its own as `role`. */
async function as<T>(
  role: 'client' | 'admin' | 'ops' | 'migrator',
  work: (sql: postgres.Sql) => Promise<T>,
) {
  const sql = postgres(platformUrlFor(role, db).toString(), { max: 1, onnotice: () => {} });
  try {
    return await work(sql);
  } finally {
    await sql.end({ timeout: 5 });
  }
}
const codeOf = (work: Promise<unknown>): Promise<string> =>
  work.then(
    () => 'ok',
    (e: { code?: string }) => e.code ?? String(e),
  );
const rowsOf = (text: string): string[] => psql(text, db).split('\n').filter(Boolean);

const pointer = (tenant: string, runAt: string, createdAt: string, tries = 0) =>
  psql(
    `insert into jobs.due (tenant_id, outbox_id, topic, run_at, created_at, tries)
     values ('${tenant}', '${randomUUID()}', '${SECRET_JOB}', now() + interval '${runAt}',
             now() + interval '${createdAt}', ${tries})`,
    db,
  );
const failure = async (tenantId: string | null, over: { failedAt?: Date; queue?: string } = {}) => {
  const id = randomUUID();
  await queue.failures.add({
    id,
    queue: 'bulk',
    job: SECRET_JOB,
    tenantId,
    attempts: 5,
    code: 'timeout',
    message: SECRET_TEXT,
    ...over,
  });
  return id;
};
const clear = () =>
  psql('truncate jobs.due, jobs.workers, jobs.failures; delete from pgboss.job where true', db);

/** Ages counted one after the other may differ by the second that began between them. */
const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThanOrEqual(1);
async function expectSameStats(): Promise<Awaited<ReturnType<Queue['stats']>>> {
  const [theirs, ours] = [await queue.stats(), await reader.stats()];
  const plain = (s: typeof ours) => ({
    ...s,
    queues: s.queues.map(({ oldestQueuedSeconds: _, ...rest }) => rest),
    due: s.due.count,
  });
  expect(plain(ours)).toEqual(plain(theirs));
  near(ours.due.oldestSeconds, theirs.due.oldestSeconds);
  for (const [i, q] of ours.queues.entries()) {
    near(q.oldestQueuedSeconds, theirs.queues[i]?.oldestQueuedSeconds ?? -9);
  }
  return ours;
}

const CLIENT = ['readiness_figures()'];
const ADMIN = [
  'staff_failure(uuid)',
  'staff_failure_resolve(uuid,text,uuid)',
  'staff_failures(text,uuid,timestamp with time zone,uuid,integer)',
  'staff_open_failures(uuid[],timestamp with time zone[])',
  'staff_queue_figures()',
  'staff_workers(double precision,timestamp with time zone)',
];

describe('the functions of migration 3011', () => {
  it('answer exactly these columns', () => {
    const row =
      'id uuid, queue text, job text, tenant_id uuid, outbox_id uuid, attempts integer, code text, message text, failed_at timestamp with time zone, state text';
    expect(
      rowsOf(
        `select p.proname || ' -> ' || pg_get_function_result(p.oid) from pg_proc p
          where p.pronamespace = 'jobs'::regnamespace order by p.proname`,
      ),
    ).toEqual([
      'readiness_figures -> TABLE(lag_seconds integer, dead_jobs integer, worker_seen_seconds integer)',
      `staff_failure -> TABLE(${row}, resolved_at timestamp with time zone, resolved_by uuid)`,
      'staff_failure_resolve -> boolean',
      `staff_failures -> TABLE(${row})`,
      'staff_open_failures -> TABLE(tenant_id uuid, n integer)',
      'staff_queue_figures -> jsonb',
      'staff_workers -> TABLE(id uuid, kind text, queues text[], build text, seen_at timestamp with time zone)',
    ]);
  });

  it('each may be run by its one side, and by no other role and not by PUBLIC', () => {
    const may = rowsOf(
      `select r.rolname || ' ' || replace(p.oid::regprocedure::text, 'jobs.', '')
         from pg_proc p, pg_roles r
        where p.pronamespace = 'jobs'::regnamespace and r.rolname like 'erp\\_%'
          and r.rolname <> 'erp_migrator' and has_function_privilege(r.oid, p.oid, 'EXECUTE')
        order by 1`,
    );
    expect(may.sort()).toEqual(
      [
        ...ADMIN.flatMap((f) => [`erp_admin ${f}`, `erp_ops ${f}`]),
        ...CLIENT.map((f) => `erp_client ${f}`),
      ].sort(),
    );
    expect(
      rowsOf(
        `select p.proname from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
          where p.pronamespace = 'jobs'::regnamespace and a.grantee = 0`,
      ),
    ).toEqual([]);
  });

  it('are refused to the other side, and neither reads a row of the tables itself', async () => {
    const calls = {
      client: ['select * from jobs.readiness_figures()'],
      admin: [
        'select jobs.staff_queue_figures()',
        'select * from jobs.staff_workers(60)',
        'select * from jobs.staff_open_failures()',
        'select * from jobs.staff_failures()',
        `select * from jobs.staff_failure('${randomUUID()}')`,
        `select jobs.staff_failure_resolve('${randomUUID()}', 'retried', '${randomUUID()}')`,
      ],
    };
    for (const role of ['client', 'admin', 'ops'] as const) {
      const side = role === 'client' ? 'client' : 'admin';
      await as(role, async (sql) => {
        for (const [owner, texts] of Object.entries(calls)) {
          for (const text of texts) {
            expect(await codeOf(sql.unsafe(text)), `${role}: ${text}`).toBe(
              owner === side ? 'ok' : DENIED,
            );
          }
        }
        for (const table of ['jobs.due', 'jobs.workers', 'jobs.failures', 'pgboss.job']) {
          expect(await codeOf(sql.unsafe(`select 1 from ${table}`)), `${role} ${table}`).toBe(
            DENIED,
          );
        }
      });
    }
  });

  it('the policy on the pointers is for reading, inside a function that an app role called', async () => {
    expect(
      rowsOf(
        `select polname || ' ' || polcmd::text || ' ' || polroles::regrole[]::text from pg_policy
          where polrelid = 'jobs.due'::regclass and polname = 'due_figures'`,
      ),
    ).toEqual(['due_figures r {erp_migrator}']);
    // The owner's own login sees no pointer, in the table or through its functions; the functions
    // see them for the app roles, though the row security is forced.
    pointer(randomUUID(), '-100 seconds', '-1 hour');
    try {
      await as('migrator', async (sql) => {
        const [own] = await sql`select count(*)::int as n from jobs.due`;
        expect(own?.n).toBe(0);
        const [f] = await sql`select jobs.staff_queue_figures() -> 'due' ->> 'count' as n`;
        expect(f?.n).toBe('0');
      });
      expect((await reader.stats()).due.count).toBe(1);
      near((await readinessFigures('main', { env }))?.lagSeconds ?? 0, 100);
    } finally {
      clear();
    }
  });
});

describe('a login the policy on the pointers does not name', () => {
  // Another login that became the app role: the database lets it run the functions, and they count
  // no pointer for it. No role is created, for the roles of the server are common to all files.
  let other: ReturnType<typeof envFor>;

  beforeAll(() => {
    const asOther = (value: string | undefined, role: string) => {
      const url = new URL(value as string);
      url.username = LOCAL_SUPERUSER.name;
      url.password = LOCAL_SUPERUSER.password;
      url.searchParams.set('role', role);
      return url.toString();
    };
    other = {
      ...env,
      CLIENT_TENANT_DATABASE_URL: asOther(env.CLIENT_TENANT_DATABASE_URL, 'erp_client'),
      ADMIN_TENANT_DATABASE_URL: asOther(env.ADMIN_TENANT_DATABASE_URL, 'erp_admin'),
      // Not the plain erp_ops, so the reach falls back to erp_admin, whose login is another too.
      OPS_TENANT_DATABASE_URL: asOther(env.OPS_TENANT_DATABASE_URL, 'erp_ops'),
    };
  });
  afterAll(async () => {
    for (const role of ['client', 'admin'] as const) {
      await (await openTenantPool('main', role, other)).end({ timeout: 5 });
    }
    clear();
  });

  it('is told that the figures are not known, never that the queue is empty', async () => {
    pointer(randomUUID(), '-200 seconds', '-1 hour');
    // What the functions themselves say to it: no pointer, and no error.
    const pool = await openTenantPool('main', 'admin', other);
    const [said] = await pool`select current_user::text as role, session_user::text as login,
      jobs.staff_queue_figures() -> 'due' ->> 'count' as n`;
    expect({ ...said }).toEqual({ role: 'erp_admin', login: LOCAL_SUPERUSER.name, n: '0' });

    expect(await codeOf(readinessFigures('main', { env: other }))).toBe('QUEUE_FIGURES_LOGIN');
    expect(await codeOf(queueReader('main', { env: other }).stats())).toBe('QUEUE_FIGURES_LOGIN');
    // The failures have no policy: they are counted for whoever may run the function.
    expect((await queueReader('main', { env: other }).failures.openCounts()).total).toBe(0);
  });
});

describe('the figures and the queue on the same rows', () => {
  const [a, b] = [randomUUID(), randomUUID()];
  const workers = { live: randomUUID(), old: randomUUID(), staff: randomUUID() };

  beforeAll(async () => {
    clear();
    const send = (name: 'bulk' | 'pdf' | 'interactive' | 'staff', startAfter?: Date) =>
      queue.send(
        name,
        { v: 1, job: SECRET_JOB, tenantId: a, ref: randomUUID(), n: 0 },
        startAfter ? { startAfter } : {},
      );
    // Ready since 100 s, delayed by an hour, waiting to retry, active, and old ones of `staff`.
    const ready = await send('bulk');
    psql(
      `update pgboss.job set start_after = now() - interval '100 seconds' where id = '${ready}'`,
      db,
    );
    await send('bulk', new Date(Date.now() + 3_600_000));
    const retried = await send('pdf');
    expect((await queue.fetch('pdf')).map((j) => j.id)).toEqual([retried]);
    await queue.fail('pdf', retried as string, { code: 'timeout', message: SECRET_TEXT });
    const active = await send('interactive');
    expect((await queue.fetch('interactive')).map((j) => j.id)).toEqual([active]);
    const staff = await send('staff');
    psql(`update pgboss.job set start_after = now() - interval '9 days' where id = '${staff}'`, db);
    // A pointer of another tenant due 200 s ago, one claimed three times, one with a past time that
    // was written now, one planned for tomorrow.
    pointer(b, '-200 seconds', '-1 hour');
    pointer(a, '-20 seconds', '-1 hour', 3);
    pointer(a, '-126 years', '0 seconds');
    pointer(a, '1 day', '-3 days');
    // More failures than one page of 100; one without a tenant, one of an hour and a minute ago.
    for (let i = 0; i < 101; i++) await failure(a, { failedAt: new Date(Date.now() - i * 20) });
    await failure(b);
    await failure(null, { queue: 'staff' });
    await failure(b, { failedAt: new Date(Date.now() - 61 * 60_000) });
    await queue.failures.resolve(await failure(b), 'discarded', randomUUID());
    const beat = (id: string, kind: 'worker' | 'staff', seconds: number) =>
      queue.beat(
        { id, kind, queues: ['bulk', 'pdf'], build: 'b1' },
        { at: new Date(Date.now() - seconds * 1000) },
      );
    await beat(workers.live, 'worker', 20);
    await beat(workers.old, 'worker', 90_000);
    await beat(workers.staff, 'staff', 600);
  }, 60_000);

  it('gives the same overview', async () => {
    const stats = await expectSameStats();
    const of = (name: string) => stats.queues.find((q) => q.name === name);
    expect(of('bulk')).toMatchObject({ queued: 2, active: 0 });
    near(of('bulk')?.oldestQueuedSeconds ?? 0, 100);
    expect(of('pdf')).toMatchObject({ queued: 1, active: 0 });
    expect(of('interactive')).toMatchObject({ queued: 0, active: 1 });
    expect(stats.due.count).toBe(4);
    near(stats.due.oldestSeconds, 200);
    expect(stats.openFailures).toBe(104);
    expect(stats.workers.map((w) => w.id)).toEqual([workers.live, workers.staff]);
  });

  it('gives the same live workers, for a time and for ids too', async () => {
    const now = new Date(Date.now() - 3_600_000);
    for (const kind of ['worker', 'staff', 'drain'] as const) {
      for (const seconds of [10, 60, 700, 86_400, 100_000]) {
        for (const options of [
          {},
          { now },
          { ids: [workers.old] },
          { ids: [workers.staff.toUpperCase()] },
          { ids: [] },
        ]) {
          const what = `${kind} ${seconds} ${JSON.stringify(options)}`;
          expect(await reader.liveWorker(kind, seconds, options), what).toBe(
            await queue.liveWorker(kind, seconds, options),
          );
        }
      }
    }
    expect(await reader.liveWorker('worker', 60)).toBe(true);
    expect(await reader.liveWorker('staff', 300)).toBe(false);
  });

  it('gives the same counts', async () => {
    for (const ids of [undefined, [a], [a, b], [randomUUID()], []]) {
      expect(await reader.failures.openCounts(ids)).toEqual(await queue.failures.openCounts(ids));
    }
    expect((await reader.failures.openCounts()).total).toBe(104);
    const ago = (seconds: number) => new Date(Date.now() - seconds * 1000);
    for (const since of [
      new Map([
        [a, ago(1)],
        [b, ago(1800)],
      ]),
      new Map([[b, ago(7200)]]),
      new Map<string, Date>(),
    ]) {
      expect(await reader.failures.openCountsSince(since)).toEqual(
        await queue.failures.openCountsSince(since),
      );
    }
    expect(await reader.failures.openCountsSince(new Map([[b, ago(1800)]]))).toEqual(
      new Map([[b, 1]]),
    );
  });

  it('gives the same pages, with the same cursors', async () => {
    for (const filter of [
      {},
      { state: 'open' as const },
      { tenantId: a },
      { state: 'retried' as const },
    ]) {
      for (const limit of [40, 99, 100]) {
        let cursor: string | undefined;
        for (let n = 0; n < 10; n++) {
          const options = { ...filter, limit, ...(cursor ? { cursor } : {}) };
          const page = await reader.failures.list(options);
          expect(page).toEqual(await queue.failures.list(options));
          if (page.nextCursor === null) break;
          cursor = page.nextCursor;
        }
      }
    }
    // Exactly one page of the largest size: there is no next one.
    psql(
      `delete from jobs.failures where id = (select id from jobs.failures where tenant_id = '${a}' limit 1)`,
      db,
    );
    const whole = await reader.failures.list({ tenantId: a, limit: 100 });
    expect([whole.rows.length, whole.nextCursor]).toEqual([100, null]);
    const [first] = whole.rows;
    expect(await reader.failures.get(first?.id as string)).toEqual(
      await queue.failures.get(first?.id as string),
    );
    expect(await reader.failures.get(randomUUID())).toBeNull();
  });

  it('refuses the same arguments', async () => {
    for (const q of [reader, queue]) {
      await expect(q.liveWorker('other' as 'worker', 5)).rejects.toBeInstanceOf(TypeError);
      await expect(q.liveWorker('worker', -1)).rejects.toBeInstanceOf(TypeError);
      await expect(q.failures.list({ limit: 101 })).rejects.toBeInstanceOf(TypeError);
      await expect(q.failures.list({ cursor: 'x' })).rejects.toBeInstanceOf(TypeError);
      await expect(q.failures.get('x')).rejects.toBeInstanceOf(TypeError);
      await expect(q.failures.openCounts(['x'])).rejects.toBeInstanceOf(TypeError);
      await expect(
        q.failures.resolve(randomUUID(), 'open' as 'retried', randomUUID()),
      ).rejects.toBeInstanceOf(TypeError);
    }
  });

  it('readiness: a pointer of any tenant counts, the queue `staff` and an older failure do not', async () => {
    const figures = await readinessFigures('main', { env });
    near(figures?.lagSeconds ?? 0, 200);
    near(figures?.workerSeenSeconds ?? 0, 20);
    // 100 of `a` and one of `b`; not `staff`, not the one of 61 minutes ago, not the discarded one.
    expect(figures?.deadJobs).toBe(101);
    psql('delete from jobs.due', db);
    near((await readinessFigures('main', { env }))?.lagSeconds ?? 0, 100);
  });

  describe('with times that an app role planted', () => {
    // `erp_client` may insert any time and any `tries` for its own tenant: none may take the
    // figures of the whole database away.
    const plant = (runAt: string, createdAt: string, tries = 0) =>
      as('client', (sql) =>
        sql.begin(async (tx) => {
          await tx`select set_config('app.tenant_id', ${a}, true)`;
          await tx`insert into jobs.due (tenant_id, outbox_id, topic, run_at, created_at, tries)
                   values (${a}, ${randomUUID()}, ${SECRET_JOB}, ${runAt}::text::timestamptz,
                           ${createdAt}::text::timestamptz, ${tries})`;
        }),
      );
    const planted = async () => {
      clear();
      await plant('infinity', 'now');
      await plant('now', 'infinity');
      await plant('-infinity', '-infinity');
      // Its time less the leases of its claims lies before the first time PostgreSQL knows.
      await plant('4713-01-02 00:00:00+00 BC', 'now', 2_147_483_647);
    };

    it('jobs.readiness_figures answers, alone and beside a real pointer', async () => {
      await planted();
      near((await readinessFigures('main', { env }))?.lagSeconds ?? -9, 0);
      pointer(b, '-200 seconds', '-1 hour');
      near((await readinessFigures('main', { env }))?.lagSeconds ?? -9, 200);
    });

    it('jobs.staff_queue_figures and stats() answer, and still count every pointer', async () => {
      await planted();
      expect((await expectSameStats()).due.count).toBe(4);
      pointer(b, '-200 seconds', '-1 hour');
      const { due } = await expectSameStats();
      expect(due.count).toBe(5);
      near(due.oldestSeconds, 200);
    });

    it('an age that fits no integer counts as the largest one', async () => {
      clear();
      await plant('4713-01-02 00:00:00+00 BC', '4713-01-02 00:00:00+00 BC');
      expect((await readinessFigures('main', { env }))?.lagSeconds).toBe(2_147_483_647);
      expect((await expectSameStats()).due.oldestSeconds).toBe(2_147_483_647);
    });
  });

  it('readiness: an empty queue and no worker', async () => {
    clear();
    expect(await readinessFigures('main', { env })).toEqual({
      lagSeconds: 0,
      deadJobs: 0,
      workerSeenSeconds: null,
    });
    await expectSameStats();
  });
});

describe('what the functions keep to themselves', () => {
  it('no error text, job, pointer or name of a tenant leaves the functions 1 to 4', async () => {
    clear();
    const tenant = randomUUID();
    const outbox = randomUUID();
    psql(
      `insert into jobs.due (tenant_id, outbox_id, topic, run_at)
       values ('${tenant}', '${outbox}', '${SECRET_JOB}', now() - interval '1 minute')`,
      db,
    );
    await queue.send('bulk', { v: 1, job: SECRET_JOB, tenantId: tenant, ref: outbox, n: 0 });
    const id = await failure(tenant);
    // The data of a job holds identifiers only; whatever else it held would not leave either.
    psql(
      `update pgboss.job set data = data || '{"name": "${SECRET_TENANT}"}' where name = 'bulk'`,
      db,
    );
    const client = await as('client', (sql) =>
      sql.unsafe('select * from jobs.readiness_figures()'),
    );
    const admin = await as('admin', async (sql) => [
      await sql.unsafe('select jobs.staff_queue_figures() as f'),
      await sql.unsafe('select * from jobs.staff_workers(1e9)'),
      await sql.unsafe('select * from jobs.staff_open_failures()'),
    ]);
    const said = JSON.stringify([client, admin]);
    for (const secret of [SECRET_TEXT, SECRET_JOB, SECRET_TENANT, outbox, id]) {
      expect(said).not.toContain(secret);
    }
    // The tenant's id is what function 4 counts by; the client's function gives no id at all.
    expect(JSON.stringify(admin[2])).toContain(tenant);
    expect(JSON.stringify([client, admin[0], admin[1]])).not.toContain(tenant);
    const [figures] = admin[0] as unknown as { f: Record<string, unknown> }[];
    expect(Object.keys(figures?.f ?? {}).sort()).toEqual(['due', 'open_failures', 'queues']);
  });

  it('a page holds at most 100 rows, whatever is asked', async () => {
    clear();
    for (let i = 0; i < 101; i++) await failure(null);
    await as('admin', async (sql) => {
      for (const [page, n] of [
        ['1000000', 100],
        ['100', 100],
        ['3', 3],
        ['0', 0],
        ['-5', 0],
        ['null', 0],
      ] as const) {
        const rows = await sql.unsafe(`select * from jobs.staff_failures(page => ${page})`);
        expect(rows.length, page).toBe(n);
      }
    });
  });

  it('resolve changes only an open row, only to retried or discarded, and nothing else of it', async () => {
    clear();
    const [open, other] = [await failure(null), await failure(null)];
    const [staff, later] = [randomUUID(), randomUUID()];
    const whole = (id: string) => rowsOf(`select f::text from jobs.failures f where id = '${id}'`);
    const before = [whole(open), whole(other)];
    const call = (state: string, by: string) =>
      as('admin', (sql) =>
        sql.unsafe(`select jobs.staff_failure_resolve('${open}', ${state}, ${by}) as changed`),
      ).then((rows) => rows[0]?.changed);
    for (const state of [`'open'`, `'gone'`, `''`, 'null']) {
      expect(await call(state, `'${staff}'`), state).toBe(false);
    }
    expect(await call(`'retried'`, 'null')).toBe(false);
    expect([whole(open), whole(other)]).toEqual(before);

    const was = await queue.failures.get(open);
    expect(await reader.failures.resolve(open, 'retried', staff)).toBe(true);
    const now = await queue.failures.get(open);
    expect(now).toEqual({
      ...was,
      state: 'retried',
      resolvedBy: staff,
      resolvedAt: expect.any(Date),
    });
    for (const state of ['retried', 'discarded'] as const) {
      expect(await reader.failures.resolve(open, state, later)).toBe(false);
    }
    expect(await queue.failures.get(open)).toEqual(now);
    expect(whole(other)).toEqual(before[1]);
  });
});

describe('the reader', () => {
  it('needs no variable of the queue and loads no pg-boss', () => {
    expect(Object.keys(env).filter((name) => name.startsWith('DISPATCH_'))).toEqual([]);
    for (const file of ['queue-figures.ts', 'queue-rows.ts']) {
      const text = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
      expect(text, file).not.toMatch(/DISPATCH_|dispatchConfigured|from 'pg-boss'/);
      const statements = text.split(';').filter((part) => part.includes("from './queue.ts'"));
      expect(statements, file).toHaveLength(1);
      expect(statements[0]?.trim(), file).toMatch(
        /(^|\n)import type \{[^}]*\} from '\.\/queue\.ts'$/,
      );
    }
  });

  it('asks on the pool that serves requests, whose connections close when idle', async () => {
    await reader.failures.openCounts();
    // By the reach of the database, which is erp_ops here.
    const pool = await openTenantPool('main', 'ops', env);
    // A dedicated database without a use hears nothing after this (`newPool`, 3 connections).
    expect(pool.options.idle_timeout).toBe(20);
    const sessions = rowsOf(
      `select usename || ' ' || state from pg_stat_activity
        where datname = '${db}' and usename = 'erp_ops'`,
    );
    expect(sessions.length).toBeGreaterThan(0);
    expect(sessions.length).toBeLessThanOrEqual(pool.options.max);
    expect(new Set(sessions)).toEqual(new Set(['erp_ops idle']));
  });

  it('a read that hangs is ended by the database, and one without a connection is never begun', async () => {
    expect(QUEUE_FIGURES_TIMEOUT_MS).toBe(5_000);
    const holder = postgres(platformUrlFor('migrator', db).toString(), { max: 1 });
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked = () => {};
    const ready = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const lock = holder.begin(async (sql) => {
      await sql.unsafe('lock table jobs.failures in access exclusive mode');
      locked();
      await held;
    });
    try {
      await ready;
      const busy = () =>
        rowsOf(
          `select state from pg_stat_activity
            where datname = '${db}' and usename in ('erp_client', 'erp_admin') and state <> 'idle'`,
        );
      // More than the pool holds: the last ones wait for a connection until their time is over.
      const reads = Array.from({ length: 14 }, () =>
        codeOf(readinessFigures('main', { env, timeoutMs: 400 })),
      );
      const staff = codeOf(queueReader('main', { env, timeoutMs: 400 }).stats());
      const started = Date.now();
      const codes = await Promise.all(reads);
      expect(await staff).toBe('57014');
      expect(Date.now() - started).toBeLessThan(3_000);
      expect(codes.filter((c) => c === '57014')).toHaveLength(10);
      expect(codes.filter((c) => c === 'TIMEOUT')).toHaveLength(4);
      expect(busy()).toEqual([]);
    } finally {
      release();
      await lock;
      await holder.end({ timeout: 5 });
    }
    // The limit was that transaction's alone.
    const pool = await openTenantPool('main', 'client', env);
    const [row] = await pool.unsafe(`select current_setting('statement_timeout') as t`);
    expect(row?.t).not.toMatch(/^(400|3\d\d)ms$/);
    expect(await readinessFigures('main', { env })).not.toBeNull();
  }, 20_000);

  it('a database whose migration is behind is not known: no zero, one log line', async () => {
    const lines: string[] = [];
    vi.spyOn(console, 'warn').mockImplementation((...args) => void lines.push(args.join(' ')));
    const rename = (from: string, to: string) =>
      psql(`alter function jobs.${from} rename to ${to}`, db);
    rename('readiness_figures()', 'later_1');
    rename('staff_open_failures(uuid[], timestamptz[])', 'later_4');
    try {
      expect(await readinessFigures('main', { env })).toBeNull();
      expect(await readinessFigures('main', { env })).toBeNull();
      await expect(reader.failures.openCounts()).rejects.toBeInstanceOf(QueueFiguresMissingError);
      expect(lines).toEqual(['queue.figures_missing {"databaseId":"main"}']);
    } finally {
      rename('later_1()', 'readiness_figures');
      rename('later_4(uuid[], timestamptz[])', 'staff_open_failures');
    }
    expect(await readinessFigures('main', { env })).not.toBeNull();
  });
});
