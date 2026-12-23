// TOBS04: every process hands its errors to the one reporter (`reportError`). The Sentry stand-in
// is a real `node:http` server on 127.0.0.1; nothing stubs `fetch` and no test passes a reporter.
// Reports are not awaited, so each case waits for the count it expects and only then asserts what
// is absent. The last block reads the entry file of every process and fails the day one of them
// stops using the reporter.
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import { configureJobs } from '@erp/jobs';
import { resetJobs, resetReportThrottle } from '@erp/jobs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CronJob } from '../../src/cron.ts';
import { impl } from '../../src/procedures/base.ts';
import { procedures } from '../../src/procedures/index.ts';
import { CRON_CURSOR, cronRoute } from '../../src/routes/cron.ts';
import { seedTenant, testApp } from '../../src/testing.ts';
import { unique } from './support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  resetJobs();
  configureJobs({});
  vi.restoreAllMocks();
});

interface Frame {
  function: string;
}
interface Envelope {
  url: string;
  body: string;
  event: {
    tags?: { requestId?: string };
    exception: { values: { type: string; value: string; stacktrace?: { frames: Frame[] } }[] };
  };
}

const received: { url: string; body: string }[] = [];
let stand: Server;
const SECRET = 'one-reporter-cron-secret';
const ENVELOPE_PATH = '/api/1/envelope/?sentry_key=k&sentry_version=7';

beforeAll(async () => {
  stand = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      if (req.method === 'POST') {
        received.push({ url: req.url ?? '', body: Buffer.concat(chunks).toString('utf8') });
      }
      res.statusCode = 200;
      res.end('{}');
    });
  });
  await new Promise<void>((resolve) => stand.listen(0, '127.0.0.1', resolve));
  const { port } = stand.address() as AddressInfo;
  vi.stubEnv('SENTRY_DSN', `http://k@127.0.0.1:${port}/1`);
  vi.stubEnv('CRON_SECRET', SECRET);
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await new Promise<void>((resolve) => stand.close(() => resolve()));
});
beforeEach(() => {
  resetReportThrottle();
  received.length = 0;
});

/** The envelopes received so far, parsed (the third line of an envelope is the event). */
function envelopes(): Envelope[] {
  return received.map(({ url, body }) => ({
    url,
    body,
    event: JSON.parse(body.split('\n')[2] ?? '{}') as Envelope['event'],
  }));
}
const messagesOf = (e: Envelope): string => e.event.exception.values.map((v) => v.value).join('\n');
const framesOf = (e: Envelope): Frame[] =>
  e.event.exception.values.at(-1)?.stacktrace?.frames ?? [];

function plantedBoom(): never {
  throw new TypeError('hono handler broke');
}
function plantedProcedureBoom(): never {
  throw new Error('procedure handler broke');
}

describe('the client API reports through the one reporter', () => {
  it('Hono: an error no handler answered is one envelope with the request id and frames', async () => {
    const app = testApp({
      routes: [
        {
          name: 'boom',
          stage: 'open',
          mount: (a) =>
            a.get('/api/boom', () => {
              plantedBoom();
            }),
        },
      ],
    });
    const res = await app.fetch(new Request('https://x.erp.test/api/boom'));
    expect(res.status).toBe(500);
    await vi.waitFor(() => expect(received).toHaveLength(1));
    const [envelope] = envelopes();
    expect(envelope?.url).toBe(ENVELOPE_PATH);
    expect(envelope?.event.tags?.requestId).toBe(res.headers.get('x-request-id'));
    expect(framesOf(envelope as Envelope).at(-1)?.function).toContain('plantedBoom');
    expect(received).toHaveLength(1);
  });

  it('oRPC: an error of a procedure handler is one envelope with frames', async () => {
    const router = {
      ...procedures,
      branding: {
        get: impl.branding.get.handler(() => {
          plantedProcedureBoom();
        }),
      },
    };
    const tenant = await seedTenant({
      subdomain: unique('t'),
      plan: 'standard',
      users: [`${unique('owner')}@example.test`],
    });
    const app = testApp({ router: router as never });
    const res = await app.fetch(
      new Request(`https://${tenant.host}/api/rpc/branding/get`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      }),
    );
    expect(res.status).toBe(500);
    await vi.waitFor(() => expect(received).toHaveLength(1));
    const [envelope] = envelopes();
    expect(envelope?.url).toBe(ENVELOPE_PATH);
    expect(envelope?.event.tags?.requestId).toBe(res.headers.get('x-request-id'));
    expect(framesOf(envelope as Envelope).at(-1)?.function).toContain('plantedProcedureBoom');
    expect(received).toHaveLength(1);
  });
});

describe('the cron route reports through the one reporter', () => {
  const planted = `Planted${newId().replaceAll('-', '')}`;
  const jobName = `plantedjob${newId().replaceAll('-', '').slice(-10)}`;
  let tenants: TestTenant[] = [];
  beforeAll(async () => {
    for (let i = 0; i < 3; i++) tenants.push(await createTestTenant());
  });
  afterAll(async () => {
    for (const t of tenants) await purgeTenant(t.tenantId);
    tenants = [];
  });

  it('a failed drain and three failing tenants are two envelopes, without the planted value', async () => {
    const mine = new Set(tenants.map((t) => t.tenantId));
    const job: CronJob = {
      name: jobName,
      async run(tenantId) {
        if (mine.has(tenantId)) throw new TypeError(`bad value ${planted} of ${tenantId}`);
      },
    };
    const app = testApp({
      routes: [
        cronRoute({
          cursor: `${CRON_CURSOR}.test-one-reporter-${newId()}`,
          drain: async () => {
            throw new Error(`drain broke ${planted}`);
          },
          jobs: [job],
        }),
      ],
    });
    const call = () =>
      app.fetch(
        new Request('https://app.erp.test/api/internal/cron', {
          method: 'POST',
          headers: { 'x-cron-secret': SECRET },
        }),
      );
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const first = await call();
      expect(first.status).toBe(200);
      await vi.waitFor(() => expect(received).toHaveLength(2));
      const all = envelopes();
      const drain = all.filter((e) => messagesOf(e) === 'cron: drain failed');
      const sweep = all.filter(
        (e) => messagesOf(e) === `cron job ${jobName} failed (error) for 3 tenants`,
      );
      expect(drain).toHaveLength(1);
      expect(sweep).toHaveLength(1);
      expect(framesOf(sweep[0] as Envelope).length).toBeGreaterThan(0);
      for (const { body } of received) {
        expect(body).not.toContain(planted);
        for (const t of tenants) expect(body).not.toContain(t.tenantId);
      }
      // A second call within the window sends nothing new.
      const second = await call();
      expect(second.status).toBe(200);
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(received).toHaveLength(2);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('the entry of every process uses the one reporter', () => {
  const root = fileURLToPath(new URL('../../../../', import.meta.url));
  const read = (file: string): string => readFileSync(`${root}${file}`, 'utf8');
  /** The text of the file without comment lines. */
  const code = (file: string): string =>
    read(file)
      .split('\n')
      .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
      .join('\n');
  /** The text of the call `name(` up to its closing parenthesis. */
  const callOf = (file: string, name: string): string => {
    const text = code(file);
    const start = text.indexOf(`${name}(`);
    expect(start, `${file} calls ${name}(`).toBeGreaterThanOrEqual(0);
    let depth = 0;
    for (let i = start + name.length; i < text.length; i++) {
      if (text[i] === '(') depth++;
      if (text[i] === ')' && --depth === 0) return text.slice(start, i + 1);
    }
    throw new Error(`${file}: the call of ${name} does not end`);
  };
  const before = (file: string, first: string, second: string): void => {
    const text = code(file);
    const a = text.indexOf(first);
    const b = text.indexOf(second);
    expect(a, `${file} has ${first}`).toBeGreaterThanOrEqual(0);
    expect(b, `${file} has ${second}`).toBeGreaterThanOrEqual(0);
    expect(a, `${file}: ${first} comes before ${second}`).toBeLessThan(b);
  };

  it('apps/client/server/index.ts calls createApp( with no reportError key', () => {
    expect(callOf('apps/client/server/index.ts', 'createApp')).not.toContain('reportError');
  });
  it('apps/admin/server/index.ts calls createAdminApp( with no reportError key', () => {
    expect(callOf('apps/admin/server/index.ts', 'createAdminApp')).not.toContain('reportError');
  });
  it('apps/worker/src/main.ts registers the jobs, then starts the worker and stops on signal', () => {
    before('apps/worker/src/main.ts', 'registerServerJobs()', 'startWorker(');
    before('apps/worker/src/main.ts', 'startWorker(', 'stopOnSignal(');
  });
  it('apps/admin/server/worker.ts registers the staff jobs, then starts the worker and stops on signal', () => {
    before('apps/admin/server/worker.ts', 'registerStaffJobs()', 'startWorker(');
    before('apps/admin/server/worker.ts', 'startWorker(', 'stopOnSignal(');
  });
  it('packages/server/src/routes/cron.ts calls registerServerJobs() before drainOnce(', () => {
    before('packages/server/src/routes/cron.ts', 'registerServerJobs()', 'drainOnce(');
  });
  it('packages/server-admin/src/app.ts calls registerStaffJobs() before drainOnce(', () => {
    before('packages/server-admin/src/app.ts', 'registerStaffJobs()', 'drainOnce(');
  });
});
