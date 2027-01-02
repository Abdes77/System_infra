// TOBS04: the staff API hands its errors to the one reporter (`reportError` of `@erp/server`):
// the app's `onError`, an error of a staff procedure (the oRPC handler answers it itself) and a
// failed drain of the cron route. The Sentry stand-in is a real `node:http` server on 127.0.0.1;
// nothing stubs `fetch`. Reports are not awaited, so each case waits for the count it expects and
// only then asserts what is absent.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resetReportThrottle } from '@erp/jobs/testing';
import { ORPCError } from '@orpc/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdminApp } from '../../src/app.ts';
import { impl } from '../../src/procedures/base.ts';
import { procedures } from '../../src/procedures/index.ts';

const SECRET = 'admin-report-cron-secret';
const ENVELOPE_PATH = '/api/1/envelope/?sentry_key=k&sentry_version=7';
const session = () => ({ staffId: 'staff-1', roleKey: 'owner', secondFactor: true as const });

interface Frame {
  function: string;
}
interface Envelope {
  url: string;
  body: string;
  event: {
    tags?: { requestId?: string };
    exception: { values: { value: string; stacktrace?: { frames: Frame[] } }[] };
  };
}

const received: { url: string; body: string }[] = [];
let stand: Server;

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
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await new Promise<void>((resolve) => stand.close(() => resolve()));
});
beforeEach(() => {
  resetReportThrottle();
  received.length = 0;
});
afterEach(() => vi.restoreAllMocks());

function envelopes(): Envelope[] {
  return received.map(({ url, body }) => ({
    url,
    body,
    event: JSON.parse(body.split('\n')[2] ?? '{}') as Envelope['event'],
  }));
}
const framesOf = (e: Envelope | undefined): Frame[] =>
  e?.event.exception.values.at(-1)?.stacktrace?.frames ?? [];

function staffProcedureBoom(): never {
  throw new Error('staff procedure broke');
}

const rpcMe = (app: ReturnType<typeof createAdminApp>) =>
  app.fetch(new Request('https://admin.erp.test/api/rpc/staff/me', { method: 'POST' }));

describe('the staff API: onError', () => {
  it('an error no handler answered is a 500, one console line and one envelope with frames', async () => {
    const logged: unknown[][] = [];
    vi.spyOn(console, 'error').mockImplementation((...args) => void logged.push(args));
    const app = createAdminApp({
      getStaffSession: () => session(),
      rolePermissions: () => {
        throw new Error('secret detail');
      },
    });
    const res = await rpcMe(app);
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain('secret detail');
    await vi.waitFor(() => expect(received).toHaveLength(1));
    expect(logged).toHaveLength(1);
    const [envelope] = envelopes();
    expect(envelope?.url).toBe(ENVELOPE_PATH);
    expect(envelope?.event.tags?.requestId).toBe(res.headers.get('x-request-id'));
    expect(framesOf(envelope).length).toBeGreaterThan(0);
  });
});

/** The staff router with `staff.me` replaced by `handler`. */
const routerWith = (handler: Parameters<typeof impl.staff.me.handler>[0]) => {
  const base = procedures as unknown as { staff: object };
  return { ...base, staff: { ...base.staff, me: impl.staff.me.handler(handler) } } as never;
};

describe('the staff API: an error of a staff procedure', () => {
  const router = (handler: () => never) => routerWith(handler);

  it('is a 500 and one envelope whose last frame names the function', async () => {
    const app = createAdminApp({
      getStaffSession: () => session(),
      router: router(() => staffProcedureBoom()),
    });
    const res = await rpcMe(app);
    expect(res.status).toBe(500);
    await vi.waitFor(() => expect(received).toHaveLength(1));
    const [envelope] = envelopes();
    expect(envelope?.event.tags?.requestId).toBe(res.headers.get('x-request-id'));
    expect(framesOf(envelope).at(-1)?.function).toContain('staffProcedureBoom');
    expect(received).toHaveLength(1);
  });

  it('is not reported when it is a 4xx answer', async () => {
    const app = createAdminApp({
      getStaffSession: () => session(),
      router: routerWith(() => {
        throw new ORPCError('NOT_FOUND');
      }),
    });
    const res = await rpcMe(app);
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(received).toHaveLength(0);
  });
});

describe('the staff API: the cron route', () => {
  it('a failed drain is one envelope with frames and none of the error text; the console has the scrubbed error', async () => {
    vi.stubEnv('CRON_SECRET', SECRET);
    const logged: unknown[][] = [];
    vi.spyOn(console, 'error').mockImplementation((...args) => void logged.push(args));
    const app = createAdminApp({
      getStaffSession: () => session(),
      fleetTick: false,
      // T11FS05: the real lifecycle tick would claim deletions of other test files.
      lifecycleTick: false,
      staffTasks: false,
      rolloutTick: false,
      cronDrainSeams: { databaseIds: ['no-such-database'] },
    });
    try {
      const res = await app.fetch(
        new Request('https://admin.erp.test/api/internal/cron', {
          method: 'POST',
          headers: { 'x-cron-secret': SECRET },
        }),
      );
      expect(res.status).toBe(200);
      await vi.waitFor(() => expect(received).toHaveLength(1));
      const [envelope] = envelopes();
      expect(envelope?.event.exception.values[0]?.value).toBe('admin cron: drain failed');
      expect(framesOf(envelope).length).toBeGreaterThan(0);
      expect(envelope?.body).not.toContain('no-such-database');
      const line = logged.find((args) => args[0] === 'admin cron: drain failed');
      expect(line).toBeDefined();
      expect(String(line?.[1])).toContain('no-such-database');
    } finally {
      vi.unstubAllEnvs();
      vi.stubEnv('SENTRY_DSN', `http://k@127.0.0.1:${(stand.address() as AddressInfo).port}/1`);
    }
  });
});

describe('a failing reporter changes no answer', () => {
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => void unhandled.push(reason);
  beforeAll(() => void process.on('unhandledRejection', onUnhandled));
  afterAll(() => void process.off('unhandledRejection', onUnhandled));

  const failures: [string, () => Promise<void> | void][] = [
    [
      'throws',
      () => {
        throw new Error('reporter down');
      },
    ],
    ['rejects', () => Promise.reject(new Error('reporter down'))],
  ];
  for (const [kind, reportError] of failures) {
    it(`a reporter that ${kind}: onError and a procedure error still answer 500`, async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const broken = createAdminApp({
        getStaffSession: () => session(),
        reportError,
        rolePermissions: () => {
          throw new Error('x');
        },
      });
      expect((await rpcMe(broken)).status).toBe(500);
      const procedure = createAdminApp({
        getStaffSession: () => session(),
        reportError,
        router: routerWith(() => staffProcedureBoom()),
      });
      expect((await rpcMe(procedure)).status).toBe(500);
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(unhandled).toEqual([]);
    });
  }
});
