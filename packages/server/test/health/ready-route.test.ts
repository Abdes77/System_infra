// `GET /api/health/ready` (KX1, answers): the status for anyone, the verdict's codes only for
// the holder of CRON_SECRET, `no-store` on every answer, one evaluation per 15 s. And the facts
// behind it (`gatherReadinessFacts`): deadlines that fail closed, the figures of the queue without
// its login (TS6BS14c), the real local database, an unsafe role, and the settings production lacks.
import type { ReadinessFigures } from '@erp/db/queue-figures';
import { closeConnections, unsafeDbEnv } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { gatherReadinessFacts, type ReadinessDeps } from '../../src/health/facts.ts';
import type { ReadinessFacts } from '../../src/health/readiness.ts';
import { readinessRouteWith } from '../../src/routes/health.ts';
import { readinessRoute } from '../../src/routes/index.ts';
import { testApp } from '../../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const SECRET = 'ready-route-test-secret';
const AUTH_SECRET_VALUE = 'ready-route-auth-secret-value';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const good: ReadinessFacts = {
  database: 'ok',
  migrationsPending: 0,
  queueLagSeconds: 0,
  deadJobs: 0,
  missingConfiguration: [],
  signInWithoutAddress: false,
  missingMailSettings: [],
};

function appWith(facts: ReadinessFacts, now: () => number = () => 0) {
  const gather = vi.fn(async () => facts);
  return { app: testApp({ routes: [readinessRouteWith(gather, now)] }), gather };
}

async function ask(app: ReturnType<typeof testApp>, token?: string) {
  const res = await app.fetch(
    new Request('https://anything.erp.test/api/health/ready', {
      headers: token === undefined ? {} : { authorization: `Bearer ${token}` },
    }),
  );
  const text = await res.text();
  return { status: res.status, cacheControl: res.headers.get('cache-control'), text };
}

describe('GET /api/health/ready with a stub gather', () => {
  it('all good with the token answers 200 {status: ready, codes: []}', async () => {
    vi.stubEnv('CRON_SECRET', SECRET);
    const r = await ask(appWith(good).app, SECRET);
    expect(r.status).toBe(200);
    expect(r.text).toBe(JSON.stringify({ status: 'ready', codes: [] }));
    expect(r.cacheControl).toBe('no-store');
  });

  it('all good without the token answers 200 {status: ready}', async () => {
    vi.stubEnv('CRON_SECRET', SECRET);
    const r = await ask(appWith(good).app);
    expect(r.status).toBe(200);
    expect(r.text).toBe(JSON.stringify({ status: 'ready' }));
    expect(r.cacheControl).toBe('no-store');
  });

  const failing: [Partial<ReadinessFacts>, string][] = [
    [{ database: 'unavailable' }, 'database-unavailable'],
    [{ database: 'role-unsafe' }, 'database-role-unsafe'],
    [{ migrationsPending: 1 }, 'migrations-pending'],
    [{ queueLagSeconds: 601 }, 'queue-lag'],
    [{ deadJobs: 51 }, 'jobs-dead'],
    [{ missingConfiguration: ['AUTH_SECRET'] }, 'configuration-missing'],
    [{ signInWithoutAddress: true }, 'client-address-missing'],
    [{ missingMailSettings: ['RESEND_API_KEY'] }, 'mail-missing'],
  ];
  it.each(failing)(
    '%j alone answers 503 with exactly %s for the token holder',
    async (patch, code) => {
      vi.stubEnv('CRON_SECRET', SECRET);
      vi.stubEnv('AUTH_SECRET', AUTH_SECRET_VALUE);
      const { app } = appWith({ ...good, ...patch });
      const holder = await ask(app, SECRET);
      expect(holder.status).toBe(503);
      expect(holder.text).toBe(JSON.stringify({ status: 'not_ready', codes: [code] }));
      expect(holder.cacheControl).toBe('no-store');
      const anonymous = await ask(app);
      expect(anonymous.status).toBe(503);
      expect(anonymous.text).toBe(JSON.stringify({ status: 'not_ready' }));
      expect(anonymous.cacheControl).toBe('no-store');
      for (const text of [holder.text, anonymous.text]) {
        expect(text).not.toContain('AUTH_SECRET');
        expect(text).not.toContain(AUTH_SECRET_VALUE);
        expect(text).not.toContain(SECRET);
      }
    },
  );

  it('a wrong token, an empty one, or an unset CRON_SECRET sees no codes; every answer is no-store', async () => {
    vi.stubEnv('CRON_SECRET', SECRET);
    const { app } = appWith({ ...good, deadJobs: 51 });
    for (const token of ['wrong', `${SECRET}x`, '']) {
      const r = await ask(app, token);
      expect(r.status).toBe(503);
      expect(r.text).toBe(JSON.stringify({ status: 'not_ready' }));
      expect(r.cacheControl).toBe('no-store');
    }
    const viaHeader = await app.fetch(
      new Request('https://anything.erp.test/api/health/ready', {
        headers: { 'x-cron-secret': SECRET },
      }),
    );
    expect(await viaHeader.json()).toEqual({ status: 'not_ready', codes: ['jobs-dead'] });
    vi.stubEnv('CRON_SECRET', '');
    const unset = await ask(app, '');
    expect(unset.text).toBe(JSON.stringify({ status: 'not_ready' }));
  });

  it('20 calls at once gather once; after 15 s it gathers again', async () => {
    let clock = 1_000_000;
    let release: () => void = () => {};
    const gather = vi.fn(
      () => new Promise<ReadinessFacts>((resolve) => (release = () => resolve(good))),
    );
    const app = testApp({ routes: [readinessRouteWith(gather, () => clock)] });
    const calls = Array.from({ length: 20 }, () => ask(app));
    await vi.waitFor(() => expect(gather).toHaveBeenCalledTimes(1));
    release();
    const answers = await Promise.all(calls);
    expect(answers.map((a) => a.status)).toEqual(Array(20).fill(200));
    expect(gather).toHaveBeenCalledTimes(1);
    clock += 14_999;
    expect((await ask(app)).status).toBe(200);
    expect(gather).toHaveBeenCalledTimes(1);
    clock += 1;
    const again = ask(app);
    await vi.waitFor(() => expect(gather).toHaveBeenCalledTimes(2));
    release();
    expect((await again).status).toBe(200);
  });

  it('two apps never share an answer', async () => {
    const a = appWith(good);
    const b = appWith({ ...good, database: 'unavailable' });
    expect((await ask(a.app)).status).toBe(200);
    expect((await ask(b.app)).status).toBe(503);
  });
});

/** The figures of a database where nothing waits and a worker was seen a moment ago. */
const calm: ReadinessFigures = { lagSeconds: 0, deadJobs: 0, workerSeenSeconds: 5 };
/** The seams of the queue: these figures, by database (null: its migrations are behind). */
const figuresOf = (by: Record<string, ReadinessFigures | null>) => ({
  databaseIds: async () => Object.keys(by),
  figures: async (id: string) => by[id] ?? null,
});

/** `env` as a client project has it after go-live: no variable of the queue's login. */
const withoutLogin = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv =>
  Object.fromEntries(Object.entries(env).filter(([name]) => !name.startsWith('DISPATCH_')));

const ok = async () => {};
const never = <T>() => new Promise<T>(() => {});

describe('gatherReadinessFacts with seams', () => {
  it('a role check that never answers gives unavailable within the deadline, no ping, no queue', async () => {
    const ping = vi.fn(ok);
    const figures = vi.fn();
    const started = Date.now();
    const facts = await gatherReadinessFacts({
      checkRole: () => never<void>(),
      ping,
      figures,
      deadlineMs: 50,
    });
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(facts.database).toBe('unavailable');
    expect(facts.queueLagSeconds).toBeNull();
    expect(facts.deadJobs).toBeNull();
    expect(facts.migrationsPending).toBeNull();
    expect(ping).not.toHaveBeenCalled();
    expect(figures).not.toHaveBeenCalled();
  });

  it('a failed ping gives unavailable and null queue facts', async () => {
    const facts = await gatherReadinessFacts({
      checkRole: ok,
      ping: async () => {
        throw new Error('down');
      },
      figures: vi.fn(),
    });
    expect(facts).toMatchObject({ database: 'unavailable', queueLagSeconds: null, deadJobs: null });
  });

  it('figures that never come, or a list that never comes, give null facts within the deadline', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const limits: number[] = [];
    const hangs: Pick<ReadinessDeps, 'databaseIds' | 'figures'>[] = [
      {
        databaseIds: async () => ['main'],
        figures: (_, timeoutMs) => {
          limits.push(timeoutMs);
          return never();
        },
      },
      { databaseIds: () => never(), figures: async () => calm },
    ];
    for (const seams of hangs) {
      error.mockClear();
      const started = Date.now();
      const facts = await gatherReadinessFacts({
        checkRole: ok,
        ping: ok,
        ...seams,
        deadlineMs: 50,
      });
      expect(Date.now() - started).toBeLessThan(2_000);
      expect(facts).toMatchObject({ database: 'ok', queueLagSeconds: null, deadJobs: null });
      expect(error).toHaveBeenCalledTimes(1);
      expect(error.mock.calls[0]?.[0]).toBe('health: queue_unreadable');
    }
    // The database gets the same limit, so its connection comes back when the wait ends
    // (packages/db/test/queue-figures.test.ts).
    expect(limits).toEqual([50]);
  });

  it('the lag is the longest and the dead jobs the sum over the databases; one behind on migrations hides nothing', async () => {
    const seams = { checkRole: ok, ping: ok };
    const main = { ...calm, lagSeconds: 30, deadJobs: 2 };
    const b = { ...calm, lagSeconds: 120, deadJobs: 1 };
    expect(await gatherReadinessFacts({ ...seams, ...figuresOf({ main, b }) })).toMatchObject({
      queueLagSeconds: 120,
      deadJobs: 3,
    });
    expect(await gatherReadinessFacts({ ...seams, ...figuresOf({ main, b: null }) })).toMatchObject(
      { queueLagSeconds: 30, deadJobs: 2 },
    );
    for (const none of [{ main: null }, {}]) {
      expect(await gatherReadinessFacts({ ...seams, ...figuresOf(none) })).toMatchObject({
        queueLagSeconds: null,
        deadJobs: null,
      });
    }
  });

  it('a rejected read gives null for both, logged once and scrubbed', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const facts = await gatherReadinessFacts({
      checkRole: ok,
      ping: ok,
      databaseIds: async () => ['main', 'b'],
      figures: async (id) => {
        if (id === 'b') return { ...calm, lagSeconds: 900 };
        throw new Error('failed for postgres://erp_client:hunter2-password@db.example/erp');
      },
    });
    expect(facts).toMatchObject({ database: 'ok', queueLagSeconds: null, deadJobs: null });
    const logged = error.mock.calls.filter((c) => c[0] === 'health: queue_unreadable');
    expect(logged).toHaveLength(1);
    expect(String(logged[0]?.[1])).not.toContain('hunter2-password');
  });

  it('says whether sign-in requests without an address are counted; unread is null and logged', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const unread = 'health: sign_in_count_unreadable';
    const said = () => error.mock.calls.filter((c) => c[0] === unread).length;
    const figures = () => Promise.reject(new Error('no figures here'));
    const read = (signInWithoutAddress: () => Promise<boolean | null>) =>
      gatherReadinessFacts({
        checkRole: ok,
        ping: ok,
        figures,
        signInWithoutAddress,
        deadlineMs: 50,
      });
    expect((await read(async () => true)).signInWithoutAddress).toBe(true);
    expect((await read(async () => false)).signInWithoutAddress).toBe(false);
    expect(said()).toBe(0);
    expect((await read(() => Promise.reject(new Error('down')))).signInWithoutAddress).toBeNull();
    expect((await read(() => new Promise(() => {}))).signInWithoutAddress).toBeNull();
    expect(said()).toBe(2);
    // The suite is a local run: nothing is counted there, so there is nothing to say.
    const facts = await gatherReadinessFacts({ checkRole: ok, ping: ok, figures });
    expect(facts.signInWithoutAddress).toBeNull();
    expect(said()).toBe(2);
  });

  it("without the queue's login both queue facts are known all the same", async () => {
    const facts = await gatherReadinessFacts({
      checkRole: ok,
      ping: ok,
      ...figuresOf({ main: { lagSeconds: 7, deadJobs: 1, workerSeenSeconds: null } }),
      env: withoutLogin(process.env),
    });
    expect(facts).toMatchObject({ queueLagSeconds: 7, deadJobs: 1, missingConfiguration: [] });
  });

  it('in production a blank AUTH_SECRET is missing: its name is logged, never its value', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const env = {
      ...process.env,
      APP_ENV: 'production',
      AUTH_SECRET: '  ',
      TENANT_SECRETS_KEYS: 'keys-value',
      CRON_SECRET: 'cron-value',
    };
    const facts = await gatherReadinessFacts({
      checkRole: ok,
      ping: ok,
      ...figuresOf({ main: calm }),
      env,
    });
    expect(facts.missingConfiguration).toEqual(['AUTH_SECRET']);
    expect(error).toHaveBeenCalledWith('health: configuration_missing', ['AUTH_SECRET']);
    const all = JSON.stringify(error.mock.calls);
    expect(all).not.toContain('keys-value');
    expect(all).not.toContain('cron-value');
  });

  it('in production every unset setting and a queue nobody serves are missing; outside production none', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const bare = Object.fromEntries(
      Object.entries(process.env).filter(
        ([name]) =>
          !name.startsWith('DISPATCH_') &&
          !['AUTH_SECRET', 'TENANT_SECRETS_KEYS', 'CRON_SECRET', 'APP_ENV'].includes(name),
      ),
    );
    // Neither the login nor a worker in the last 24 hours.
    const nobody = { ...calm, workerSeenSeconds: null };
    const seams = { checkRole: ok, ping: ok, ...figuresOf({ main: nobody }) };
    const hosted = await gatherReadinessFacts({
      ...seams,
      env: { ...bare, VERCEL_ENV: 'production' },
    });
    expect(hosted.missingConfiguration).toEqual([
      'AUTH_SECRET',
      'TENANT_SECRETS_KEYS',
      'CRON_SECRET',
      'job queue',
    ]);
    // With a worker the login is not missed.
    const served = await gatherReadinessFacts({
      ...seams,
      ...figuresOf({ main: calm }),
      env: { ...bare, VERCEL_ENV: 'production' },
    });
    expect(served.missingConfiguration).toEqual([
      'AUTH_SECRET',
      'TENANT_SECRETS_KEYS',
      'CRON_SECRET',
    ]);
    const local = await gatherReadinessFacts({ ...seams, env: { ...bare, APP_ENV: 'test' } });
    expect(local.missingConfiguration).toEqual([]);
  });
});

describe('the file scanner among the settings of the hosted production (repair F5)', () => {
  const seams = { checkRole: ok, ping: ok, ...figuresOf({ main: calm }) };
  const set = {
    ...process.env,
    AUTH_SECRET: 'auth-value',
    TENANT_SECRETS_KEYS: 'keys-value',
    CRON_SECRET: 'cron-value',
    FILES_S3_BUCKET: 'erp-files-production',
  };

  it('with a bucket, an unset, unknown or stand-in FILES_SCAN is missing', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const hosted of [
      { APP_ENV: 'production' },
      { APP_ENV: 'test', VERCEL_ENV: 'production' },
    ]) {
      for (const value of [undefined, '', '  ', 'guard-duty', 'on', 'true', 'eicar']) {
        const env = { ...set, ...hosted, FILES_SCAN: value };
        const facts = await gatherReadinessFacts({ ...seams, env });
        expect(facts.missingConfiguration).toEqual(['FILES_SCAN']);
      }
    }
    expect(error).toHaveBeenCalledWith('health: configuration_missing', ['FILES_SCAN']);
  });

  it('with a bucket and FILES_SCAN=guardduty nothing is missing', async () => {
    const env = { ...set, APP_ENV: 'production', FILES_SCAN: ' GuardDuty ' };
    expect((await gatherReadinessFacts({ ...seams, env })).missingConfiguration).toEqual([]);
  });

  it('without a bucket production stores no file, so the scanner is not asked for', async () => {
    for (const value of [undefined, '', 'eicar', 'on']) {
      const env = { ...set, APP_ENV: 'production', FILES_S3_BUCKET: ' ', FILES_SCAN: value };
      expect((await gatherReadinessFacts({ ...seams, env })).missingConfiguration).toEqual([]);
    }
  });

  it('outside production no scanner setting is missing', async () => {
    for (const value of [undefined, '', 'eicar', 'on']) {
      const env = { ...set, APP_ENV: 'test', VERCEL_ENV: 'preview', FILES_SCAN: value };
      expect((await gatherReadinessFacts({ ...seams, env })).missingConfiguration).toEqual([]);
    }
  });
});

describe('the mail of the sign-in codes on the hosted production (repairs 22)', () => {
  const seams = {
    checkRole: ok,
    ping: ok,
    ...figuresOf({ main: calm }),
    signInCodesByMail: true,
  };
  const set = { ...process.env, RESEND_API_KEY: 're_value', EMAIL_FROM: 'App <mail@example.com>' };
  const missing = async (env: NodeJS.ProcessEnv, more = {}) =>
    (await gatherReadinessFacts({ ...seams, ...more, env })).missingMailSettings;

  it('names what the mail adapter lacks, in the log only, never a value', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const hosted of [
      { APP_ENV: 'production' },
      { APP_ENV: 'test', VERCEL_ENV: 'production' },
    ]) {
      const env = { ...set, ...hosted };
      expect(await missing(env)).toEqual([]);
      for (const none of [undefined, '', '  ']) {
        expect(await missing({ ...env, RESEND_API_KEY: none })).toEqual(['RESEND_API_KEY']);
        expect(await missing({ ...env, EMAIL_FROM: none })).toEqual(['EMAIL_FROM']);
      }
      // The provider's test sender reaches nobody but the owner of its account.
      expect(await missing({ ...env, EMAIL_FROM: 'Test <onboarding@resend.dev>' })).toEqual([
        'EMAIL_FROM',
      ]);
      // A folder is no mail.
      expect(await missing({ ...env, RESEND_API_KEY: '', FAKE_INBOX_DIR: '/tmp/x' })).toEqual([
        'RESEND_API_KEY',
      ]);
    }
    expect(error).toHaveBeenCalledWith('health: mail_missing', ['RESEND_API_KEY']);
    expect(JSON.stringify(error.mock.calls)).not.toMatch(/re_value|example\.com/);
  });

  it('asks for nothing in development and preview, nor where no emailed code signs anybody in', async () => {
    const none = { ...process.env, RESEND_API_KEY: '', EMAIL_FROM: '' };
    expect(await missing({ ...none, APP_ENV: 'development' })).toEqual([]);
    expect(await missing({ ...none, APP_ENV: 'test', VERCEL_ENV: 'preview' })).toEqual([]);
    const production = { ...none, APP_ENV: 'production' };
    expect(await missing(production, { signInCodesByMail: false })).toBeNull();
    expect(await missing(production, { signInCodesByMail: undefined })).toBeNull();
  });

  it('is asked by the client API, whose sign-in always offers the emailed code', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('APP_DOMAIN', 'app.example.com');
    vi.stubEnv('TENANT_DOMAIN', 'example.net');
    vi.stubEnv('RESEND_API_KEY', '');
    vi.stubEnv('CRON_SECRET', SECRET);
    const r = await ask(testApp({ routes: [readinessRoute] }), SECRET);
    expect(r.status, r.text).toBe(503);
    expect((JSON.parse(r.text) as { codes?: string[] }).codes, r.text).toContain('mail-missing');
  }, 20_000);
});

describe('who runs the jobs, named by readiness (TS6BS14c)', () => {
  const production = {
    ...process.env,
    APP_ENV: 'production',
    AUTH_SECRET: 'auth-value',
    TENANT_SECRETS_KEYS: 'keys-value',
    CRON_SECRET: SECRET,
    FILES_S3_BUCKET: '',
  };
  const seen = (workerSeenSeconds: number | null) => ({ ...calm, workerSeenSeconds });
  const answer = async (env: NodeJS.ProcessEnv, by: Record<string, ReadinessFigures | null>) => {
    vi.stubEnv('CRON_SECRET', SECRET);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const gather = () => gatherReadinessFacts({ checkRole: ok, ping: ok, ...figuresOf(by), env });
    const app = testApp({ routes: [readinessRouteWith(gather)] });
    const [holder, anyone] = [await ask(app, SECRET), await ask(app)];
    expect(anyone.text).toBe(JSON.stringify({ status: JSON.parse(holder.text).status }));
    return JSON.parse(holder.text);
  };
  const ready = { status: 'ready', codes: [] };
  const missing = { status: 'not_ready', codes: ['configuration-missing'] };
  const byCron = { ...ready, notes: ['jobs-by-cron'] };
  const loginLeft = { ...ready, notes: ['dispatch-login-left'] };

  it('with the login: jobs-by-cron without a worker in 5 minutes, dispatch-login-left beside a living one', async () => {
    for (const gone of [null, 301, 90_000]) {
      expect(await answer(production, { main: seen(gone) }), `${gone}`).toEqual(byCron);
    }
    expect(await answer(production, { main: seen(300) })).toEqual(loginLeft);
    // The cron still stands in for one of two databases, so the login may not go yet.
    expect(await answer(production, { main: seen(1), b: seen(null) })).toEqual(byCron);
    expect(await answer(production, {})).toEqual(byCron);
  });

  it('without the login: ready while a worker was seen in 24 hours, else the job queue is missing', async () => {
    const env = withoutLogin(production);
    for (const at of [0, 301, 86_400]) {
      expect(await answer(env, { main: seen(at) }), `${at}`).toEqual(ready);
    }
    expect(await answer(env, { main: seen(null), b: seen(10) })).toEqual(ready);
    for (const by of [{ main: seen(null) }, { main: seen(86_401) }, {}]) {
      expect(await answer(env, by)).toEqual(missing);
    }
  });

  it('the key ring of a regional project is no login: without a worker its job queue is missing', async () => {
    const env = {
      ...withoutLogin(production),
      APP_REGION: 'na',
      DATABASE_SECRET_KEYS: `k1:${Buffer.alloc(32, 7).toString('base64')}`,
    };
    expect(await answer(env, { na1: seen(null) })).toEqual(missing);
    expect(await answer(env, { na1: seen(10) })).toEqual(ready);
  });

  it('the key ring of the queue in a client project is named, whether a worker lives or not', async () => {
    const ring = { DATABASE_DISPATCH_SECRET_KEYS: `k1:${Buffer.alloc(32, 9).toString('base64')}` };
    const without = { ...withoutLogin(production), ...ring };
    for (const at of [10, 400]) {
      expect(await answer(without, { main: seen(at) }), `${at}`).toEqual(loginLeft);
    }
    expect(await answer(without, { main: null })).toEqual(loginLeft);
    expect(await answer({ ...production, ...ring }, { main: seen(null) })).toEqual({
      ...ready,
      notes: ['jobs-by-cron', 'dispatch-login-left'],
    });
    // It is no login: in a regional project nobody runs the jobs by it.
    expect(await answer({ ...without, APP_REGION: 'na' }, { na1: seen(null) })).toEqual({
      ...missing,
      notes: ['dispatch-login-left'],
    });
    expect(
      await answer({ ...without, DATABASE_DISPATCH_SECRET_KEYS: ' ' }, { main: seen(10) }),
    ).toEqual(ready);
  });

  it('what is not known is neither missing nor a note', async () => {
    for (const env of [production, withoutLogin(production)]) {
      expect(await answer(env, { main: null })).toEqual(ready);
      expect(await answer(env, { main: seen(null), b: null })).toEqual(ready);
    }
  });

  it('a login left for a further database alone is named too', async () => {
    const [name, value] = Object.entries(process.env).find(([n]) => n.startsWith('DISPATCH_')) ?? [
      '',
      '',
    ];
    expect(name).not.toBe('');
    const env = { ...withoutLogin(production), [`${name}_B`]: value };
    expect(await answer(env, { main: seen(1), b: seen(1) })).toEqual(loginLeft);
  });

  it('outside production neither note is given and nothing is missing', async () => {
    const local = { ...production, APP_ENV: 'test', VERCEL_ENV: undefined };
    for (const env of [local, withoutLogin(local)]) {
      for (const at of [null, 1]) expect(await answer(env, { main: seen(at) })).toEqual(ready);
    }
  });
});

describe('gatherReadinessFacts on the local database', () => {
  it('the real facts: database ok, migrations unknown, numbers for the queue', {
    timeout: 30_000,
  }, async () => {
    const facts = await gatherReadinessFacts();
    expect(facts.database).toBe('ok');
    expect(facts.migrationsPending).toBeNull();
    expect(typeof facts.queueLagSeconds).toBe('number');
    expect(typeof facts.deadJobs).toBe('number');
    expect(facts.missingConfiguration).toEqual([]);
  });

  it("under unsafeDbEnv('superuser'): role-unsafe and null queue facts", {
    timeout: 30_000,
  }, async () => {
    for (const [name, value] of Object.entries(unsafeDbEnv('superuser'))) vi.stubEnv(name, value);
    const figures = vi.fn();
    const facts = await gatherReadinessFacts({ figures });
    expect(facts.database).toBe('role-unsafe');
    expect(facts.queueLagSeconds).toBeNull();
    expect(facts.deadJobs).toBeNull();
    expect(figures).not.toHaveBeenCalled();
  });
});
