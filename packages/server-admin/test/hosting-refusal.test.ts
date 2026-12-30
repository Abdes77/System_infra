// TENANT_MOVING in the staff API (TS6AS07, docs/design/part-30.md 2.4 and 4.1): a staff procedure
// that reads a tenant whose database refuses it answers 503 `TENANT_MOVING` with `Retry-After: 30`,
// not reported; a `DatabaseMismatchError` stays the internal error and logs one `db.mismatch` line
// of database ids. The test sets the hosting row of its own tenant only.
import { DatabaseMismatchError } from '@erp/db';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { impl } from '../src/procedures/base.ts';
import { procedures } from '../src/procedures/index.ts';
import { ADMIN_TEST_HOST, type StaffTestSession, signInStaff, staffApp } from '../src/testing.ts';
import { useOwnDatabase } from './staff-tasks/beside.ts';

useOwnDatabase();

let tenantId = '';
let owner: StaffTestSession;

beforeAll(async () => {
  owner = await signInStaff('owner');
  tenantId = (await createTestTenant()).tenantId;
});
afterAll(async () => {
  await purgeTenant(tenantId);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await withConn('migrator', 'tenant', (c) =>
    c.query('select hosting.set_state($1::uuid, null, null)', [tenantId]),
  );
});

const setRestored = () =>
  withConn('migrator', 'tenant', (c) =>
    c.query(`select hosting.set_state($1::uuid, 'restored', null)`, [tenantId]),
  );

const callRaw = (app: ReturnType<typeof staffApp>) =>
  app.fetch(
    new Request(`https://${ADMIN_TEST_HOST}/api/rpc/recordStorage/tenant`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: `https://${ADMIN_TEST_HOST}`,
        cookie: owner.cookie,
      },
      body: JSON.stringify({ json: { tenantId } }),
    }),
  );

describe('a hosting refusal under a staff procedure (TS6AS07)', () => {
  it('answers TENANT_MOVING with Retry-After and reports nothing', async () => {
    const reported: unknown[] = [];
    const app = staffApp({ reportError: (error) => void reported.push(error) });
    const before = await callRaw(app);
    expect(before.status, await before.text()).toBe(200);

    await setRestored();
    const res = await callRaw(app);
    const text = await res.text();
    expect(res.status, text).toBe(503);
    expect(res.headers.get('retry-after')).toBe('30');
    const body = JSON.parse(text) as { json: { code: string; defined: boolean; data: unknown } };
    expect(body.json.code).toBe('TENANT_MOVING');
    expect(body.json.defined).toBe(true);
    expect(body.json.data).toEqual({ retryAfterSeconds: 30 });
    expect(reported).toEqual([]);
  });

  it('keeps a database mismatch the internal error and logs one db.mismatch line', async () => {
    const reported: unknown[] = [];
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const base = procedures as unknown as { recordStorage: object };
    const router = {
      ...base,
      recordStorage: {
        ...base.recordStorage,
        tenant: impl.recordStorage.tenant.handler(() => {
          throw new DatabaseMismatchError('routed-db', 'own-db');
        }),
      },
    };
    const app = staffApp({
      router: router as never,
      reportError: (error) => void reported.push(error),
    });
    const res = await callRaw(app);
    expect(res.status).toBe(500);
    expect(res.headers.get('retry-after')).toBeNull();
    expect(reported).toHaveLength(1);
    const lines = log.mock.calls.map((call) => call.join(' ')).filter((l) => l.startsWith('db.'));
    expect(lines).toEqual(['db.mismatch {"routed":"routed-db","own":"own-db"}']);
  });
});
