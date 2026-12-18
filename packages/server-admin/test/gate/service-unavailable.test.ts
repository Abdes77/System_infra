// `SERVICE_UNAVAILABLE` in the staff API (docs/design/part-31.md 2.10), the client API's answer:
// a connection failure of the database inside a staff procedure (`staffRoles.list` reads
// `staff.roles`) and in the gate before it (the role's permissions are read from the table) is a
// 503 with `{ retryAfterSeconds: 60 }` and `Retry-After: 60`. The staff role's platform URL names
// a closed port, so the failures are the driver's own ECONNREFUSED.
import { createServer } from 'node:net';
import { dbUrlEnv } from '@erp/db/testing';
import { adminTestApp } from '@erp/server-admin/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
});

/** Points the staff role's platform URL at a local port nothing listens on. */
async function refuseStaffDatabase(): Promise<void> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  await new Promise<void>((resolve) => server.close(() => resolve()));
  const env = dbUrlEnv('platform', { url: `postgres://erp_admin:x@127.0.0.1:${port}/x` }, 'admin');
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
}

const quiet = { reportError: () => {} };

async function expectUnavailable(res: Response): Promise<void> {
  const text = await res.text();
  expect(res.status, text).toBe(503);
  expect(res.headers.get('retry-after')).toBe('60');
  expect((JSON.parse(text) as { json: unknown }).json).toEqual({
    defined: true,
    code: 'SERVICE_UNAVAILABLE',
    status: 503,
    message: 'Service briefly unavailable',
    data: { retryAfterSeconds: 60 },
  });
  expect(text).not.toMatch(/postgres|127\.0\.0\.1|ECONN/i);
}

const call = (app: ReturnType<typeof adminTestApp>, path: string): Promise<Response> =>
  app.fetch(
    new Request(`https://admin.erp.test/api/rpc/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    }),
  );

describe('SERVICE_UNAVAILABLE in the staff API', () => {
  it('a staff procedure that cannot reach the database', async () => {
    const app = adminTestApp({
      ...quiet,
      session: { staffId: 'staff-svc', roleKey: 'svc', secondFactor: true },
      rolePermissions: () => ['staff.manage'],
    });
    expect((await call(app, 'staffRoles/list')).status).toBe(200);
    await refuseStaffDatabase();
    await expectUnavailable(await call(app, 'staffRoles/list'));
  });

  it('the gate that cannot read the role of the session', async () => {
    await refuseStaffDatabase();
    // A role key no earlier request cached: the gate reads `staff.roles`.
    const roleKey = `svc-${crypto.randomUUID()}`;
    const app = adminTestApp({
      ...quiet,
      session: { staffId: 'staff-svc', roleKey, secondFactor: true },
    });
    await expectUnavailable(await call(app, 'staffRoles/list'));
  });
});
