// F-07, F-08 and F-09 (docs/security/findings.json), the staff API: every answer carries nosniff,
// DENY and no-referrer; a state-changing call whose origin is another hostname (a tenant host)
// answers 403 before the gate; a body of more than 2 MB answers 413 and no handler runs.
import { describe, expect, it, vi } from 'vitest';
import { createAdminApp } from '../../src/app.ts';

const ADMIN = 'https://admin.erp.test';
const LIMIT = 2 * 1024 * 1024;

function counting() {
  const sessions: Request[] = [];
  const app = createAdminApp({
    getStaffSession: (request) => {
      sessions.push(request);
      return { staffId: 'staff-1', roleKey: 'owner', secondFactor: true as const };
    },
  });
  return { app, sessions };
}

const rpc = (headers: Record<string, string> = {}, body = '{}'): Request =>
  new Request(`${ADMIN}/api/rpc/staff/me`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body,
  });

describe('F-07: headers of the staff API', () => {
  it('F-07: GET /api/health, an unknown path and a refused call carry nosniff, DENY and no-referrer', async () => {
    const { app } = counting();
    const answers = [
      await app.fetch(new Request(`${ADMIN}/api/health`)),
      await app.fetch(new Request(`${ADMIN}/api/nothing-here`)),
      await createAdminApp({ getStaffSession: () => null }).fetch(rpc()),
    ];
    expect(answers[1]?.status).toBe(404);
    expect(answers[2]?.status).toBe(401);
    for (const res of answers) {
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('x-frame-options')).toBe('DENY');
      expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    }
  });
});

describe('F-08: the staff API checks the origin of state-changing calls', () => {
  it('F-08: a POST whose origin is a tenant host answers 403 and nothing else runs', async () => {
    const { app, sessions } = counting();
    for (const origin of ['https://acme.erp.test', 'https://app.erp.test:3000', 'null']) {
      const res = await app.fetch(rpc({ origin }));
      expect([origin, res.status]).toEqual([origin, 403]);
      expect(((await res.json()) as { json: { code: string } }).json.code).toBe('FORBIDDEN');
    }
    expect(sessions).toEqual([]);
  });

  it('F-08: its own origin (any port) and no origin pass to the gate', async () => {
    const { app, sessions } = counting();
    expect((await app.fetch(rpc({ origin: ADMIN }))).status).toBe(200);
    expect((await app.fetch(rpc({ origin: 'http://admin.erp.test:3101' }))).status).toBe(200);
    expect((await app.fetch(rpc())).status).toBe(200);
    expect(sessions).toHaveLength(3);
  });
});

describe('SR-7: a procedure of the staff API answers POST only', () => {
  it('SR-7: every other method answers 404 before the gate, with or without an origin', async () => {
    const { app, sessions } = counting();
    for (const method of ['HEAD', 'GET', 'OPTIONS', 'PUT', 'PATCH', 'DELETE']) {
      for (const path of ['staff/me', 'isolation/run']) {
        const res = await app.fetch(new Request(`${ADMIN}/api/rpc/${path}`, { method }));
        expect([method, path, res.status]).toEqual([method, path, 404]);
      }
    }
    expect(sessions).toEqual([]);
    expect((await app.fetch(rpc())).status).toBe(200);
  });
});

describe('F-09: the staff API limits request bodies to 2 MB', () => {
  it('F-09: 2 MB plus one byte answers 413 and no handler runs; 100 kB reaches the gate', async () => {
    const { app, sessions } = counting();
    const filler = (size: number) => JSON.stringify({ json: { x: 'x'.repeat(size - 17) } });
    const big = filler(LIMIT + 1);
    expect(big.length).toBe(LIMIT + 1);
    const res = await app.fetch(rpc({}, big));
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({
      json: {
        defined: false,
        code: 'PAYLOAD_TOO_LARGE',
        status: 413,
        message: 'Request too large',
      },
      meta: [],
    });
    expect(sessions).toEqual([]);
    const signIn = await app.fetch(
      new Request(`${ADMIN}/api/auth/sign-in/email-otp`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: big,
      }),
    );
    expect(signIn.status).toBe(413);
    const small = await app.fetch(rpc({}, filler(100 * 1024)));
    expect(small.status).toBe(200);
    expect(sessions).toHaveLength(1);
    vi.restoreAllMocks();
  });
});
