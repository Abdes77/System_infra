// TENANT_MOVING (TS6AS07, docs/design/part-30.md 2.4 and 4.1): a tenant whose database refuses the
// request (`read_only`, `incoming`, `restored`, `moved`) gets 503 `TENANT_MOVING` with
// `{ retryAfterSeconds: 30 }` and `Retry-After: 30` from every path (the handler, item 8, a route),
// never reported; `DatabaseMismatchError` stays the internal error, is reported and logs one
// `db.mismatch` line of database ids. Each case sets the hosting row of its own tenant only.
import {
  DatabaseMismatchError,
  TenantMovedError,
  TenantMovingError,
  TenantNotHostedError,
} from '@erp/db';
import { withConn } from '@erp/db/testing';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { impl } from '../../src/procedures/base.ts';
import { procedures } from '../../src/procedures/index.ts';
import { seedTenant, signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { seedPlan, unique } from './support.ts';

let tenantId = '';
let host = '';
let session: TestSession;

beforeAll(async () => {
  const email = `${unique('owner')}@example.test`;
  const tenant = await seedTenant({
    subdomain: unique('mv'),
    plan: await seedPlan(['core', 'notifications.inbox']),
    users: [email],
  });
  tenantId = tenant.tenantId;
  host = tenant.host;
  session = await signInAs(email, host);
});

/** Sets the hosting row of the file's tenant (null removes it), as the move tools do. */
async function setState(state: string | null, movedTo: string | null = null): Promise<void> {
  await withConn('migrator', 'tenant', (c) =>
    c.query('select hosting.set_state($1::uuid, $2::text, $3::text)', [tenantId, state, movedTo]),
  );
}

afterEach(async () => {
  vi.restoreAllMocks();
  await setState(null);
});

interface Reported {
  error: unknown;
}

function post(app: ReturnType<typeof testApp>, procedure: string, input: unknown = {}) {
  return app.fetch(
    new Request(`https://${host}/api/rpc/${procedure.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: `https://${host}`,
        cookie: session.cookie,
      },
      body: JSON.stringify({ json: input }),
    }),
  );
}

async function expectMoving(res: Response): Promise<void> {
  const text = await res.text();
  expect(res.status, text).toBe(503);
  expect(res.headers.get('retry-after')).toBe('30');
  const body = JSON.parse(text) as { json: { code: string; defined: boolean; data: unknown } };
  expect(body.json.code).toBe('TENANT_MOVING');
  expect(body.json.defined).toBe(true);
  expect(body.json.data).toEqual({ retryAfterSeconds: 30 });
}

describe('a tenant its database refuses (TS6AS07)', () => {
  it('answers TENANT_MOVING for a read of a restored tenant, before the handler, not reported', async () => {
    const reported: Reported[] = [];
    let ran = false;
    const router = {
      ...procedures,
      me: {
        ...procedures.me,
        get: impl.me.get.handler(() => {
          ran = true;
          throw new Error('not reached');
        }),
      },
    };
    const app = testApp({
      router: router as never,
      reportError: (error) => void reported.push({ error }),
    });
    await setState('restored');
    await expectMoving(await post(app, 'me.get'));
    expect(ran).toBe(false);
    expect(reported).toEqual([]);

    // The same through the real handlers.
    const real = testApp({ reportError: (error) => void reported.push({ error }) });
    await expectMoving(await post(real, 'me.get'));
    expect(reported).toEqual([]);
  });

  it('answers TENANT_MOVING for a change of a read_only tenant, which still reads', async () => {
    const reported: Reported[] = [];
    const app = testApp({ reportError: (error) => void reported.push({ error }) });
    await setState('read_only');
    const read = await post(app, 'notifications.list');
    expect(read.status, await read.clone().text()).toBe(200);
    expect(read.headers.get('retry-after')).toBeNull();

    await expectMoving(await post(app, 'notifications.markRead', { all: true, read: true }));
    expect(reported).toEqual([]);
  });

  it('answers TENANT_MOVING for an incoming tenant and for a moved tenant whose route is unchanged', async () => {
    const reported: Reported[] = [];
    const app = testApp({ reportError: (error) => void reported.push({ error }) });
    await setState('incoming');
    await expectMoving(await post(app, 'notifications.list'));
    await setState('moved', 'elsewhere');
    await expectMoving(await post(app, 'notifications.list'));
    await expectMoving(await post(app, 'notifications.markRead', { all: true, read: true }));
    expect(reported).toEqual([]);
  });

  it('answers TENANT_MOVING for a refusal thrown inside a handler, in all three kinds', async () => {
    const reported: Reported[] = [];
    let mode: 'moved' | 'moving' | 'not_hosted' = 'moved';
    const router = {
      ...procedures,
      branding: {
        get: impl.branding.get.handler(() => {
          if (mode === 'moved') throw new TenantMovedError(tenantId, 'a', 'b');
          if (mode === 'moving') throw new TenantMovingError(tenantId, 'a');
          throw new TenantNotHostedError(tenantId, 'a');
        }),
      },
    };
    const app = testApp({
      router: router as never,
      reportError: (error) => void reported.push({ error }),
    });
    for (mode of ['moved', 'moving', 'not_hosted'] as const) {
      await expectMoving(await post(app, 'branding.get'));
    }
    expect(reported).toEqual([]);
  });

  it('answers a refusal raised outside a procedure (a route) the same way', async () => {
    const reported: Reported[] = [];
    const app = testApp({
      reportError: (error) => void reported.push({ error }),
      routes: [
        {
          name: 'moving',
          stage: 'open',
          mount: (a) =>
            a.get('/api/moving', () => {
              throw new TenantMovingError(tenantId, 'a');
            }),
        },
      ],
    });
    const res = await app.fetch(new Request('https://x.erp.test/api/moving'));
    await expectMoving(res);
    expect(reported).toEqual([]);
  });

  it('keeps a database mismatch the internal error, reported once, with one log line of ids', async () => {
    const reported: Reported[] = [];
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const router = {
      ...procedures,
      branding: {
        get: impl.branding.get.handler(() => {
          throw new DatabaseMismatchError('routed-db', 'own-db');
        }),
      },
    };
    const app = testApp({
      router: router as never,
      reportError: (error) => void reported.push({ error }),
      routes: [
        {
          name: 'mismatch',
          stage: 'open',
          mount: (a) =>
            a.get('/api/mismatch', () => {
              throw new DatabaseMismatchError('routed-db', 'own-db');
            }),
        },
      ],
    });

    const res = await post(app, 'branding.get');
    expect(res.status).toBe(500);
    expect(res.headers.get('retry-after')).toBeNull();
    expect(reported).toHaveLength(1);
    expect(reported[0]?.error).toBeInstanceOf(DatabaseMismatchError);
    const lines = log.mock.calls.map((call) => call.join(' ')).filter((l) => l.startsWith('db.'));
    expect(lines).toEqual(['db.mismatch {"routed":"routed-db","own":"own-db"}']);

    log.mockClear();
    const route = await app.fetch(new Request('https://x.erp.test/api/mismatch'));
    expect(route.status).toBe(500);
    expect(reported).toHaveLength(2);
    expect(log.mock.calls.map((call) => call.join(' ')).filter((l) => l.startsWith('db.'))).toEqual(
      ['db.mismatch {"routed":"routed-db","own":"own-db"}'],
    );
  });
});
