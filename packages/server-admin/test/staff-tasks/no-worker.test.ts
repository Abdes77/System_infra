// No worker runs and no scheduled call comes (T12HS07a): a staff request is answered through the pass
// it started itself. In the process, the way of every process; or by a call of the own cron route, which
// apps/admin/server/hosted.ts sets when it loads, and which only the configured https address of the
// staff host ever gets, with the secret.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { passByCall, passesEnded, passHere, startPassesBy } from '../../src/staff-tasks/start.ts';
import { ADMIN_TEST_HOST, adminTestApp } from '../../src/testing.ts';
import { runs } from './fixtures/kinds.ts';
import { lines, makeTasks, READ, type Tasks, WORLD_MS, WRITE } from './tasks.ts';

const SECRET = 'no-worker-cron-secret';
const CRON = 'https://admin.erp.test/api/internal/cron?only=staff-tasks';

let t: Tasks;
let owner = '';
let tenantId = '';
let call: ReturnType<Tasks['app']>;
let said: () => string;
/** Every call that left the process, and what answers it. */
let calls: { url: string; init: RequestInit }[] = [];
let answers: (url: string, init: RequestInit) => Promise<Response>;

/** The cron route of the staff API, as another invocation of the hosted function has it. */
const route = (url: string, init: RequestInit) => {
  const app = adminTestApp({ session: null, reachLook: false });
  const { method, headers } = init;
  return app.fetch(new Request(url, { method, headers }));
};

beforeAll(async () => {
  t = await makeTasks('B');
  owner = await t.staff();
  tenantId = await t.tenant();
  call = t.app();
}, WORLD_MS);

beforeEach(async () => {
  said = lines();
  await t.clear();
  t.be(true);
  calls = [];
  answers = route;
  vi.stubGlobal('fetch', (url: unknown, init: RequestInit = {}) => {
    calls.push({ url: String(url), init });
    return answers(String(url), init);
  });
  vi.stubEnv('CRON_SECRET', SECRET);
  vi.stubEnv('APP_DOMAIN', 'erp.test');
  vi.stubEnv('DEPLOY_MODE', undefined);
});

afterAll(async () => {
  startPassesBy(passHere);
  vi.unstubAllGlobals();
  await t?.drop();
}, WORLD_MS);

const answered = async (procedure = WRITE, headers = {}) => {
  expect(await call(owner, procedure, { tenantId }, headers)).toMatchObject({
    status: 200,
    data: { role: 'erp_ops' },
  });
  await passesEnded();
  expect(runs).toHaveLength(1);
};

describe('in the process, what nobody has to set', () => {
  it('the request is answered, and no call leaves, whatever CRON_SECRET says', async () => {
    await answered();
    expect(calls).toEqual([]);
  });

  it('a look at every tenant database belongs to the pass', async () => {
    passHere();
    await passesEnded();
    expect(
      await t.sql('select database_id from platform.staff_reach_use order by database_id'),
    ).toEqual([{ database_id: 'b' }, { database_id: 'main' }]);
  });
});

describe('the hosted function', () => {
  beforeAll(async () => {
    vi.stubEnv('TENANT_SECRETS_KEYS', '');
    await import('../../../../apps/admin/server/hosted.ts');
  });

  it('asks its own cron route, which runs the staff tasks and nothing else', async () => {
    let body: unknown;
    answers = async (url, init) => {
      const res = await route(url, init);
      body = await res.clone().json();
      return res;
    };
    await answered();
    expect(calls).toMatchObject([
      {
        url: CRON,
        init: { method: 'POST', redirect: 'manual', headers: { 'x-cron-secret': SECRET } },
      },
    ]);
    expect(body).toEqual({ staffTasks: { tasks: { done: 1 }, errors: {} } });
  });

  it('a port in APP_DOMAIN, a plain http host or no secret: in the process, no call made', async () => {
    for (const env of [
      { APP_DOMAIN: 'localhost:3100' },
      { APP_DOMAIN: 'erp.test:8443' },
      { APP_DOMAIN: 'localhost' },
      { CRON_SECRET: '' },
    ]) {
      await t.clear();
      vi.stubEnv('APP_DOMAIN', 'erp.test');
      for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
      await answered(READ);
      expect(calls, JSON.stringify(env)).toEqual([]);
    }
  });

  it.each([
    ['fails', () => Promise.reject(new TypeError(`fetch failed ${SECRET}`))],
    ['is refused', async () => new Response(null, { status: 401 })],
    [
      'is sent elsewhere',
      async () => new Response(null, { status: 307, headers: { location: 'https://evil.test' } }),
    ],
  ] as const)('a call that %s: in the process as well', async (_, answer) => {
    answers = answer;
    await answered();
    expect(calls.map((c) => c.url)).toEqual([CRON]);
    expect(said()).toContain('staff tasks: the call for a pass');
    expect(said()).not.toContain(SECRET);
  });

  it('after a call that took until its limit nothing is begun that the function has no time for', async () => {
    const id = await t.queue('write', owner, { tenantId });
    const now = performance.now.bind(performance);
    let later = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now() + later);
    try {
      for (const [took, state] of [
        [25_000, 'queued'],
        [15_000, 'done'],
      ] as const) {
        answers = async () => {
          later += took;
          throw new DOMException('timed out', 'TimeoutError');
        };
        passByCall();
        await passesEnded();
        expect(await t.row(id), String(took)).toMatchObject({ state });
      }
    } finally {
      clock.mockRestore();
    }
    expect(runs).toHaveLength(1);
  });

  it('a forged Host header never gets the secret', async () => {
    await answered(READ, { host: 'evil.test', 'x-forwarded-host': 'evil.test' });
    expect(calls.map((c) => c.url)).toEqual([CRON]);
  });

  it('in test hosting the call goes to ADMIN_HOST, the configured address there, and nowhere else', async () => {
    const env = {
      DEPLOY_MODE: 'test',
      APP_ENV: 'staging',
      TENANT_DOMAIN: 'vercel.app',
      APP_DOMAIN: 'erp-test-app.vercel.app',
      ADMIN_HOST: 'erp-test-admin.vercel.app',
    };
    const was = Object.keys(env).map((name) => [name, process.env[name]] as const);
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    try {
      answers = async () => new Response(null, { status: 200 });
      passByCall();
      await passesEnded();
    } finally {
      for (const [name, value] of was) vi.stubEnv(name, value);
    }
    expect(calls).toMatchObject([
      {
        url: 'https://erp-test-admin.vercel.app/api/internal/cron?only=staff-tasks',
        init: { method: 'POST', redirect: 'manual', headers: { 'x-cron-secret': SECRET } },
      },
    ]);
  });
});

describe('the cron route', () => {
  it('opens to the secret alone, also for the staff tasks', async () => {
    const app = adminTestApp({ session: null });
    expect((await app.get('/api/internal/cron?only=staff-tasks')).status).toBe(401);
  });

  it('takes the tasks that wait in its scheduled call too', async () => {
    await t.queue('write', owner, { tenantId });
    const app = adminTestApp({
      session: null,
      fleetTick: false,
      rolloutTick: false,
      lifecycleTick: false,
      capacityTick: false,
      cronPartsSeams: { databaseIds: async () => [] },
    });
    const ask = async () => {
      const res = await app.fetch(
        new Request(`https://${ADMIN_TEST_HOST}/api/internal/cron`, {
          headers: { 'x-cron-secret': SECRET },
        }),
      );
      return (await res.json()) as Record<string, unknown>;
    };
    expect((await ask()).staffTasks).toEqual({ tasks: { done: 1 }, errors: {} });
    expect(runs).toHaveLength(1);
    expect(await ask()).not.toHaveProperty('staffTasks');
  });
});
