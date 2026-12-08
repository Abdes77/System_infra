// The hosting cron calls with GET and `Authorization: Bearer <CRON_SECRET>`.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { cronRoute } from '../../src/routes/cron.ts';
import { testApp } from '../../src/testing.ts';

const SECRET = 'cron-bearer-secret';
const HOST = `app.${process.env.APP_DOMAIN ?? 'erp.test'}`;

beforeAll(() => {
  vi.stubEnv('CRON_SECRET', SECRET);
});
afterAll(() => {
  vi.unstubAllEnvs();
});

const call = (headers: Record<string, string>, method = 'GET') =>
  testApp({ routes: [cronRoute({ drain: false, jobs: [] })] }).fetch(
    new Request(`https://${HOST}/api/internal/cron`, { method, headers }),
  );

describe('cron route, bearer form', () => {
  it('accepts GET with the bearer secret', async () => {
    expect((await call({ authorization: `Bearer ${SECRET}` })).status).toBe(200);
  });
  it('accepts POST with the bearer secret', async () => {
    expect((await call({ authorization: `Bearer ${SECRET}` }, 'POST')).status).toBe(200);
  });
  it('refuses a wrong bearer and no header', async () => {
    expect((await call({ authorization: 'Bearer nope' })).status).toBe(401);
    expect((await call({})).status).toBe(401);
  });
});
